const crypto = require("node:crypto");

const EXTENSION_ORIGIN = /^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i;
// Formato antigo: a própria extensão gerava um UUID v4. A reserva antiga
// (`Date.now()-Math.random()`) é previsível e não é aceita.
const LEGACY_CLIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CLIENT_TOKEN = /^v1\.([A-Za-z0-9_-]{22,64})\.([A-Za-z0-9_-]{43})$/;

function parseAllowedOrigins(value) {
  return String(value || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

// Requisições sem Origin (curl, health check) passam; páginas web comuns não
// recebem cabeçalhos CORS, então o navegador bloqueia a leitura da resposta.
function createCorsOptions(env = process.env) {
  const extraOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);

  return {
    origin(origin, callback) {
      const allowed = !origin || EXTENSION_ORIGIN.test(origin) || extraOrigins.includes(origin);
      callback(null, allowed);
    }
  };
}

// Cada instalação recebe do backend um identificador e uma assinatura HMAC
// dele. O identificador sozinho não prova nada: só quem tem o token assinado
// lê ou apaga o histórico daquele identificador.
function signClientId(clientId, secret) {
  return crypto.createHmac("sha256", secret).update(`confereai-cliente:v1:${clientId}`).digest("base64url");
}

function issueClientToken(secret, clientId = crypto.randomBytes(18).toString("base64url")) {
  return { clientId, token: `v1.${clientId}.${signClientId(clientId, secret)}` };
}

function verifyClientToken(token, secret) {
  const match = CLIENT_TOKEN.exec(String(token || ""));

  if (!match || !secret) {
    return null;
  }

  const expected = Buffer.from(signClientId(match[1], secret));
  const received = Buffer.from(match[2]);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received) ? match[1] : null;
}

function legacyAllowed(env) {
  return env.ACEITAR_CLIENTID_LEGADO !== "0";
}

function isLegacyClientId(clientId) {
  return LEGACY_CLIENT_ID.test(String(clientId || ""));
}

// Devolve { clientId, via } ou null. Token inválido não cai no modo antigo.
function resolveClient(request, env = process.env) {
  const headers = request.headers || {};
  const authorization = String(headers.authorization || "");

  if (authorization) {
    const bearer = /^Bearer\s+(\S+)$/i.exec(authorization);
    const clientId = bearer ? verifyClientToken(bearer[1], env.CLIENT_TOKEN_SECRET) : null;
    return clientId ? { clientId, via: "token" } : null;
  }

  // Transição: versões até a 1.2.x mandam só o UUID no cabeçalho. Desligue com
  // ACEITAR_CLIENTID_LEGADO=0 quando a maioria tiver atualizado.
  const legacy = String(headers["x-confereai-client-id"] || "");

  if (legacyAllowed(env) && isLegacyClientId(legacy)) {
    return { clientId: legacy.toLowerCase(), via: "legado" };
  }

  return null;
}

function requireClient(env = process.env) {
  return function requireClientMiddleware(request, response, next) {
    const client = resolveClient(request, env);

    if (!client) {
      response.status(401).json({ erro: "Instalação não identificada. Atualize a extensão ou tente de novo." });
      return;
    }

    request.client = client;
    next();
  };
}

// POST /registrar: cria a identidade da instalação. Durante a transição, uma
// instalação antiga pode levar o UUID que já usava, para não perder o histórico.
function registerClient(request, env = process.env) {
  if (!env.CLIENT_TOKEN_SECRET) {
    return null;
  }

  const legacy = String((request.body && request.body.legado) || "");

  if (legacy && legacyAllowed(env) && isLegacyClientId(legacy)) {
    return issueClientToken(env.CLIENT_TOKEN_SECRET, legacy.toLowerCase());
  }

  return issueClientToken(env.CLIENT_TOKEN_SECRET);
}

// Limite simples por IP em memória. Na Vercel cada instância tem o próprio
// contador, então isso reduz abuso casual, mas não substitui um limite global.
function createRateLimiter({ windowMs = 60 * 1000, max = 10, now = Date.now, message = "Muitas análises em pouco tempo. Tente novamente em instantes." } = {}) {
  const hits = new Map();

  return function rateLimit(request, response, next) {
    const key = request.ip || (request.socket && request.socket.remoteAddress) || "desconhecido";
    const currentTime = now();
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= currentTime) {
      entry = { count: 0, resetAt: currentTime + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    if (hits.size > 10000) {
      for (const [storedKey, storedEntry] of hits) {
        if (storedEntry.resetAt <= currentTime) {
          hits.delete(storedKey);
        }
      }
    }

    if (entry.count > max) {
      response.set("Retry-After", String(Math.ceil((entry.resetAt - currentTime) / 1000)));
      response.status(429).json({ erro: message });
      return;
    }

    next();
  };
}

module.exports = {
  createCorsOptions,
  createRateLimiter,
  isLegacyClientId,
  issueClientToken,
  registerClient,
  requireClient,
  resolveClient,
  verifyClientToken
};

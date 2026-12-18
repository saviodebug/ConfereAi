const EXTENSION_ORIGIN = /^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i;
const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{8,120}$/;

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

function getClientId(request) {
  const query = request.query || {};
  const headers = request.headers || {};
  return String(query.clientId || headers["x-confereai-client-id"] || "").slice(0, 120);
}

function isValidClientId(clientId) {
  return CLIENT_ID_PATTERN.test(String(clientId || ""));
}

function requireClientId(request, response, next) {
  if (!isValidClientId(getClientId(request))) {
    response.status(400).json({ erro: "clientId ausente ou inválido." });
    return;
  }

  next();
}

// Limite simples por IP em memória. Na Vercel cada instância tem o próprio
// contador, então isso reduz abuso casual, mas não substitui um limite global.
function createRateLimiter({ windowMs = 60 * 1000, max = 10, now = Date.now } = {}) {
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
      response.status(429).json({ erro: "Muitas análises em pouco tempo. Tente novamente em instantes." });
      return;
    }

    next();
  };
}

module.exports = {
  createCorsOptions,
  createRateLimiter,
  getClientId,
  isValidClientId,
  requireClientId
};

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

module.exports = {
  createCorsOptions,
  getClientId,
  isValidClientId,
  requireClientId
};

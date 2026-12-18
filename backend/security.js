const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{8,120}$/;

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
  getClientId,
  isValidClientId,
  requireClientId
};

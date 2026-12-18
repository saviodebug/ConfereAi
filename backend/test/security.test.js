const test = require("node:test");
const assert = require("node:assert/strict");
const { createCorsOptions, createRateLimiter, issueClientToken, registerClient, requireClient, resolveClient, verifyClientToken } = require("../security");

function fakeResponse() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    }
  };
}

const SECRET = "segredo-de-teste-nao-e-de-producao";

test("token emitido é aceito e o identificador sozinho não", () => {
  const { clientId, token } = issueClientToken(SECRET);
  assert.match(clientId, /^[A-Za-z0-9_-]{24}$/);
  assert.equal(verifyClientToken(token, SECRET), clientId);
  assert.equal(verifyClientToken(clientId, SECRET), null);
  assert.equal(verifyClientToken(token, "outro-segredo"), null);
  assert.equal(verifyClientToken(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"), SECRET), null);
  assert.equal(verifyClientToken(`v1.outro-id-qualquer-aqui-123.${token.split(".")[2]}`, SECRET), null);
});

test("resolveClient aceita só credencial assinada: UUID antigo, query e token falso não valem", () => {
  const env = { CLIENT_TOKEN_SECRET: SECRET };
  const { clientId, token } = issueClientToken(SECRET);
  const uuid = "3f1c2b9e-6d7a-4c1e-9f00-1a2b3c4d5e6f";

  assert.deepEqual(resolveClient({ headers: { authorization: `Bearer ${token}` } }, env), { clientId });
  assert.equal(resolveClient({ headers: { authorization: "Bearer v1.falso.falso" } }, env), null);
  assert.equal(resolveClient({ headers: { "x-confereai-client-id": uuid } }, env), null);
  assert.equal(resolveClient({ headers: {}, query: { clientId: uuid } }, env), null);
  assert.equal(resolveClient({ headers: { authorization: `Bearer ${token}` } }, {}), null);
});

test("requireClient responde 401 sem credencial e guarda o cliente no pedido", () => {
  const middleware = requireClient({ CLIENT_TOKEN_SECRET: SECRET });
  const response = fakeResponse();
  let called = false;
  middleware({ headers: {} }, response, () => { called = true; });
  assert.equal(response.statusCode, 401);
  assert.equal(called, false);

  const { clientId, token } = issueClientToken(SECRET);
  const request = { headers: { authorization: `Bearer ${token}` } };
  middleware(request, fakeResponse(), () => { called = true; });
  assert.equal(called, true);
  assert.equal(request.client.clientId, clientId);
});

test("registerClient exige segredo e sempre cria identidade nova", () => {
  assert.equal(registerClient({}), null);
  const a = registerClient({ CLIENT_TOKEN_SECRET: SECRET });
  const b = registerClient({ CLIENT_TOKEN_SECRET: SECRET });
  assert.notEqual(a.clientId, b.clientId);
  assert.equal(verifyClientToken(a.token, SECRET), a.clientId);
});

function checkOrigin(options, origin) {
  let result;
  options.origin(origin, (error, allowed) => {
    result = allowed;
  });
  return result;
}

test("CORS libera extensões e requisições sem Origin, mas não sites comuns", () => {
  const options = createCorsOptions({});

  assert.equal(checkOrigin(options, undefined), true);
  assert.equal(checkOrigin(options, "chrome-extension://abcdefghijklmnopabcdefghijklmnop"), true);
  assert.equal(checkOrigin(options, "moz-extension://3f1c2b9e-6d7a-4c1e-9f00-1a2b3c4d5e6f"), true);
  assert.equal(checkOrigin(options, "https://site-qualquer.example"), false);
});

test("CORS aceita origens extras de ALLOWED_ORIGINS", () => {
  const options = createCorsOptions({ ALLOWED_ORIGINS: "http://localhost:5173, https://painel.example" });

  assert.equal(checkOrigin(options, "http://localhost:5173"), true);
  assert.equal(checkOrigin(options, "https://painel.example"), true);
});

test("limite de análises devolve 429 depois do máximo e libera na janela seguinte", () => {
  let currentTime = 0;
  const limiter = createRateLimiter({ windowMs: 1000, max: 2, now: () => currentTime });
  const request = { ip: "203.0.113.5" };
  let passed = 0;
  const next = () => {
    passed += 1;
  };

  limiter(request, fakeResponse(), next);
  limiter(request, fakeResponse(), next);
  const blocked = fakeResponse();
  limiter(request, blocked, next);

  assert.equal(passed, 2);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "1");

  limiter({ ip: "198.51.100.7" }, fakeResponse(), next);
  assert.equal(passed, 3);

  currentTime = 1000;
  limiter(request, fakeResponse(), next);
  assert.equal(passed, 4);
});

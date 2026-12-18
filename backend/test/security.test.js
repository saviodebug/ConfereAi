const test = require("node:test");
const assert = require("node:assert/strict");
const { createCorsOptions, createRateLimiter, getClientId, isValidClientId, requireClientId } = require("../security");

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

test("getClientId lê query ou cabeçalho", () => {
  assert.equal(getClientId({ query: { clientId: "abc12345" }, headers: {} }), "abc12345");
  assert.equal(getClientId({ query: {}, headers: { "x-confereai-client-id": "dev-abc12345" } }), "dev-abc12345");
});

test("isValidClientId aceita UUID e rejeita vazio ou caracteres estranhos", () => {
  assert.equal(isValidClientId("3f1c2b9e-6d7a-4c1e-9f00-1a2b3c4d5e6f"), true);
  assert.equal(isValidClientId(""), false);
  assert.equal(isValidClientId("curto"), false);
  assert.equal(isValidClientId("abc12345' OR 1=1"), false);
});

test("requireClientId bloqueia consulta de histórico sem clientId", () => {
  const response = fakeResponse();
  let called = false;

  requireClientId({ query: {}, headers: {} }, response, () => {
    called = true;
  });

  assert.equal(called, false);
  assert.equal(response.statusCode, 400);
});

test("requireClientId deixa passar clientId válido", () => {
  let called = false;

  requireClientId({ query: { clientId: "3f1c2b9e-6d7a-4c1e" }, headers: {} }, fakeResponse(), () => {
    called = true;
  });

  assert.equal(called, true);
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

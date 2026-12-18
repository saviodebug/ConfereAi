const test = require("node:test");
const assert = require("node:assert/strict");
const { getClientId, isValidClientId, requireClientId } = require("../security");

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

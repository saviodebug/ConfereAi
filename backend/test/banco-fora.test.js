// Supabase fora do ar (porta local fechada): a análise e o registro continuam
// funcionando; histórico e estatísticas respondem 503 sem vazar nada.
const test = require("node:test");
const assert = require("node:assert/strict");

Object.assign(process.env, {
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_SERVICE_ROLE_KEY: "chave-falsa-de-teste",
  GEMINI_API_KEY: "",
  USE_GEMINI: "false",
  CLIENT_TOKEN_SECRET: "segredo-de-teste-nao-e-de-producao"
});

const { app } = require("../app");

let servidor;
let base;

test.before(async () => {
  servidor = app.listen(0);
  await new Promise((resolve) => servidor.once("listening", resolve));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(() => servidor.close());

test("banco fora: analisar e registrar funcionam; histórico responde 503", async () => {
  const registro = await fetch(`${base}/registrar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(registro.status, 200);
  const { token } = await registro.json();

  const analise = await fetch(`${base}/analisar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      titulo: "Notícia fictícia com banco fora",
      url: "https://exemplo.invalid/fora",
      texto: "Texto fictício com conteúdo suficiente para a análise local por regras continuar funcionando sem banco. ".repeat(3)
    })
  });
  assert.equal(analise.status, 200);
  const resultado = await analise.json();
  assert.ok(resultado.classificacao);
  assert.ok(resultado.fontesSugeridas.length > 0);

  for (const rota of ["/historico", "/estatisticas"]) {
    const resposta = await fetch(base + rota, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(resposta.status, 503, rota);
  }

  assert.equal((await fetch(`${base}/historico`)).status, 401);
});

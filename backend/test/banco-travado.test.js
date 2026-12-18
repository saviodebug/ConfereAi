// Supabase que aceita a conexão e nunca responde: com prazo por chamada e
// espera entre tentativas de inicialização, as respostas continuam rápidas.
const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");

const presas = [];
const travado = net.createServer((socket) => presas.push(socket)).listen(0, "127.0.0.1");

let servidor;
let base;

test.before(async () => {
  await new Promise((resolve) => travado.once("listening", resolve));
  Object.assign(process.env, {
    SUPABASE_URL: `http://127.0.0.1:${travado.address().port}`,
    SUPABASE_SERVICE_ROLE_KEY: "chave-falsa-de-teste",
    SUPABASE_TIMEOUT_MS: "500",
    GEMINI_API_KEY: "",
    USE_GEMINI: "false",
    CLIENT_TOKEN_SECRET: "segredo-de-teste-nao-e-de-producao"
  });
  const { app } = require("../app");
  servidor = app.listen(0);
  await new Promise((resolve) => servidor.once("listening", resolve));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(() => {
  servidor.close();
  presas.forEach((socket) => socket.destroy());
  travado.close();
});

async function cronometrar(fn) {
  const inicio = performance.now();
  const resultado = await fn();
  return [resultado, performance.now() - inicio];
}

const noticia = JSON.stringify({
  titulo: "Notícia fictícia com banco travado",
  url: "https://exemplo.invalid/travado",
  texto: "Texto fictício com conteúdo suficiente para a análise local por regras continuar funcionando com o banco travado. ".repeat(3)
});

test("banco travado: respostas rápidas e sem repetir a inicialização a cada pedido", async () => {
  const [registro, tRegistro] = await cronometrar(() => fetch(`${base}/registrar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
  assert.equal(registro.status, 200);
  assert.ok(tRegistro < 1000, `registrar levou ${Math.round(tRegistro)} ms`);
  const { token } = await registro.json();
  const cabecalhos = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  const [primeira, t1] = await cronometrar(() => fetch(`${base}/analisar`, { method: "POST", headers: cabecalhos, body: noticia }));
  assert.equal(primeira.status, 200);
  assert.ok(t1 < 6000, `primeira análise levou ${Math.round(t1)} ms`);

  const [segunda, t2] = await cronometrar(() => fetch(`${base}/analisar`, { method: "POST", headers: cabecalhos, body: noticia }));
  assert.equal(segunda.status, 200);
  assert.ok(t2 < 3000, `segunda análise levou ${Math.round(t2)} ms`);

  const [historico, t3] = await cronometrar(() => fetch(`${base}/historico`, { headers: cabecalhos }));
  assert.equal(historico.status, 503);
  assert.ok(t3 < 1000, `histórico levou ${Math.round(t3)} ms`);
});

test("JSON inválido responde 400", async () => {
  const resposta = await fetch(`${base}/analisar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{quebrado" });
  assert.equal(resposta.status, 400);
});

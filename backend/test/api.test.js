// Sobe a API de verdade com SQLite temporário e dados fictícios. Supabase e
// Gemini ficam desligados antes do dotenv, então nada fala com produção.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "confereai-teste-"));
Object.assign(process.env, {
  SQLITE_PATH: path.join(pasta, "teste.sqlite"),
  SUPABASE_URL: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  GEMINI_API_KEY: "",
  CLIENT_TOKEN_SECRET: "segredo-de-teste-nao-e-de-producao",
  ACEITAR_CLIENTID_LEGADO: "1"
});

const { app } = require("../app");

let servidor;
let base;

test.before(async () => {
  servidor = app.listen(0);
  await new Promise((resolve) => servidor.once("listening", resolve));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(() => {
  servidor.close();
});

async function pedir(caminho, { token, legado, ...opcoes } = {}) {
  const headers = { "Content-Type": "application/json", ...(opcoes.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (legado) headers["X-Confereai-Client-Id"] = legado;
  const resposta = await fetch(base + caminho, { ...opcoes, headers });
  return { status: resposta.status, corpo: await resposta.json() };
}

async function registrar(corpo = {}) {
  const { status, corpo: dados } = await pedir("/registrar", { method: "POST", body: JSON.stringify(corpo) });
  assert.equal(status, 200);
  return dados;
}

async function analisar(token, titulo) {
  const { status } = await pedir("/analisar", {
    method: "POST",
    token,
    body: JSON.stringify({
      titulo,
      url: "https://exemplo.invalid/noticia",
      texto: "Texto fictício de teste com conteúdo suficiente para a análise local por regras do ConfereAí. ".repeat(5),
      clientId: "tentativa-de-se-passar-por-outro"
    })
  });
  assert.equal(status, 200);
}

test("cada instalação vê e apaga só o próprio histórico", async () => {
  const ana = await registrar();
  const bia = await registrar();
  assert.notEqual(ana.clientId, bia.clientId);

  await analisar(ana.token, "Notícia fictícia da Ana");
  await analisar(bia.token, "Notícia fictícia da Bia");

  const daAna = await pedir("/historico", { token: ana.token });
  assert.equal(daAna.status, 200);
  assert.deepEqual(daAna.corpo.map((item) => item.titulo), ["Notícia fictícia da Ana"]);

  const estatisticas = await pedir("/estatisticas", { token: bia.token });
  assert.equal(estatisticas.corpo.total, 1);

  assert.equal((await pedir("/historico", { token: ana.token, method: "DELETE" })).status, 200);
  assert.equal((await pedir("/historico", { token: ana.token })).corpo.length, 0);
  assert.equal((await pedir("/historico", { token: bia.token })).corpo.length, 1);
});

test("sem credencial, com identificador solto ou token falso: 401 e nenhum dado", async () => {
  const bia = await registrar();
  await analisar(bia.token, "Outra notícia fictícia");

  for (const opcoes of [{}, { headers: { "X-Confereai-Client-Id": bia.clientId } }, { token: `${bia.token}x` }, { token: `v1.${bia.clientId}.${"A".repeat(43)}` }]) {
    const resposta = await pedir("/historico", opcoes);
    assert.equal(resposta.status, 401);
    assert.equal(Array.isArray(resposta.corpo), false);
  }

  assert.equal((await pedir(`/historico?clientId=${bia.clientId}`)).status, 401);
  assert.equal((await pedir("/historico", { method: "DELETE" })).status, 401);
});

test("instalação antiga continua funcionando e migra sem perder o histórico", async () => {
  const uuid = "0b7e1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d";
  const antiga = await pedir("/historico", { legado: uuid });
  assert.equal(antiga.status, 200);

  const migrada = await registrar({ legado: uuid });
  assert.equal(migrada.clientId, uuid);
  assert.equal((await pedir("/historico", { token: migrada.token })).status, 200);
});

test("captura com pouco texto não recebe pontuação; o histórico guarda até 600 caracteres", async () => {
  const cris = await registrar();
  const curta = await pedir("/analisar", {
    method: "POST",
    token: cris.token,
    body: JSON.stringify({ titulo: "Print fictício", url: "print enviado pelo usuário", texto: "Texto curto demais.", captureType: "ocr", ocrConfidence: 30 })
  });

  assert.equal(curta.status, 200);
  assert.equal(curta.corpo.classificacao, "Captura insuficiente");
  assert.equal(curta.corpo.pontuacao, null);
  assert.equal(curta.corpo.conclusiva, false);
  assert.match(curta.corpo.geminiStatus, /não executado/);

  const longa = await pedir("/analisar", {
    method: "POST",
    token: cris.token,
    body: JSON.stringify({ titulo: "Notícia fictícia longa", url: "https://exemplo.invalid/longa", texto: "Frase fictícia de teste para a notícia longa. ".repeat(40) })
  });
  assert.equal(longa.status, 200);
  assert.equal(typeof longa.corpo.pontuacao, "number");

  const historico = (await pedir("/historico", { token: cris.token })).corpo;
  assert.equal(historico.length, 2);
  const semPontuacao = historico.find((item) => item.titulo === "Print fictício");
  const pontuada = historico.find((item) => item.titulo === "Notícia fictícia longa");
  assert.equal(semPontuacao.pontuacao, null);
  assert.equal(pontuada.textoResumo.length, 600);
});

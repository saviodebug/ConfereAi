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

test("versão antiga (só UUID): analisa, mas não lê, não grava e não troca o UUID por credencial", async () => {
  const uuid = "0b7e1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d";
  const analise = await pedir("/analisar", {
    method: "POST",
    legado: uuid,
    body: JSON.stringify({
      titulo: "Notícia fictícia da versão antiga",
      url: "https://exemplo.invalid/antiga",
      texto: "Texto fictício enviado por uma instalação antiga, com conteúdo suficiente para a análise local por regras. ".repeat(3),
      clientId: uuid
    })
  });
  assert.equal(analise.status, 200);
  assert.ok(analise.corpo.classificacao);

  assert.equal((await pedir("/historico", { legado: uuid })).status, 401);
  assert.equal((await pedir("/estatisticas", { legado: uuid })).status, 401);
  assert.notEqual((await registrar({ legado: uuid })).clientId, uuid);

  const { DatabaseSync } = require("node:sqlite");
  const banco = new DatabaseSync(process.env.SQLITE_PATH);
  const semDono = banco.prepare("SELECT COUNT(*) AS n FROM analises WHERE client_id IS NULL OR client_id = '' OR client_id = ?").get(uuid);
  banco.close();
  assert.equal(semDono.n, 0);
});

test("preview da Vercel não usa o Supabase mesmo com as variáveis presentes", () => {
  const { execFileSync } = require("node:child_process");
  const saida = execFileSync(process.execPath, ["-e", "console.log(require('./database').databaseKind())"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, VERCEL: "1", VERCEL_ENV: "preview", SUPABASE_URL: "https://exemplo.invalid", SUPABASE_SERVICE_ROLE_KEY: "falsa", SQLITE_PATH: path.join(pasta, "preview.sqlite"), NODE_NO_WARNINGS: "1" }
  }).toString().trim();
  assert.equal(saida, "sqlite");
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

test("falha ao gravar o histórico não derruba a análise", () => {
  const { execFileSync } = require("node:child_process");
  const script = `
    const caminho = require.resolve("./database");
    const real = require("./database");
    require.cache[caminho].exports = { ...real, saveAnalysis: async () => { const e = new Error("23502"); e.code = "23502"; throw e; } };
    real.initializeDatabase().then(() => require("./analysisService").analyzeContent({
      clientId: "dono-ficticio-123456789012",
      titulo: "Notícia fictícia",
      url: "https://exemplo.invalid/x",
      texto: "Texto fictício com conteúdo suficiente para a análise local por regras do ConfereAí funcionar. ".repeat(3)
    })).then((r) => console.log(JSON.stringify({ ok: Boolean(r.classificacao) })), (e) => console.log(JSON.stringify({ ok: false, erro: String(e) })));
  `;
  const saida = execFileSync(process.execPath, ["-e", script], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, SQLITE_PATH: path.join(pasta, "falha.sqlite"), NODE_NO_WARNINGS: "1" },
    stdio: ["ignore", "pipe", "pipe"]
  }).toString().trim().split("\n").pop();
  assert.deepEqual(JSON.parse(saida), { ok: true });
});

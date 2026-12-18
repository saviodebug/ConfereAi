require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { databaseKind, markDatabaseDown, initializeDatabase, deleteHistory, getHistory, getTrustedSources, getStats } = require("./database");
const { analyzeContent, getGeminiMode } = require("./analysisService");
const { isGeminiEnabled } = require("./geminiService");
const { createCorsOptions, createRateLimiter, registerClient, requireClient, resolveClient } = require("./security");

const app = express();
let initializationPromise = null;
const analyzeRateLimit = createRateLimiter({
  max: Number(process.env.RATE_LIMIT_ANALISAR_POR_MINUTO) || 10
});
const registerRateLimit = createRateLimiter({
  max: 5,
  message: "Muitos registros em pouco tempo. Tente novamente em instantes."
});
const requireInstallation = requireClient();

if (process.env.VERCEL) {
  app.set("trust proxy", 1);
}

app.use(cors(createCorsOptions()));
app.use(express.json({ limit: "1mb" }));

app.get("/health", (request, response) => {
  response.json({
    status: "ok",
    geminiConfigurado: isGeminiEnabled(),
    modo: getGeminiMode(),
    banco: databaseKind(),
    supabaseConfigurado: databaseKind() === "supabase"
  });
});

app.get("/", (request, response) => {
  response.json({
    nome: "ConfereAí",
    status: "ok",
    health: "/health"
  });
});

// Banco fora do ar não derruba a análise: /analisar e /registrar seguem
// funcionando; histórico e estatísticas respondem 503 até o banco voltar.
app.use(async (request, response, next) => {
  if (request.path === "/registrar") {
    next();
    return;
  }

  try {
    await ensureInitialized();
  } catch (error) {
    console.error("Banco indisponível na inicialização:", error && (error.code || error.name || "erro"));
    request.databaseUnavailable = true;
  }

  next();
});

function requireDatabase(request, response, next) {
  if (request.databaseUnavailable) {
    response.status(503).json({ erro: "Histórico indisponível no momento. A análise continua funcionando." });
    return;
  }

  next();
}

app.post("/registrar", registerRateLimit, (request, response) => {
  const registration = registerClient();

  if (!registration) {
    response.status(503).json({ erro: "Registro indisponível no momento." });
    return;
  }

  response.json(registration);
});

app.post("/analisar", analyzeRateLimit, async (request, response) => {
  try {
    // O dono da análise vem da credencial, nunca do corpo do pedido.
    const client = resolveClient(request);
    const result = await analyzeContent({ ...(request.body || {}), clientId: client ? client.clientId : "", client_id: "" });
    response.json(result);
  } catch (error) {
    console.error("Erro ao analisar conteúdo:", error);
    response.status(500).json({
      erro: "Não foi possível analisar o conteúdo.",
      detalhe: "Verifique os logs do backend."
    });
  }
});

app.get("/historico", requireInstallation, requireDatabase, async (request, response) => {
  try {
    const rows = await getHistory(request.client.clientId);
    response.json(rows.map(normalizeHistoryRow));
  } catch (error) {
    console.error("Erro ao consultar histórico:", error);
    response.status(500).json({ erro: "Não foi possível consultar o histórico." });
  }
});

app.delete("/historico", requireInstallation, requireDatabase, async (request, response) => {
  try {
    response.json(await deleteHistory(request.client.clientId));
  } catch (error) {
    console.error("Erro ao limpar histórico:", error);
    response.status(500).json({ erro: "Não foi possível limpar o histórico." });
  }
});

app.get("/fontes", async (request, response) => {
  try {
    response.json(await getTrustedSources());
  } catch (error) {
    console.error("Erro ao consultar fontes:", error);
    response.status(500).json({ erro: "Não foi possível consultar as fontes confiáveis." });
  }
});

app.get("/estatisticas", requireInstallation, requireDatabase, async (request, response) => {
  try {
    response.json(await getStats(request.client.clientId));
  } catch (error) {
    console.error("Erro ao consultar estatísticas:", error);
    response.status(500).json({ erro: "Não foi possível consultar as estatísticas." });
  }
});

app.use((error, request, response, next) => {
  // Só o tipo do erro vai para o log: o erro de JSON inválido carrega o corpo do pedido.
  if (error && error.type === "entity.parse.failed") {
    response.status(400).json({ erro: "JSON inválido." });
    return;
  }

  if (error && error.type === "entity.too.large") {
    response.status(413).json({ erro: "Conteúdo grande demais." });
    return;
  }

  console.error("Erro interno do backend:", error && (error.code || error.type || error.name || "erro"));
  response.status(500).json({ erro: "Erro interno do backend." });
});

// Depois de uma falha, espera INIT_RETRY_MS antes de tentar de novo: com o banco
// fora, cada requisição não paga o tempo de uma inicialização que vai falhar.
const INIT_RETRY_MS = 30 * 1000;
let initializationFailedAt = 0;

function ensureInitialized() {
  if (!initializationPromise) {
    if (Date.now() - initializationFailedAt < INIT_RETRY_MS) {
      return Promise.reject(new Error("banco indisponível; nova tentativa em instantes"));
    }

    initializationPromise = initializeDatabase().catch((error) => {
      initializationPromise = null;
      initializationFailedAt = Date.now();
      markDatabaseDown();
      throw error;
    });
  }

  return initializationPromise;
}

function normalizeHistoryRow(row) {
  return {
    id: row.id,
    titulo: row.titulo,
    url: row.url,
    textoResumo: row.texto_resumo,
    classificacao: row.classificacao,
    pontuacao: row.pontuacao,
    sinais: safeJsonParse(row.sinais_json, []),
    criterios: safeJsonParse(row.criterios_json, []),
    palavrasChave: safeJsonParse(row.palavras_chave_json, []),
    analiseIA: row.analise_ia,
    geminiStatus: row.gemini_status,
    observacoes: row.observacoes,
    modo: row.modo,
    createdAt: row.created_at
  };
}

function safeJsonParse(value, fallback) {
  if (Array.isArray(value)) {
    return value;
  }

  if (value && typeof value === "object") {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch (error) {
    return fallback;
  }
}

module.exports = {
  app,
  ensureInitialized
};

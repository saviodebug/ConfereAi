require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { initializeDatabase, deleteHistory, getHistory, getTrustedSources, getStats } = require("./database");
const { analyzeContent, getGeminiMode } = require("./analysisService");
const { isGeminiEnabled } = require("./geminiService");
const { createCorsOptions, createRateLimiter, getClientId, requireClientId } = require("./security");

const app = express();
let initializationPromise = null;
const analyzeRateLimit = createRateLimiter({
  max: Number(process.env.RATE_LIMIT_ANALISAR_POR_MINUTO) || 10
});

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
    banco: process.env.SUPABASE_URL ? "supabase" : "sqlite",
    supabaseConfigurado: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  });
});

app.get("/", (request, response) => {
  response.json({
    nome: "ConfereAí",
    status: "ok",
    health: "/health"
  });
});

app.use(async (request, response, next) => {
  try {
    await ensureInitialized();
    next();
  } catch (error) {
    next(error);
  }
});

app.post("/analisar", analyzeRateLimit, async (request, response) => {
  try {
    const result = await analyzeContent(request.body || {});
    response.json(result);
  } catch (error) {
    console.error("Erro ao analisar conteúdo:", error);
    response.status(500).json({
      erro: "Não foi possível analisar o conteúdo.",
      detalhe: "Verifique os logs do backend."
    });
  }
});

app.get("/historico", requireClientId, async (request, response) => {
  try {
    const rows = await getHistory(getClientId(request));
    response.json(rows.map(normalizeHistoryRow));
  } catch (error) {
    console.error("Erro ao consultar histórico:", error);
    response.status(500).json({ erro: "Não foi possível consultar o histórico." });
  }
});

app.delete("/historico", requireClientId, async (request, response) => {
  try {
    response.json(await deleteHistory(getClientId(request)));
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

app.get("/estatisticas", requireClientId, async (request, response) => {
  try {
    response.json(await getStats(getClientId(request)));
  } catch (error) {
    console.error("Erro ao consultar estatísticas:", error);
    response.status(500).json({ erro: "Não foi possível consultar as estatísticas." });
  }
});

app.use((error, request, response, next) => {
  console.error("Erro interno do backend:", error);
  response.status(500).json({ erro: "Erro interno do backend." });
});

function ensureInitialized() {
  if (!initializationPromise) {
    initializationPromise = initializeDatabase();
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

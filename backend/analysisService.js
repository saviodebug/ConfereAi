const { saveAnalysis, getTrustedSources } = require("./database");

// O resultado da análise vale mais que o histórico: se gravar falhar, registra
// só o tipo do erro (sem conteúdo do usuário) e devolve a análise mesmo assim.
async function saveHistory(record) {
  try {
    await saveAnalysis(record);
  } catch (error) {
    console.error("Histórico não gravado:", error && (error.code || error.name || "erro"));
  }
}
const { analyzeByRules } = require("./rulesService");
const { extractKeywords } = require("./keywordService");
const { classifyScopeAndAnalyzeWithGemini, extractMetadataWithGemini, getGeminiMode } = require("./geminiService");
const { buildHistoryText, buildInsufficientCaptureResult, evaluateCapture } = require("./captureQualityService");

const DEFAULT_RECOMMENDATION =
  "Antes de compartilhar, verifique se a informação aparece em fontes oficiais, como TSE, TREs, Justiça Eleitoral ou em agências de checagem.";

async function analyzeContent(input) {
  const baseContent = sanitizeInput(input);
  const captureQuality = evaluateCapture(baseContent);

  if (!captureQuality.sufficient) {
    const fontesSugeridas = await getTrustedSources();
    const result = buildInsufficientCaptureResult(baseContent, captureQuality, fontesSugeridas);

    await saveHistory({
      clientId: baseContent.clientId,
      titulo: baseContent.titulo,
      url: baseContent.url,
      textoResumo: buildHistoryText(baseContent.texto),
      classificacao: result.classificacao,
      pontuacao: result.pontuacao,
      sinais: result.sinais,
      criterios: result.criterios,
      palavrasChave: result.palavrasChave,
      analiseIA: result.analiseIA,
      geminiStatus: result.geminiStatus,
      observacoes: baseContent.observacoes,
      modo: result.modo
    });

    return result;
  }

  const geminiPreAnalysis = await classifyScopeAndAnalyzeWithGemini(baseContent);
  const scope = geminiPreAnalysis.scope;

  if (!scope.inScope) {
    const fontesSugeridas = await getTrustedSources();
    const result = {
      classificacao: "Fora do escopo",
      pontuacao: 0,
      sinais: [scope.justificativa],
      criterios: [
        {
          criterio: "Triagem de escopo com IA",
          ativo: true,
          pontos: 0
        }
      ],
      palavrasChave: [],
      fontesSugeridas,
      analiseIA: scope.justificativa,
      geminiStatus: scope.status,
      recomendacao: "Use o ConfereAí para notícias, prints ou postagens com relação política, eleitoral, jornalística ou cívica.",
      modo: "triagem Gemini",
      autor: baseContent.autor,
      data: baseContent.data,
      escopo: scope,
      aviso: "Esta ferramenta não determina se uma notícia é verdadeira ou falsa. Ela apenas aponta sinais de risco e recomenda verificação em fontes confiáveis."
    };

    await saveHistory({
      clientId: baseContent.clientId,
      titulo: baseContent.titulo,
      url: baseContent.url,
      textoResumo: buildHistoryText(baseContent.texto),
      classificacao: result.classificacao,
      pontuacao: result.pontuacao,
      sinais: result.sinais,
      criterios: result.criterios,
      palavrasChave: result.palavrasChave,
      analiseIA: result.analiseIA,
      geminiStatus: result.geminiStatus,
      observacoes: baseContent.observacoes,
      modo: result.modo
    });

    return result;
  }

  const content = await enrichContentMetadata(baseContent);
  const localAnalysis = analyzeByRules(content);
  const palavrasChave = await extractKeywords(content);
  const geminiResult = geminiPreAnalysis.analysis;
  const fontesSugeridas = await getTrustedSources();
  const analiseIA = geminiResult && geminiResult.usado ? geminiResult.texto : "";
  const geminiStatus = geminiResult ? geminiResult.status : "Gemini não executado";
  const modo = analiseIA ? "regras + Gemini" : "regras locais";

  const result = {
    classificacao: localAnalysis.classificacao,
    pontuacao: localAnalysis.pontuacao,
    sinais: localAnalysis.sinais,
    criterios: localAnalysis.criterios,
    palavrasChave,
    fontesSugeridas,
    analiseIA: analiseIA || "",
    geminiStatus,
    recomendacao: DEFAULT_RECOMMENDATION,
    modo,
    autor: content.autor,
    data: content.data,
    escopo: scope,
    aviso: "Esta ferramenta não determina se uma notícia é verdadeira ou falsa. Ela apenas aponta sinais de risco e recomenda verificação em fontes confiáveis."
  };

  await saveHistory({
    clientId: content.clientId,
    titulo: content.titulo,
    url: content.url,
    textoResumo: buildHistoryText(content.texto),
    classificacao: result.classificacao,
    pontuacao: result.pontuacao,
    sinais: result.sinais,
    criterios: result.criterios,
    palavrasChave: result.palavrasChave,
    analiseIA: result.analiseIA,
    geminiStatus: result.geminiStatus,
    observacoes: content.observacoes,
    modo: result.modo
  });

  return result;
}

function sanitizeInput(input) {
  const qualidadeCaptura = sanitizeCaptureQuality(input.qualidadeCaptura || input.captureQuality || {});

  return {
    titulo: String(input.titulo || input.title || "Título não informado").slice(0, 300),
    url: String(input.url || "").slice(0, 1000),
    texto: String(input.texto || input.text || "").slice(0, 8000),
    metadadosTexto: String(input.metadadosTexto || input.metadataText || "").slice(0, 3000),
    autor: String(input.autor || input.author || "").slice(0, 200),
    data: String(input.data || input.date || "").slice(0, 120),
    observacoes: String(input.observacoes || "").slice(0, 1000),
    clientId: String(input.clientId || input.client_id || "").slice(0, 120),
    captureWarning: String(input.captureWarning || "").slice(0, 500),
    captureType: String(input.captureType || qualidadeCaptura.tipo || "").slice(0, 40),
    ocrConfidence: Number.isFinite(Number(input.ocrConfidence)) ? Number(input.ocrConfidence) : qualidadeCaptura.confiancaOcr,
    qualidadeCaptura
  };
}

function sanitizeCaptureQuality(value) {
  const quality = value && typeof value === "object" ? value : {};

  return {
    tipo: String(quality.tipo || "").slice(0, 40),
    quantidadePalavras: normalizeNumber(quality.quantidadePalavras),
    quantidadeParagrafos: normalizeNumber(quality.quantidadeParagrafos),
    encontrouArticle: Boolean(quality.encontrouArticle),
    usouBodyComoFallback: Boolean(quality.usouBodyComoFallback),
    possuiTitulo: Boolean(quality.possuiTitulo),
    possuiAutor: Boolean(quality.possuiAutor),
    possuiData: Boolean(quality.possuiData),
    confiancaOcr: normalizeNumber(quality.confiancaOcr)
  };
}

function normalizeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

async function enrichContentMetadata(content) {
  if (content.autor && content.data) {
    return content;
  }

  const metadata = await extractMetadataWithGemini(content);

  return {
    ...content,
    autor: metadata.autor || content.autor,
    data: metadata.data || content.data
  };
}

module.exports = {
  analyzeContent,
  getGeminiMode
};

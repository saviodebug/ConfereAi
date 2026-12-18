const MIN_WORDS_FOR_CLASSIFICATION = 60;
const MIN_OCR_CONFIDENCE = 45;
const MAX_HISTORY_TEXT_LENGTH = 600;

function evaluateCapture(content) {
  const wordCount = countWords(content.texto);
  const problems = [];
  const title = normalizeTitle(content.titulo);
  const captureQuality = content.qualidadeCaptura || {};
  const captureType = content.captureType || captureQuality.tipo || "pagina";
  const ocrConfidence = Number.isFinite(Number(content.ocrConfidence))
    ? Number(content.ocrConfidence)
    : Number(captureQuality.confiancaOcr);

  if (!title || title === "titulo nao encontrado") {
    problems.push("Título não identificado.");
  }

  if (wordCount < MIN_WORDS_FOR_CLASSIFICATION) {
    problems.push("Texto insuficiente para classificar risco.");
  }

  if (captureType === "ocr" && Number.isFinite(ocrConfidence) && ocrConfidence < MIN_OCR_CONFIDENCE) {
    problems.push("Baixa confiança do OCR.");
  }

  const critical = problems.length > 0;

  return {
    sufficient: !critical,
    problems,
    wordCount,
    captureType,
    ocrConfidence: Number.isFinite(ocrConfidence) ? ocrConfidence : null
  };
}

function buildInsufficientCaptureResult(content, captureQuality, fontesSugeridas = []) {
  const sinais = [
    "O texto capturado não é suficiente para uma classificação de risco.",
    ...captureQuality.problems
  ];

  return {
    classificacao: "Captura insuficiente",
    pontuacao: null,
    conclusiva: false,
    sinais,
    criterios: [
      {
        criterio: "Qualidade da captura",
        ativo: true,
        pontos: null,
        descricao: captureQuality.problems.join(" ") || "A captura não tem dados suficientes para análise conclusiva."
      }
    ],
    palavrasChave: [],
    fontesSugeridas,
    analiseIA: "",
    geminiStatus: "Gemini não executado: captura insuficiente.",
    recomendacao: captureQuality.captureType === "ocr"
      ? "Envie um print mais nítido, com mais contexto e texto legível."
      : "Abra a matéria completa antes de analisar ou tente capturar a página original.",
    modo: "captura insuficiente",
    autor: content.autor,
    data: content.data,
    qualidadeCaptura: captureQuality,
    aviso: "Esta ferramenta não determina se uma notícia é verdadeira ou falsa. Ela apenas aponta sinais de risco e recomenda verificação em fontes confiáveis."
  };
}

function buildHistoryText(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_HISTORY_TEXT_LENGTH);
}

function countWords(text) {
  return (String(text || "").match(/\b[\p{L}\p{N}][\p{L}\p{N}'-]*\b/gu) || []).length;
}

function normalizeTitle(title) {
  return String(title || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

module.exports = {
  buildHistoryText,
  buildInsufficientCaptureResult,
  countWords,
  evaluateCapture,
  MIN_OCR_CONFIDENCE,
  MIN_WORDS_FOR_CLASSIFICATION
};

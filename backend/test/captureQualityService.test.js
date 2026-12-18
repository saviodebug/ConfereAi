const assert = require("node:assert/strict");
const test = require("node:test");
const {
  buildInsufficientCaptureResult,
  evaluateCapture
} = require("../captureQualityService");

function longText() {
  return Array.from({ length: 70 }, (_, index) => `palavra${index}`).join(" ");
}

test("marca captura com pouco texto como insuficiente", () => {
  const result = evaluateCapture({
    titulo: "Título válido",
    texto: "texto curto demais"
  });

  assert.equal(result.sufficient, false);
  assert.match(result.problems.join(" "), /Texto insuficiente/);
});

test("marca captura sem título como insuficiente", () => {
  const result = evaluateCapture({
    titulo: "Título não encontrado",
    texto: longText()
  });

  assert.equal(result.sufficient, false);
  assert.match(result.problems.join(" "), /Título não identificado/);
});

test("não bloqueia análise apenas por ausência de autor e data", () => {
  const result = evaluateCapture({
    titulo: "Título válido",
    texto: longText(),
    autor: "",
    data: ""
  });

  assert.equal(result.sufficient, true);
});

test("marca OCR com confiança baixa como insuficiente", () => {
  const result = evaluateCapture({
    titulo: "Texto extraído de print",
    texto: longText(),
    captureType: "ocr",
    ocrConfidence: 30
  });

  assert.equal(result.sufficient, false);
  assert.match(result.problems.join(" "), /Baixa confiança do OCR/);
});

test("resultado insuficiente não usa pontuação de risco", () => {
  const captureQuality = evaluateCapture({
    titulo: "Título não encontrado",
    texto: "texto curto"
  });
  const result = buildInsufficientCaptureResult({}, captureQuality);

  assert.equal(result.classificacao, "Captura insuficiente");
  assert.equal(result.pontuacao, null);
  assert.equal(result.conclusiva, false);
  assert.equal(result.analiseIA, "");
  assert.match(result.geminiStatus, /não executado/i);
});

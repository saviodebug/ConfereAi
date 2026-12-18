# Arquivos de terceiros

Esta pasta contém cópias locais do Tesseract.js, usadas para OCR dentro da
extensão sem carregar scripts remotos.

| Arquivos | Projeto | Licença |
| --- | --- | --- |
| `tesseract.min.js`, `worker.min.js` | Tesseract.js 7.0.0 (https://github.com/naptha/tesseract.js) | Apache-2.0 |
| `core/` | tesseract.js-core (https://github.com/naptha/tesseract.js-core) | Apache-2.0 |
| `lang-data/*.traineddata.gz` | Dados de idioma do Tesseract OCR (https://github.com/tesseract-ocr/tessdata) | Apache-2.0 |

O texto da licença está em `LICENSE-Apache-2.0.txt`.

Os arquivos minificados citam um `tesseract.min.js.LICENSE.txt` com os avisos
das dependências embutidas no bundle; esse arquivo não veio junto na cópia
original e deve ser recuperado do pacote `tesseract.js` da mesma versão.

Modificação local: em `tesseract.min.js` e `worker.min.js`, o fallback que
usava o construtor `Function` para obter o objeto global foi trocado por
acesso direto a `globalThis`, exigência da revisão da Mozilla Add-ons.

# Notes for Mozilla Add-ons reviewers

These notes describe how the ConfereAí add-on package is built from this repository.

## Build

There is no bundler, transpiler or code generation for the extension's own files. The package is the `extensao/` folder zipped with `manifest.json` at the root.

Build environment: Windows, Windows PowerShell 5.1, Node.js 22 (only to run the npm script).

```powershell
npm run package:firefox
```

This runs `scripts/package-extension.ps1 -Target firefox` and writes `dist/confereai-firefox-<version>.zip`, where `<version>` is the one in `extensao/manifest.json`.

Expected contents:

```text
manifest.json
config.js            backend URLs
backend-client.js    HTTP client and per-installation credential
browser-compat.js
popup.html, popup.css, popup.js
dashboard.html, dashboard.css, dashboard.js
content.js           injected on demand (activeTab + scripting)
icons/, assets/
vendor/tesseract/
```

## Third-party code

`vendor/tesseract/` contains Tesseract.js 7 (Apache-2.0), its WASM core and the `por`/`eng` language data, used for local OCR of screenshots. No remote code is loaded.

One local change: in `tesseract.min.js` and `worker.min.js`, the fallback that used the `Function` constructor to get the global object was replaced with `globalThis`. Nothing else in these files was changed. See `vendor/tesseract/NOTICE.md`.

## Backend

The extension talks to `https://confereaiextensao.vercel.app`. The backend source is in `backend/` and is not part of the package. API keys (Gemini, Supabase) exist only on the server; the extension holds only a per-installation credential issued by `POST /registrar`.

No account or login is needed to review the add-on.

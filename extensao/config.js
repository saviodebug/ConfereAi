// Endereços do backend, na ordem em que a extensão tenta. Os de localhost
// só respondem quando o backend roda na própria máquina (desenvolvimento).
// Ao trocar o domínio, atualize também host_permissions no manifest.json.
const CONFEREAI_BACKEND_URLS = [
  "https://confereaiextensao.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000"
];

/* global CONFEREAI_BACKEND_URLS */

// Comunicação com o backend, usada pelo popup e pelo dashboard.
// Cada backend (produção ou desenvolvimento) emite a própria credencial
// assinada para esta instalação; ela fica guardada só aqui e vai no
// cabeçalho Authorization, nunca na URL.
const BACKEND_URLS = CONFEREAI_BACKEND_URLS;
// Versões até a 1.2.x guardavam um UUID como identificador. Ele não é mais usado
// (não prova a quem pertence o histórico antigo); sobra só para mostrar o aviso uma vez.
const LEGACY_ID_KEY = "confereaiClientId";
const HISTORY_NOTICE_KEY = "confereaiAvisoHistorico";

let activeBackendUrl = null;
const pendingRegistrations = new Map();

function tokenKey(baseUrl) {
  return `confereaiToken:${baseUrl}`;
}

async function registerInstallation(baseUrl) {
  const response = await fetch(`${baseUrl}/registrar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}"
  });

  if (!response.ok) {
    return null;
  }

  const { token } = await response.json();

  if (typeof token !== "string" || !token) {
    return null;
  }

  localStorage.setItem(tokenKey(baseUrl), token);
  return token;
}

// Pedidos paralelos (o dashboard faz três de uma vez) dividem um único registro.
function registerOnce(baseUrl) {
  if (!pendingRegistrations.has(baseUrl)) {
    pendingRegistrations.set(baseUrl, registerInstallation(baseUrl).finally(() => pendingRegistrations.delete(baseUrl)));
  }

  return pendingRegistrations.get(baseUrl);
}

async function authHeaders(baseUrl, renew) {
  const token = (!renew && localStorage.getItem(tokenKey(baseUrl))) || await registerOnce(baseUrl);

  return token ? { Authorization: `Bearer ${token}` } : {};
}

// true uma única vez, se esta instalação veio de uma versão com o histórico antigo.
function takeHistoryNotice() {
  if (localStorage.getItem(LEGACY_ID_KEY)) {
    localStorage.removeItem(LEGACY_ID_KEY);
    localStorage.setItem(HISTORY_NOTICE_KEY, "1");
  }

  if (localStorage.getItem(HISTORY_NOTICE_KEY) === "1") {
    localStorage.setItem(HISTORY_NOTICE_KEY, "visto");
    return true;
  }

  return false;
}

async function requestBackend(path, options) {
  const urls = activeBackendUrl
    ? [activeBackendUrl, ...BACKEND_URLS.filter((url) => url !== activeBackendUrl)]
    : BACKEND_URLS;
  const baseHeaders = (options && options.headers) || {};
  let lastError;

  for (const baseUrl of urls) {
    try {
      const send = async (renew) => fetch(`${baseUrl}${path}`, {
        ...(options || {}),
        headers: { ...baseHeaders, ...(await authHeaders(baseUrl, renew)) }
      });
      let response = await send(false);

      if (response.status === 401) {
        localStorage.removeItem(tokenKey(baseUrl));
        response = await send(true);
      }

      activeBackendUrl = baseUrl;
      return response;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("Nenhum backend configurado.");
}

function getActiveBackendUrl() {
  return activeBackendUrl;
}

/* global CONFEREAI_BACKEND_URLS */

// Comunicação com o backend, usada pelo popup e pelo dashboard.
// Cada backend (produção ou desenvolvimento) emite a própria credencial
// assinada para esta instalação; ela fica guardada só aqui e vai no
// cabeçalho Authorization, nunca na URL.
const BACKEND_URLS = CONFEREAI_BACKEND_URLS;
const LEGACY_ID_KEY = "confereaiClientId";
const LEGACY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let activeBackendUrl = null;
const pendingRegistrations = new Map();

function tokenKey(baseUrl) {
  return `confereaiToken:${baseUrl}`;
}

function legacyClientId() {
  const value = localStorage.getItem(LEGACY_ID_KEY) || "";
  return LEGACY_ID.test(value) ? value : "";
}

// Versões até a 1.2.x guardavam um UUID; ele é levado no registro para a
// instalação continuar vendo o próprio histórico.
async function registerInstallation(baseUrl) {
  const legado = legacyClientId();
  const response = await fetch(`${baseUrl}/registrar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(legado ? { legado } : {})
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

  if (token) {
    return { Authorization: `Bearer ${token}` };
  }

  // Backend sem registro disponível: usa o formato antigo enquanto ele for aceito.
  const legado = legacyClientId();
  return legado ? { "X-Confereai-Client-Id": legado } : {};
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

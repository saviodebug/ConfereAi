# Backend ConfereAí

Backend em Node.js para receber dados da extensão, aplicar regras locais, consultar Gemini opcionalmente e salvar histórico no Supabase em produção. Em desenvolvimento local, quando Supabase não está configurado, o backend usa SQLite.

## Instalação

```bash
npm ci
```

## Configuração

Copie `.env.example` para `.env`:

```bash
copy .env.example .env
```

O `.env.example` já vem pronto para desenvolvimento local: SQLite, sem Supabase e sem Gemini. Falta só gerar um `CLIENT_TOKEN_SECRET` próprio:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

| Variável | Uso |
| --- | --- |
| `PORT` | porta local (padrão 3000) |
| `SQLITE_PATH` | arquivo do SQLite local; vazio = `backend/database.sqlite` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | só em produção; com as duas preenchidas o backend usa o Supabase em vez do SQLite |
| `USE_GEMINI`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `USE_GEMINI_GROUNDING` | Gemini opcional; sem chave, só regras locais |
| `CLIENT_TOKEN_SECRET` | assina a credencial de cada instalação; sem ele `POST /registrar` responde 503 |
| `HISTORY_RETENTION_DAYS` | análises mais antigas são apagadas na inicialização (padrão 180) |
| `ALLOWED_ORIGINS` | origens web extras para o CORS (as origens `chrome-extension://` e `moz-extension://` já são aceitas) |
| `RATE_LIMIT_ANALISAR_POR_MINUTO` | limite de `POST /analisar` por IP; acima dele a resposta é 429 |

`CLIENT_TOKEN_SECRET` assina a credencial de cada instalação (`POST /registrar` devolve `{ clientId, token }`). Histórico, estatísticas e limpeza exigem `Authorization: Bearer <token>`; o identificador sozinho não dá acesso. Trocar o segredo invalida as credenciais emitidas, e a extensão se registra de novo (com identidade nova). `POST /analisar` sem credencial válida devolve a análise mas não grava nada. O identificador das versões até a 1.2.x (UUID) não é aceito: não há como provar a quem ele pertence. O histórico antigo fica no banco, inacessível pela API, até expirar por `HISTORY_RETENTION_DAYS`.

Na Vercel, deploys de Preview (`VERCEL_ENV=preview`) nunca usam o Supabase, mesmo que as variáveis existam: usam um SQLite temporário em `/tmp`.

O SQLite local usa o módulo `node:sqlite` (Node 22.5 ou mais novo).

## Desenvolvimento e produção

Os dois ambientes usam o mesmo código; muda só a configuração.

| | Desenvolvimento | Produção |
| --- | --- | --- |
| Backend | `npm run dev` nesta pasta, em `http://localhost:3000` | Vercel (projeto ligado à pasta `backend`) |
| Banco | SQLite local (`SQLITE_PATH`) | Supabase |
| Segredos | `.env` local, com `CLIENT_TOKEN_SECRET` e chave Gemini próprios | variáveis de ambiente da Vercel |
| Extensão | `npm run package:dev:chrome` ou `package:dev:firefox` na raiz: gera `dist/confereai-dev-<navegador>/` (para carregar sem compactação) e o ZIP, com nome "ConfereAí Dev", ID próprio no Firefox e só o backend local | `npm run package:chrome` ou `package:firefox` |

O pacote dev não conhece o endereço de produção, e o script recusa gerar um pacote dev apontando para ele. Para testar contra outro backend de desenvolvimento publicado (com Supabase e segredos próprios), use `-BackendUrl`:

```powershell
powershell -File scripts/package-extension.ps1 -Target chrome -Ambiente dev -BackendUrl https://seu-backend-de-teste.example
```

Não preencha `SUPABASE_*` no `.env` local: o backend avisa na inicialização quando está usando Supabase fora da Vercel. Os testes (`npm test`) zeram Supabase e Gemini antes de carregar o `.env` e usam um SQLite temporário.

## Rodar

```bash
npm run dev
```

ou:

```bash
npm start
```

## Testes

```bash
npm test
```

## Rotas

- `GET /health`
- `POST /analisar`
- `POST /registrar`
- `GET /historico`
- `DELETE /historico`
- `GET /fontes`
- `GET /estatisticas`

O resultado de `POST /analisar` inclui critérios detalhados, fontes sugeridas, triagem de escopo, metadados encontrados e diagnóstico de uso da Gemini. A triagem de escopo e a análise complementar são feitas em uma única chamada Gemini sempre que possível.

O histórico é separado por instalação. `/historico` e `/estatisticas` exigem `Authorization: Bearer <token>` (sem credencial válida a resposta é 401), e `DELETE /historico` limpa só o histórico daquela credencial. Análises antigas também são removidas conforme `HISTORY_RETENTION_DAYS`, com padrão de 180 dias.

## Segurança da chave

A chave Gemini e a chave de serviço do Supabase ficam apenas no backend, em `.env` local ou nas variáveis de ambiente da Vercel. Elas nunca devem ser colocadas na extensão, no `popup.js`, no `content.js` ou no `manifest.json`.

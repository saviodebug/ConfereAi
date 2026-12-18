# ConfereAí

<img src="extensao/assets/logo-geral.png" alt="Logo do ConfereAí" width="160">

Extensão de navegador (Manifest V3) que aponta sinais de risco em notícias, postagens e prints sobre política e eleições. Ela não diz se um conteúdo é verdadeiro ou falso: soma critérios explícitos (autoria, data, fonte oficial, linguagem alarmista etc.), mostra a pontuação e sugere onde conferir.

O projeto começou como trabalho acadêmico no curso de Ciência da Computação da Univali e continua sendo mantido de forma independente. Está publicado na [Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/conferea%C3%AD/).

## O que faz

- Captura a página aberta: título, URL canônica, autor, data e texto do artigo (com descarte de menus, rodapés e formulários).
- Lê prints com OCR local (Tesseract.js empacotado na extensão); a imagem pode ser escolhida ou colada com `Ctrl+V`.
- Envia o texto ao backend, que:
  - aplica regras locais de pontuação (0 a 2 baixo, 3 a 6 médio, 7 ou mais alto risco);
  - procura palavras-chave eleitorais cadastradas no banco;
  - opcionalmente usa o Gemini para triagem de escopo (descarta conteúdo sem relação cívica), extração de autor/data quando a página não expõe esses dados e um comentário complementar.
- Mostra sinais encontrados, critérios aplicados, fontes oficiais sugeridas e o texto capturado (para diagnóstico).
- Guarda histórico e estatísticas por instalação, com dashboard, limpeza de histórico e exportação do relatório em texto ou HTML.

A classificação vem sempre das regras locais; o Gemini só complementa a explicação e decide se o conteúdo está fora do escopo.

## Arquitetura

```text
extensao/ (popup, dashboard, content script, OCR local)
    │  HTTPS, JSON
    ▼
backend/ (Express; roda como função na Vercel ou com node server.js)
    ├── rulesService.js     regras e pontuação
    ├── keywordService.js   palavras-chave do banco
    ├── geminiService.js    triagem, metadados e análise complementar (opcional)
    └── database.js         Supabase em produção, SQLite em desenvolvimento
```

Rotas: `GET /health`, `POST /registrar`, `POST /analisar`, `GET /fontes`, `GET|DELETE /historico`, `GET /estatisticas`.

Na primeira vez, a extensão se registra no backend e recebe um identificador e uma credencial assinada (HMAC) para ele. Histórico, estatísticas e limpeza exigem essa credencial no cabeçalho `Authorization`; o identificador sozinho não dá acesso, e nada disso vai na URL. Não há conta de usuário: quem apagar os dados da extensão perde o acesso ao histórico antigo, que expira pela política de retenção.

## Tecnologias

Extensão: JavaScript sem framework, Manifest V3, Tesseract.js 7 (ver `extensao/vendor/tesseract/NOTICE.md`). Backend: Node.js, Express 4, `@google/genai`, `@supabase/supabase-js`, `sqlite3` para uso local. Testes com `node:test`.

## Instalação da extensão

- Firefox: pela [Mozilla Add-ons](https://addons.mozilla.org/en-US/firefox/addon/conferea%C3%AD/), ou em `about:debugging#/runtime/this-firefox` > "Carregar extensão temporária" > `extensao/manifest.json`.
- Chrome, Edge ou Brave: `chrome://extensions` > modo de desenvolvedor > "Carregar sem compactação" > pasta `extensao/`.

Os endereços do backend ficam em `extensao/config.js` (e em `host_permissions` no `manifest.json`). Por padrão a extensão usa a API publicada na Vercel e, se ela não responder, tenta `localhost:3000`.

## Backend local

```bash
cd backend
npm ci
cp .env.example .env   # preencha só o que for usar
npm run dev            # http://localhost:3000
npm test
```

Sem `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`, o backend cria um `database.sqlite` local. Sem `GEMINI_API_KEY` (ou com `USE_GEMINI=false`), roda só com as regras.

Variáveis em `backend/.env.example`:

| Variável | Uso |
| --- | --- |
| `GEMINI_API_KEY`, `USE_GEMINI`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL` | Gemini opcional |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | banco em produção; a chave service_role fica só no servidor |
| `HISTORY_RETENTION_DAYS` | análises mais antigas são apagadas na inicialização (padrão 180) |
| `ALLOWED_ORIGINS` | origens web extras liberadas no CORS, separadas por vírgula (as da extensão já são aceitas) |
| `RATE_LIMIT_ANALISAR_POR_MINUTO` | limite de `POST /analisar` por IP (padrão 10, contado por instância) |
| `CLIENT_TOKEN_SECRET` | assina a credencial de cada instalação; um valor por ambiente |
| `ACEITAR_CLIENTID_LEGADO` | `1` aceita as versões antigas durante a transição; `0` exige a credencial assinada |

O schema das tabelas do Supabase (`analises`, `fontes_confiaveis`, `palavras_chave`) não está versionado; em SQLite elas são criadas automaticamente.

## Empacotamento

```bash
npm run package:chrome
npm run package:firefox
```

Os scripts usam PowerShell (`scripts/package-extension.ps1`) e geram o ZIP de `extensao/` em `dist/`.

## Limitações

- Regras baseadas em termos e estrutura da página geram falsos positivos e falsos negativos.
- A captura depende do HTML do site; páginas com conteúdo dinâmico ou paywall podem chegar incompletas.
- OCR erra em imagens pequenas, borradas ou cortadas.
- O Gemini pode falhar ou interpretar mal; nesse caso a análise segue só com as regras.

## Privacidade

O que é enviado e guardado está descrito em [PRIVACY.md](PRIVACY.md).

## Autores e licença

Savio Busana Beckhauser Junior e Carolina Jardim Ribeiro. Código sob licença MIT ([LICENSE](LICENSE)); os arquivos do Tesseract.js em `extensao/vendor/tesseract/` seguem a licença Apache-2.0.

# ConfereAí

ConfereAí é uma extensão para navegadores compatíveis com Manifest V3, criada para apoiar a análise de sinais de risco em notícias e prints sobre temas políticos e eleitorais.

A ferramenta não determina se uma notícia é verdadeira ou falsa. Ela aponta sinais de baixo, médio ou alto risco e recomenda verificação em fontes confiáveis.

O projeto nasceu em contexto acadêmico, no curso de Ciência da Computação da Univali, e segue evoluindo como uma extensão independente de apoio à educação midiática. A origem acadêmica continua fazendo parte da identidade do ConfereAí: critérios transparentes, uso responsável de IA e foco em leitura crítica antes do compartilhamento.

## Como funciona

A extensão coleta o conteúdo da página atual ou de prints enviados pelo usuário e envia para uma API hospedada na Vercel. O backend aplica regras locais transparentes, consulta palavras-chave eleitorais, salva o histórico no Supabase e, quando configurado, usa Gemini para triagem de escopo, apoio na extração de metadados e análise complementar.

```text
Extensão em navegador compatível com Manifest V3
        ↓
API Node.js na Vercel
        ↓
Supabase/Postgres
        ↓
Gemini API opcional
```

A classificação principal sempre vem das regras locais. A IA não substitui os critérios de pontuação e não deve ser tratada como verificação definitiva.

## Tecnologias utilizadas

O projeto é dividido em três partes principais: extensão, backend e serviços externos usados para armazenamento e análise complementar.

| Extensão | Backend/API | Dados e IA |
| --- | --- | --- |
| Manifest V3 | Node.js | Supabase/Postgres |
| HTML, CSS e JavaScript | Express | Gemini API opcional |
| Tesseract.js para OCR local | Vercel | Palavras-chave eleitorais |
| Compatibilidade Chrome, Brave, Edge e Firefox | Regras locais de pontuação | Fontes confiáveis |

## Recursos

- Análise da página atual aberta no navegador.
- Captura estruturada de notícias, priorizando título, subtítulo, URL canônica, autor, data e texto do artigo.
- Análise de prints/imagens com OCR local usando Tesseract.js.
- Suporte a colar print com `Ctrl+V`.
- Classificação por risco: baixo, médio ou alto.
- Pontuação baseada em critérios visíveis.
- Lista de sinais encontrados.
- Palavras-chave eleitorais detectadas.
- Fontes confiáveis sugeridas.
- Análise complementar da IA, quando disponível.
- Histórico recente separado por instalação da extensão.
- Dashboard com histórico, estatísticas e fontes.
- Limpeza do histórico da instalação atual.
- Painel de diagnóstico com o texto capturado antes da análise.
- Botão para copiar relatório.
- Geração de relatório HTML para impressão ou PDF.

## Instalação da extensão

A mesma pasta `extensao/` pode ser carregada em Chrome, Brave, Edge e Firefox.

### Mozilla Add-ons Store

A extensão também está publicada oficialmente na loja de extensões do Firefox:

```text
https://addons.mozilla.org/en-US/firefox/addon/conferea%C3%AD/
```

Essa é a forma mais simples de instalar no Firefox sem carregar a extensão manualmente em modo temporário.

### Chrome, Brave ou Edge

1. Baixe ou clone este repositório.
2. Abra `chrome://extensions/` ou `brave://extensions/`.
3. Ative o modo de desenvolvedor.
4. Clique em `Carregar sem compactação` ou `Load unpacked`.
5. Selecione a pasta:

```text
extensao/
```

### Firefox

Use a página da Mozilla Add-ons Store para instalar diretamente no Firefox:

```text
https://addons.mozilla.org/en-US/firefox/addon/conferea%C3%AD/
```

Para testar uma versão local do código:

1. Baixe ou clone este repositório.
2. Abra `about:debugging#/runtime/this-firefox`.
3. Clique em `Carregar extensão temporária`.
4. Selecione o arquivo:

```text
extensao/manifest.json
```

Depois disso, abra uma notícia, post ou página de interesse e clique no ícone da extensão.

## Backend público

A extensão está configurada para usar a API:

```text
https://confereaiextensao.vercel.app
```

Endpoint de teste:

```text
https://confereaiextensao.vercel.app/health
```

Resposta esperada:

```json
{
  "status": "ok",
  "geminiConfigurado": true,
  "modo": "regras + Gemini",
  "banco": "supabase",
  "supabaseConfigurado": true
}
```

## Site do projeto

O ConfereAí também possui um portal institucional e educativo publicado na Vercel:

```text
https://confereai-site.vercel.app
```

O site apresenta a extensão, seus recursos, metodologia, origem acadêmica, evolução do projeto, autores, política de privacidade e links úteis. Ele também aponta para o repositório do projeto e para a página oficial do ConfereAí na Mozilla Add-ons Store:

```text
https://addons.mozilla.org/en-US/firefox/addon/conferea%C3%AD/
```

## Histórico por instalação

Cada instalação da extensão gera um `clientId` local e envia esse identificador ao backend. Com isso, o histórico e as estatísticas são filtrados por instalação.

Isso significa que usuários diferentes usam o mesmo backend, mas não veem o histórico uns dos outros. Se a extensão for reinstalada ou os dados locais forem apagados, um novo `clientId` será criado.

O histórico pode ser limpo pelo popup ou pelo dashboard. O backend também remove análises antigas automaticamente conforme `HISTORY_RETENTION_DAYS`, com padrão de 180 dias.

## Critérios de análise

As regras locais observam sinais como:

- ausência de autor;
- ausência de data;
- linguagem alarmista;
- pedido de compartilhamento rápido;
- alegações graves sobre fraude eleitoral sem fonte oficial;
- ausência de fonte oficial;
- muitos termos em caixa alta;
- aparência suspeita da URL;
- presença de domínio jornalístico ou institucional conhecido;
- citação de fonte oficial;
- autor e data encontrados.

Pontuação:

- `0 a 2`: baixo risco;
- `3 a 6`: médio risco;
- `7 ou mais`: alto risco.

## Privacidade e segurança

- A chave Gemini fica somente no backend, em variáveis de ambiente da Vercel.
- A chave Supabase usada pelo backend também não fica na extensão.
- A extensão não contém chaves privadas.
- O OCR roda localmente dentro da extensão antes do texto ser enviado para análise.
- O histórico é separado por `clientId`, não por login.
- Arquivos locais como `.env`, bancos SQLite, `.idea/` e `contexto-atualizado.txt` são ignorados pelo Git.

## Estrutura do projeto

```text
confereai/
├── extensao/
│   ├── manifest.json
│   ├── popup.html
│   ├── popup.css
│   ├── popup.js
│   ├── browser-compat.js
│   ├── content.js
│   ├── dashboard.html
│   ├── dashboard.css
│   ├── dashboard.js
│   ├── assets/
│   ├── icons/
│   └── vendor/tesseract/
├── backend/
│   ├── api/index.js
│   ├── app.js
│   ├── server.js
│   ├── database.js
│   ├── rulesService.js
│   ├── keywordService.js
│   ├── geminiService.js
│   ├── analysisService.js
│   ├── package.json
│   ├── vercel.json
│   └── .env.example
└── README.md
```

## Desenvolvimento local

Para rodar o backend localmente:

```bash
cd backend
npm install
npm run dev
```

O backend local roda em:

```text
http://localhost:3000
```

Teste:

```text
http://localhost:3000/health
```

Quando as variáveis do Supabase não estão configuradas, o backend usa SQLite local para desenvolvimento.

Para rodar os testes do backend:

```bash
cd backend
npm test
```

Para gerar ZIPs da extensão em `dist/`:

```bash
npm run package:chrome
npm run package:firefox
```

## Variáveis de ambiente

No backend, use `.env.example` como modelo:

```env
PORT=3000
USE_GEMINI=true
USE_GEMINI_GROUNDING=false
GEMINI_API_KEY=cole-sua-chave-aqui
GEMINI_MODEL=gemini-flash-latest
GEMINI_FALLBACK_MODEL=gemini-3.5-flash
SUPABASE_URL=https://seu-projeto.supabase.co
SUPABASE_SERVICE_ROLE_KEY=cole-sua-chave-secreta-somente-no-backend
HISTORY_RETENTION_DAYS=180
```

Nunca envie `.env`, chaves Gemini ou chaves secretas Supabase para o GitHub.

## Rotas da API

- `GET /health`
- `POST /analisar`
- `GET /historico?clientId=...`
- `DELETE /historico?clientId=...`
- `GET /fontes`
- `GET /estatisticas?clientId=...`

## Limitações

- A ferramenta não comprova verdade ou falsidade.
- Pode haver falsos positivos e falsos negativos.
- A captura da página depende da estrutura do site.
- O OCR pode errar em imagens borradas, cortadas ou com texto pequeno.
- A IA pode falhar, ficar indisponível ou interpretar contexto de forma incorreta.
- O `clientId` separa histórico por instalação, mas não é autenticação de usuário.

## Licença

Este projeto está licenciado sob a licença MIT. Consulte o arquivo `LICENSE` para ver os termos de uso, cópia, modificação e distribuição.

## Autores

- Savio Busana Beckhauser Junior
- Carolina Jardim Ribeiro

## Origem acadêmica e evolução

O ConfereAí nasceu como um projeto acadêmico de educação midiática e está evoluindo para uma extensão real, mantida de forma independente. Essa origem orienta o projeto até hoje: explicar os critérios de análise, evitar promessas de verificação automática definitiva e incentivar checagem em fontes oficiais e jornalísticas confiáveis.

const { app, ensureInitialized } = require("./app");
const { getGeminiMode } = require("./analysisService");
const { isGeminiEnabled } = require("./geminiService");

const port = Number(process.env.PORT || 3000);

ensureInitialized()
  .then(() => {
    app.listen(port, () => {
      console.log(`ConfereAí rodando em http://localhost:${port}`);
      console.log(`Modo atual: ${getGeminiMode()}`);
      const usaSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
      console.log(`Banco atual: ${usaSupabase ? "Supabase" : "SQLite local"}`);

      // server.js só roda fora da Vercel; com Supabase aqui, testes locais gravam no banco configurado.
      if (usaSupabase) {
        console.warn("Atenção: backend local usando o Supabase do .env. Para desenvolvimento, deixe SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY vazios.");
      }

      if (!isGeminiEnabled()) {
        console.log("Gemini não configurado. O backend continuará usando apenas regras locais.");
      }
    });
  })
  .catch((error) => {
    console.error("Erro ao inicializar backend:", error);
    process.exit(1);
  });

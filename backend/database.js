const path = require("path");
const { createClient } = require("@supabase/supabase-js");

// Preview da Vercel nunca usa o banco de produção, mesmo que as variáveis existam
// nesse ambiente: cai no SQLite temporário, só com dados de teste.
const isPreview = process.env.VERCEL_ENV === "preview";
const useSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) && !isPreview;
const databasePath = process.env.SQLITE_PATH
  || (process.env.VERCEL ? "/tmp/confereai.sqlite" : path.join(__dirname, "database.sqlite"));
// Cada chamada ao Supabase tem prazo: conexão travada não segura a requisição.
const SUPABASE_TIMEOUT_MS = Number(process.env.SUPABASE_TIMEOUT_MS) || 5000;

function fetchWithTimeout(input, init = {}) {
  const timeout = AbortSignal.timeout(SUPABASE_TIMEOUT_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
}

// O PostgREST repete chamadas com falha até 3 vezes (esperando 1, 2 e 4 s): com o
// banco fora, isso multiplica o prazo. Aqui quem decide é o disjuntor abaixo.
function withoutRetries(client) {
  const from = client.from.bind(client);
  client.from = (relation) => {
    const query = from(relation);
    for (const method of ["select", "insert", "update", "upsert", "delete"]) {
      const original = query[method].bind(query);
      query[method] = (...args) => {
        const builder = original(...args);
        return typeof builder.retry === "function" ? builder.retry(false) : builder;
      };
    }
    return query;
  };
  return client;
}

// Disjuntor: depois de uma falha do banco, por 30 s, leituras usam as listas
// embutidas e o histórico não é gravado, sem esperar o prazo de novo.
const DATABASE_COOLDOWN_MS = 30 * 1000;
let databaseDownUntil = 0;

function markDatabaseDown() {
  databaseDownUntil = Date.now() + DATABASE_COOLDOWN_MS;
}

function databaseIsDown() {
  return Date.now() < databaseDownUntil;
}

const supabase = useSupabase
  ? withoutRetries(createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
    global: { fetch: fetchWithTimeout }
  }))
  : null;
// SQLite embutido no Node 22.5+: desenvolvimento local, testes e previews.
const db = useSupabase ? null : new (require("node:sqlite").DatabaseSync)(databasePath);

function databaseKind() {
  return useSupabase ? "supabase" : "sqlite";
}

const trustedSourcesSeed = [
  ["TSE", "https://www.tse.jus.br/", "fonte oficial"],
  ["TREs", "https://www.tse.jus.br/institucional/justica-eleitoral", "fonte oficial"],
  ["Agência Lupa", "https://lupa.uol.com.br/", "agência de checagem"],
  ["Aos Fatos", "https://www.aosfatos.org/", "agência de checagem"],
  ["Estadão Verifica", "https://www.estadao.com.br/estadao-verifica/", "agência de checagem"],
  ["Agência Brasil", "https://agenciabrasil.ebc.com.br/", "jornalismo público"],
  ["STF", "https://portal.stf.jus.br/", "fonte oficial"],
  ["Senado", "https://www12.senado.leg.br/", "fonte oficial"],
  ["Câmara dos Deputados", "https://www.camara.leg.br/", "fonte oficial"]
];

const trustedSourceUrlOverrides = {
  TREs: "https://www.tse.jus.br/institucional/justica-eleitoral"
};

const keywordSeed = [
  ["urna eletrônica", "processo eleitoral", 2],
  ["fraude eleitoral", "risco", 3],
  ["TSE", "instituição", 1],
  ["TRE", "instituição", 1],
  ["apuração", "processo eleitoral", 1],
  ["votação", "processo eleitoral", 1],
  ["pesquisa eleitoral", "campanha", 1],
  ["candidato", "campanha", 1],
  ["partido", "campanha", 1],
  ["eleição cancelada", "risco", 3],
  ["voto roubado", "risco", 3],
  ["sistema eleitoral", "processo eleitoral", 1],
  ["Justiça Eleitoral", "instituição", 1],
  ["boletim de urna", "processo eleitoral", 2],
  ["auditoria", "processo eleitoral", 1],
  ["urna fraudada", "risco", 3],
  ["apuração manipulada", "risco", 3]
];
const DEFAULT_HISTORY_RETENTION_DAYS = 180;

async function run(sql, params = []) {
  const result = db.prepare(sql).run(...params);
  return { id: Number(result.lastInsertRowid), changes: Number(result.changes) };
}

async function all(sql, params = []) {
  return db.prepare(sql).all(...params).map((row) => ({ ...row }));
}

async function initializeDatabase() {
  if (useSupabase) {
    await seedTrustedSourcesSupabase();
    await seedKeywordsSupabase();
    await purgeOldAnalyses();
    return;
  }

  await run(`
    CREATE TABLE IF NOT EXISTS analises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titulo TEXT,
      url TEXT,
      texto_resumo TEXT,
      classificacao TEXT,
      pontuacao INTEGER,
      sinais_json TEXT,
      palavras_chave_json TEXT,
      analise_ia TEXT,
      modo TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await ensureColumn("analises", "criterios_json", "TEXT");
  await ensureColumn("analises", "observacoes", "TEXT");
  await ensureColumn("analises", "gemini_status", "TEXT");
  await ensureColumn("analises", "client_id", "TEXT");

  await run(`
    CREATE TABLE IF NOT EXISTS fontes_confiaveis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      tipo TEXT NOT NULL,
      ativo INTEGER DEFAULT 1
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS palavras_chave (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      termo TEXT NOT NULL UNIQUE,
      categoria TEXT NOT NULL,
      peso INTEGER DEFAULT 1
    )
  `);

  await seedTrustedSources();
  await seedKeywords();
  await purgeOldAnalyses();
}

async function ensureColumn(table, column, type) {
  const rows = await all(`PRAGMA table_info(${table})`);
  const exists = rows.some((row) => row.name === column);

  if (!exists) {
    await run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

async function seedTrustedSources() {
  for (const source of trustedSourcesSeed) {
    await run(
      "INSERT OR IGNORE INTO fontes_confiaveis (nome, url, tipo, ativo) VALUES (?, ?, ?, 1)",
      source
    );
  }
}

async function seedKeywords() {
  for (const keyword of keywordSeed) {
    await run(
      "INSERT OR IGNORE INTO palavras_chave (termo, categoria, peso) VALUES (?, ?, ?)",
      keyword
    );
  }
}

async function saveAnalysis(analysis) {
  // Análise sem dono (versão antiga ou credencial inválida) não vai para o histórico:
  // ninguém conseguiria vê-la, e guardar sem necessidade só acumula dado pessoal.
  if (!analysis.clientId) {
    return { id: null, changes: 0 };
  }

  if (databaseIsDown()) {
    throw new Error("banco indisponível: histórico não gravado");
  }

  if (useSupabase) {
    const { error } = await supabase.from("analises").insert({
      client_id: analysis.clientId,
      titulo: analysis.titulo,
      url: analysis.url,
      texto_resumo: analysis.textoResumo,
      classificacao: analysis.classificacao,
      pontuacao: analysis.pontuacao,
      sinais_json: analysis.sinais || [],
      criterios_json: analysis.criterios || [],
      palavras_chave_json: analysis.palavrasChave || [],
      analise_ia: analysis.analiseIA || "",
      gemini_status: analysis.geminiStatus || "",
      observacoes: analysis.observacoes || "",
      modo: analysis.modo
    });

    if (error) {
      throw error;
    }

    return { id: null, changes: 1 };
  }

  return run(
    `INSERT INTO analises (
      client_id,
      titulo,
      url,
      texto_resumo,
      classificacao,
      pontuacao,
      sinais_json,
      criterios_json,
      palavras_chave_json,
      analise_ia,
      gemini_status,
      observacoes,
      modo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      analysis.clientId,
      analysis.titulo,
      analysis.url,
      analysis.textoResumo,
      analysis.classificacao,
      analysis.pontuacao,
      JSON.stringify(analysis.sinais || []),
      JSON.stringify(analysis.criterios || []),
      JSON.stringify(analysis.palavrasChave || []),
      analysis.analiseIA || "",
      analysis.geminiStatus || "",
      analysis.observacoes || "",
      analysis.modo
    ]
  );
}

async function getKeywordTerms() {
  try {
    if (databaseIsDown()) {
      throw new Error("banco marcado como fora");
    }
    return await readKeywordTerms();
  } catch (error) {
    markDatabaseDown();
    logDatabaseFallback("palavras-chave", error);
    return keywordSeed.map(([termo]) => termo).sort((a, b) => a.localeCompare(b));
  }
}

async function readKeywordTerms() {
  if (useSupabase) {
    const { data, error } = await supabase
      .from("palavras_chave")
      .select("*");

    if (error) {
      throw error;
    }

    return (data || []).map((row) => row.palavra || row.termo).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }

  const rows = await all("SELECT termo FROM palavras_chave ORDER BY termo ASC");
  return rows.map((row) => row.termo);
}

async function deleteHistory(clientId) {
  if (!clientId) {
    return { deleted: 0 };
  }

  if (useSupabase) {
    const { error } = await supabase
      .from("analises")
      .delete()
      .eq("client_id", clientId);

    if (error) {
      throw error;
    }

    return { deleted: null };
  }

  const result = await run("DELETE FROM analises WHERE client_id = ?", [clientId]);
  return { deleted: result.changes };
}

async function purgeOldAnalyses() {
  const retentionDays = Number(process.env.HISTORY_RETENTION_DAYS || DEFAULT_HISTORY_RETENTION_DAYS);

  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    return { deleted: 0 };
  }

  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  if (useSupabase) {
    const { error } = await supabase
      .from("analises")
      .delete()
      .lt("created_at", cutoff);

    if (error) {
      throw error;
    }

    return { deleted: null };
  }

  const result = await run("DELETE FROM analises WHERE datetime(created_at) < datetime(?)", [cutoff]);
  return { deleted: result.changes };
}

async function getHistory(clientId) {
  if (!clientId) {
    return [];
  }

  if (useSupabase) {
    let query = supabase
      .from("analises")
      .select("id, titulo, url, texto_resumo, classificacao, pontuacao, sinais_json, criterios_json, palavras_chave_json, analise_ia, gemini_status, observacoes, modo, created_at")
      .order("id", { ascending: false })
      .limit(20);

    if (clientId) {
      query = query.eq("client_id", clientId);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    return data || [];
  }

  const params = [];
  const where = clientId ? "WHERE client_id = ?" : "";

  if (clientId) {
    params.push(clientId);
  }

  return all(
    `SELECT
      id,
      titulo,
      url,
      texto_resumo,
      classificacao,
      pontuacao,
      sinais_json,
      criterios_json,
      palavras_chave_json,
      analise_ia,
      gemini_status,
      observacoes,
      modo,
      created_at
    FROM analises
    ${where}
    ORDER BY id DESC
    LIMIT 20`,
    params
  );
}

// Sem banco, a análise continua com as listas embutidas (as mesmas do seed).
function logDatabaseFallback(what, error) {
  console.error(`Banco indisponível (${what}); usando a lista embutida:`, error && (error.code || error.name || "erro"));
}

async function getTrustedSources() {
  try {
    if (databaseIsDown()) {
      throw new Error("banco marcado como fora");
    }
    return await readTrustedSources();
  } catch (error) {
    markDatabaseDown();
    logDatabaseFallback("fontes", error);
    return normalizeTrustedSources(trustedSourcesSeed.map(([nome, url, tipo], index) => ({ id: index + 1, nome, url, tipo })));
  }
}

async function readTrustedSources() {
  if (useSupabase) {
    const { data, error } = await supabase
      .from("fontes_confiaveis")
      .select("id, nome, url, tipo")
      .neq("nome", "Fato ou Boato")
      .order("nome", { ascending: true });

    if (error) {
      throw error;
    }

    return normalizeTrustedSources(data || []);
  }

  return normalizeTrustedSources(await all(
    `SELECT id, nome, url, tipo, ativo
    FROM fontes_confiaveis
    WHERE ativo = 1
      AND nome <> 'Fato ou Boato'
    ORDER BY nome ASC`
  ));
}

function normalizeTrustedSources(sources) {
  return sources.map((source) => ({
    ...source,
    url: trustedSourceUrlOverrides[source.nome] || source.url
  }));
}

async function getStats(clientId) {
  if (!clientId) {
    return { total: 0, comGemini: 0, regrasLocais: 0, porClassificacao: [] };
  }

  if (useSupabase) {
    let query = supabase
      .from("analises")
      .select("classificacao, modo");

    if (clientId) {
      query = query.eq("client_id", clientId);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    const rows = data || [];
    const byRiskMap = new Map();

    for (const row of rows) {
      const key = row.classificacao || "Sem classificação";
      byRiskMap.set(key, (byRiskMap.get(key) || 0) + 1);
    }

    return {
      total: rows.length,
      comGemini: rows.filter((row) => row.modo === "regras + Gemini").length,
      regrasLocais: rows.filter((row) => row.modo === "regras locais").length,
      porClassificacao: Array.from(byRiskMap, ([classificacao, total]) => ({ classificacao, total }))
    };
  }

  const params = [];
  const where = clientId ? "WHERE client_id = ?" : "";

  if (clientId) {
    params.push(clientId);
  }

  const totals = await all(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN modo = 'regras + Gemini' THEN 1 ELSE 0 END) AS com_gemini,
      SUM(CASE WHEN modo = 'regras locais' THEN 1 ELSE 0 END) AS regras_locais
    FROM analises
    ${where}
  `, params);
  const byRisk = await all(`
    SELECT classificacao, COUNT(*) AS total
    FROM analises
    ${where}
    GROUP BY classificacao
    ORDER BY total DESC
  `, params);

  return {
    total: totals[0].total || 0,
    comGemini: totals[0].com_gemini || 0,
    regrasLocais: totals[0].regras_locais || 0,
    porClassificacao: byRisk
  };
}

async function seedTrustedSourcesSupabase() {
  const { count, error: countError } = await supabase
    .from("fontes_confiaveis")
    .select("id", { count: "exact", head: true });

  if (countError) {
    throw countError;
  }

  if (count && count > 0) {
    return;
  }

  const { error } = await supabase.from("fontes_confiaveis").insert(
    trustedSourcesSeed.map(([nome, url, tipo]) => ({ nome, url, tipo }))
  );

  if (error) {
    throw error;
  }
}

async function seedKeywordsSupabase() {
  const { count, error: countError } = await supabase
    .from("palavras_chave")
    .select("id", { count: "exact", head: true });

  if (countError) {
    throw countError;
  }

  if (count && count > 0) {
    return;
  }

  const { error } = await supabase.from("palavras_chave").insert(
    keywordSeed.map(([palavra, categoria, peso]) => ({ palavra, categoria, peso }))
  );

  if (!error) {
    return;
  }

  const fallback = await supabase.from("palavras_chave").insert(
    keywordSeed.map(([termo, categoria, peso]) => ({ termo, categoria, peso }))
  );

  if (fallback.error) {
    throw fallback.error;
  }
}

module.exports = {
  databaseKind,
  markDatabaseDown,
  initializeDatabase,
  saveAnalysis,
  deleteHistory,
  getKeywordTerms,
  getHistory,
  getTrustedSources,
  getStats,
  purgeOldAnalyses
};

"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/collector.ts
var collector_exports = {};
__export(collector_exports, {
  collectQuestions: () => collectQuestions,
  validatePublicHttpUrl: () => validatePublicHttpUrl
});
module.exports = __toCommonJS(collector_exports);
var import_genai = require("@google/genai");
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw Object.assign(
      new Error("GEMINI_API_KEY n\xE3o configurada no servidor. Configure a vari\xE1vel GEMINI_API_KEY nas vari\xE1veis de ambiente (Vercel ou Settings > Secrets)."),
      { status: 503 }
    );
  }
  return new import_genai.GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
function normalizeText(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function isPrivateOrBlockedHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "0.0.0.0" || host === "::1" || host.endsWith(".local") || host.endsWith(".internal") || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (a === 127 || a === 10 || a === 0 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168) {
      return true;
    }
  }
  return false;
}
function validatePublicHttpUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || trimmed.length > 2e3) {
    throw Object.assign(new Error("Informe uma URL v\xE1lida."), { status: 400 });
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw Object.assign(new Error("URL inv\xE1lida. Use o formato https://..."), { status: 400 });
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw Object.assign(new Error("Apenas URLs HTTP ou HTTPS s\xE3o permitidas."), { status: 400 });
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw Object.assign(new Error("Endere\xE7o de URL n\xE3o permitido."), { status: 400 });
  }
  return parsed.toString();
}
function sanitizeHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "";
  try {
    const u = new URL(rawUrl.trim());
    if (["http:", "https:"].includes(u.protocol) && !isPrivateOrBlockedHost(u.hostname)) {
      return u.toString().slice(0, 1e3);
    }
  } catch {
  }
  return "";
}
var EXTRACTION_SCHEMA = {
  type: import_genai.Type.ARRAY,
  items: {
    type: import_genai.Type.OBJECT,
    properties: {
      enunciado: {
        type: import_genai.Type.STRING,
        description: "Enunciado completo e claro da quest\xE3o."
      },
      alternativas: {
        type: import_genai.Type.ARRAY,
        items: { type: import_genai.Type.STRING },
        description: 'Lista com 2 a 5 alternativas (sem prefixo A), B), etc.). Para Certo/Errado use ["Certo", "Errado"].'
      },
      gabarito: {
        type: import_genai.Type.STRING,
        description: "Letra da alternativa correta: A, B, C, D ou E."
      },
      explicacao: {
        type: import_genai.Type.STRING,
        description: "Coment\xE1rio explicativo justificando por que o gabarito est\xE1 correto."
      },
      banca: {
        type: import_genai.Type.STRING,
        description: "Nome da banca organizadora (ex: FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio). Obrigat\xF3rio."
      },
      prova: {
        type: import_genai.Type.STRING,
        description: 'Nome completo da prova/concurso onde a quest\xE3o foi aplicada (ex: "PMERJ \u2014 Soldado Policial Militar (2024)" ou "TRT 2\xAA Regi\xE3o \u2014 Analista Judici\xE1rio"). Obrigat\xF3rio.'
      },
      ano: {
        type: import_genai.Type.STRING,
        description: 'Ano de aplica\xE7\xE3o da prova (ex: "2024").'
      },
      cargoSugerido: {
        type: import_genai.Type.STRING,
        description: "Nome do cargo ao qual a quest\xE3o pertence (preferindo cargos existentes quando compat\xEDvel)."
      },
      cargoDescricaoSugerida: {
        type: import_genai.Type.STRING,
        description: "Descri\xE7\xE3o curta do cargo caso seja um novo cargo."
      },
      materiaSugerida: {
        type: import_genai.Type.STRING,
        description: "Nome da mat\xE9ria/disciplina da quest\xE3o (ex: L\xEDngua Portuguesa, Direito Constitucional, Racioc\xEDnio L\xF3gico)."
      },
      fonte: {
        type: import_genai.Type.STRING,
        description: "URL da fonte p\xFAblica onde a quest\xE3o ou prova foi encontrada, se dispon\xEDvel."
      }
    },
    required: [
      "enunciado",
      "alternativas",
      "gabarito",
      "explicacao",
      "banca",
      "prova",
      "ano",
      "cargoSugerido",
      "materiaSugerida"
    ]
  }
};
function buildCatalogContext(catalog) {
  const cargosList = catalog.cargos.slice(0, 60).map((c) => `- ${c.nome}`).join("\n");
  const materiasList = catalog.materias.slice(0, 120).map((m) => {
    const cargo = catalog.cargos.find((c) => c.id === m.cargoId);
    return `- ${m.nome} (Cargo: ${cargo ? cargo.nome : m.cargoId})`;
  }).join("\n");
  return [
    "Cargos j\xE1 cadastrados na plataforma (reutilize o nome exato quando compat\xEDvel):",
    cargosList || "(nenhum cargo cadastrado ainda)",
    "",
    "Mat\xE9rias j\xE1 cadastradas na plataforma (reutilize o nome exato quando compat\xEDvel):",
    materiasList || "(nenhuma mat\xE9ria cadastrada ainda)"
  ].join("\n");
}
function matchExistingCargo(suggested, cargos) {
  const norm = normalizeText(suggested);
  if (!norm) return void 0;
  const exact = cargos.find((c) => normalizeText(c.nome) === norm);
  if (exact) return exact;
  const contains = cargos.find((c) => {
    const cn = normalizeText(c.nome);
    return cn.includes(norm) || norm.includes(cn);
  });
  if (contains) return contains;
  const tokens = new Set(norm.split(" ").filter((w) => w.length >= 4));
  if (tokens.size === 0) return void 0;
  let best;
  for (const c of cargos) {
    const cTokens = normalizeText(c.nome).split(" ").filter((w) => w.length >= 4);
    const hits = cTokens.filter((t) => tokens.has(t)).length;
    const score = hits / Math.max(tokens.size, cTokens.length, 1);
    if (hits >= 1 && score >= 0.5 && (!best || score > best.score)) {
      best = { cargo: c, score };
    }
  }
  return best?.cargo;
}
var MATERIA_ALIASES = {
  "lingua portuguesa": ["portugues", "interpretacao de texto", "gramatica"],
  "matematica e raciocinio logico": ["matematica", "raciocinio logico", "rlm", "logica"],
  "direito administrativo": ["administrativo", "lei 8112", "atos administrativos", "licitacoes"],
  "direito constitucional": ["constitucional", "constituicao federal"],
  "direito penal": ["penal", "codigo penal"],
  "direito processual penal": ["processo penal", "cpp"],
  "informatica": ["nocoes de informatica", "ti", "tecnologia da informacao"]
};
function matchExistingMateria(suggested, cargoId, materias) {
  if (!cargoId) return void 0;
  const scoped = materias.filter((m) => m.cargoId === cargoId);
  if (scoped.length === 0) return void 0;
  const norm = normalizeText(suggested);
  if (!norm) return void 0;
  const exact = scoped.find((m) => normalizeText(m.nome) === norm);
  if (exact) return exact;
  const contains = scoped.find((m) => {
    const mn = normalizeText(m.nome);
    return mn.includes(norm) || norm.includes(mn);
  });
  if (contains) return contains;
  for (const m of scoped) {
    const mn = normalizeText(m.nome);
    const aliases = MATERIA_ALIASES[mn] || [];
    if (aliases.some((a) => norm.includes(a) || a.includes(norm))) {
      return m;
    }
  }
  return void 0;
}
function isDuplicateQuestion(enunciado, existing) {
  const norm = normalizeText(enunciado);
  if (!norm) return false;
  const prefix = norm.slice(0, 90);
  const tokens = norm.split(" ").filter((w) => w.length >= 4);
  return existing.some((q) => {
    const qNorm = normalizeText(q.enunciado);
    if (!qNorm) return false;
    if (qNorm === norm || prefix.length >= 30 && qNorm.includes(prefix)) {
      return true;
    }
    if (tokens.length >= 6) {
      const qTokens = new Set(qNorm.split(" ").filter((w) => w.length >= 4));
      const overlap = tokens.filter((t) => qTokens.has(t)).length / tokens.length;
      if (overlap >= 0.85) return true;
    }
    return false;
  });
}
function linkAndNormalizeCandidates(rawItems, catalog, fallbackUrls = []) {
  const letters = ["A", "B", "C", "D", "E"];
  const out = [];
  for (let idx = 0; idx < rawItems.length; idx++) {
    const item = rawItems[idx];
    const enunciado = String(item.enunciado || "").trim().slice(0, 4e3);
    if (enunciado.length < 15 || /consulte o enunciado|no caderno oficial/i.test(enunciado)) continue;
    const rawAlts = Array.isArray(item.alternativas) ? item.alternativas.map((a) => String(a || "").replace(/^[A-Ea-e]\)\s*/, "").trim()).filter((a) => Boolean(a) && !/alternativa [a-e] no caderno/i.test(a)).slice(0, 5) : [];
    if (rawAlts.length < 2) continue;
    const rawGab = String(item.gabarito || "A").trim().toUpperCase().slice(0, 1);
    const maxLetterIdx = rawAlts.length - 1;
    const gabIdx = letters.indexOf(rawGab);
    const gabarito = letters[gabIdx >= 0 && gabIdx <= maxLetterIdx ? gabIdx : 0];
    const banca = String(item.banca || "").trim().slice(0, 120) || "Banca n\xE3o informada";
    const prova = String(item.prova || "").trim().slice(0, 240) || "Prova oficial n\xE3o especificada";
    const ano = String(item.ano || "").trim().slice(0, 20);
    const explicacao = String(item.explicacao || "").trim().slice(0, 3e3) || `Gabarito oficial: alternativa ${gabarito} (${banca}${ano ? " - " + ano : ""}).`;
    const cargoSugerido = String(item.cargoSugerido || "").trim().slice(0, 140) || "Concursos Gerais";
    const cargoDescricaoSugerida = String(item.cargoDescricaoSugerida || "").trim().slice(0, 280) || `Quest\xF5es de concursos para o cargo de ${cargoSugerido}.`;
    const materiaSugerida = String(item.materiaSugerida || "").trim().slice(0, 140) || "Conhecimentos Gerais";
    const matchedCargo = matchExistingCargo(cargoSugerido, catalog.cargos);
    const matchedMateria = matchedCargo ? matchExistingMateria(materiaSugerida, matchedCargo.id, catalog.materias) : void 0;
    const itemUrl = sanitizeHttpUrl(item.fonte) || sanitizeHttpUrl(fallbackUrls[0]) || "";
    out.push({
      tempId: `cand_${Date.now().toString(36)}_${idx}`,
      enunciado,
      alternativas: rawAlts,
      gabarito,
      explicacao,
      banca,
      prova,
      ano,
      fonte: itemUrl,
      cargoSugerido: matchedCargo ? matchedCargo.nome : cargoSugerido,
      cargoDescricaoSugerida,
      materiaSugerida: matchedMateria ? matchedMateria.nome : materiaSugerida,
      matchedCargoId: matchedCargo ? matchedCargo.id : "",
      matchedMateriaId: matchedMateria ? matchedMateria.id : "",
      isNewCargo: !matchedCargo,
      isNewMateria: !matchedMateria,
      possibleDuplicate: isDuplicateQuestion(enunciado, catalog.questoes)
    });
  }
  return out;
}
async function normalizeToStructuredJson(ai, sourceMaterial, catalog, hints) {
  const catalogContext = buildCatalogContext(catalog);
  const prompt = [
    "Converta o material de quest\xF5es de concursos abaixo em um array JSON estrito.",
    "REGRAS OBRIGAT\xD3RIAS:",
    "1. Extraia no m\xE1ximo " + hints.quantidade + " quest\xF5es completas e reais presentes no material.",
    '2. TODA quest\xE3o DEVE citar explicitamente a "banca" (ex: FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio) e a "prova" (concurso, \xF3rg\xE3o e nome/tipo da prova em que a quest\xE3o estava presente, ex: "TRT 2\xAA Regi\xE3o \u2014 Analista Judici\xE1rio").',
    "3. Nunca invente uma prova ou banca falsa; use exatamente a banca e prova indicadas no material.",
    '4. Para quest\xF5es estilo Cebraspe Certo/Errado, use alternativas ["Certo", "Errado"] e gabarito "A" (Certo) ou "B" (Errado).',
    '5. Transcreva SEMPRE o enunciado e todas as alternativas por completo no JSON; NUNCA responda "consulte o PDF" ou "alternativa no caderno".',
    "6. Em cargoSugerido e materiaSugerida, reutilize exatamente o nome de um cargo/mat\xE9ria existente abaixo quando corresponder; caso contr\xE1rio, proponha um nome claro e padronizado.",
    hints.bancas?.length ? `Bancas desejadas: ${hints.bancas.join(", ")}` : "",
    hints.cargo ? `Cargo alvo sugerido: ${hints.cargo}` : "",
    hints.materia ? `Mat\xE9ria alvo sugerida: ${hints.materia}` : "",
    hints.ano ? `Ano de refer\xEAncia: ${hints.ano}` : "",
    hints.sourceUrls?.length ? `Fontes web encontradas:
${hints.sourceUrls.slice(0, 8).join("\n")}` : "",
    "",
    catalogContext,
    "",
    "MATERIAL EXTRA\xCDDO:",
    sourceMaterial.slice(0, 6e4)
  ].filter(Boolean).join("\n");
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      systemInstruction: "Voc\xEA \xE9 um especialista em organiza\xE7\xE3o de bancos de quest\xF5es de concursos p\xFAblicos brasileiros. Responda somente com JSON v\xE1lido seguindo o schema.",
      responseMimeType: "application/json",
      responseSchema: EXTRACTION_SCHEMA
    }
  });
  const text = (response.text ?? "[]").trim();
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [];
}
function mapGeminiError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("GEMINI_API_KEY")) {
    throw Object.assign(new Error(msg), { status: 503 });
  }
  if (msg.includes("403") || msg.includes("PERMISSION_DENIED") || msg.includes("API_KEY_INVALID")) {
    throw Object.assign(
      new Error("Chave da API Gemini inv\xE1lida ou sem permiss\xE3o. Verifique GEMINI_API_KEY em Settings > Secrets."),
      { status: 503 }
    );
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    throw Object.assign(
      new Error("Limite de requisi\xE7\xF5es da API Gemini atingido no momento. Tente novamente em instantes."),
      { status: 429 }
    );
  }
  const status = typeof err?.status === "number" ? err.status : 502;
  throw Object.assign(new Error(`Falha ao coletar quest\xF5es: ${msg}`), { status });
}
async function collectQuestions(req) {
  const mode = req.mode;
  if (!["search", "url", "text_pdf"].includes(mode)) {
    throw Object.assign(new Error("Modo de coleta inv\xE1lido."), { status: 400 });
  }
  const catalog = {
    cargos: Array.isArray(req.catalog?.cargos) ? req.catalog.cargos.slice(0, 200) : [],
    materias: Array.isArray(req.catalog?.materias) ? req.catalog.materias.slice(0, 1e3) : [],
    questoes: Array.isArray(req.catalog?.questoes) ? req.catalog.questoes.slice(0, 2e3) : []
  };
  const quantidade = Math.max(1, Math.min(15, Math.round(Number(req.quantidade) || 5)));
  const ai = getAiClient();
  try {
    if (mode === "search") {
      const bancas2 = Array.isArray(req.bancas) ? req.bancas.map((b) => String(b).trim()).filter(Boolean).slice(0, 8) : [];
      const cargo2 = String(req.cargo || "").trim().slice(0, 120);
      const materia2 = String(req.materia || "").trim().slice(0, 120);
      const ano2 = String(req.ano || "").trim().slice(0, 10);
      const tema = String(req.tema || "").trim().slice(0, 200);
      if (!bancas2.length && !cargo2 && !materia2 && !tema) {
        throw Object.assign(
          new Error("Informe pelo menos uma banca, cargo, mat\xE9ria ou tema para buscar."),
          { status: 400 }
        );
      }
      const searchPrompt = [
        `Pesquise na web ${quantidade} quest\xF5es reais de concursos p\xFAblicos brasileiros j\xE1 aplicadas em provas oficiais.`,
        bancas2.length ? `Bancas organizadoras priorit\xE1rias: ${bancas2.join(", ")}.` : "Bancas brasileiras variadas (FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio).",
        cargo2 ? `Cargo / \xE1rea relacionada: ${cargo2}.` : "",
        materia2 ? `Mat\xE9ria / disciplina: ${materia2}.` : "",
        ano2 ? `Ano preferencial: ${ano2}.` : "",
        tema ? `Assunto espec\xEDfico: ${tema}.` : "",
        "",
        "Para CADA quest\xE3o encontrada, transcreva obrigatoriamente:",
        "- Banca organizadora",
        "- Nome completo da prova / concurso / \xF3rg\xE3o e ano em que ela foi aplicada",
        "- Cargo e mat\xE9ria da prova",
        "- Enunciado completo",
        "- Todas as alternativas (ou Certo/Errado no padr\xE3o Cebraspe)",
        "- Gabarito oficial e breve explica\xE7\xE3o",
        "- URL da fonte encontrada"
      ].filter(Boolean).join("\n");
      const searchResponse = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: searchPrompt,
        config: {
          tools: [{ googleSearch: {} }]
        }
      });
      const chunks = searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources = chunks.map((c) => c.web).filter((w) => Boolean(w?.uri)).map((w) => ({
        uri: sanitizeHttpUrl(w.uri),
        title: String(w.title || w.uri).slice(0, 140)
      })).filter((s) => Boolean(s.uri));
      const rawText2 = (searchResponse.text ?? "").trim();
      if (!rawText2) {
        throw Object.assign(new Error("Nenhuma quest\xE3o encontrada para os crit\xE9rios informados."), { status: 404 });
      }
      const structured2 = await normalizeToStructuredJson(ai, rawText2, catalog, {
        bancas: bancas2,
        cargo: cargo2,
        materia: materia2,
        ano: ano2,
        quantidade,
        sourceUrls: sources.map((s) => s.uri)
      });
      const candidates2 = linkAndNormalizeCandidates(
        structured2,
        catalog,
        sources.map((s) => s.uri)
      );
      return { candidates: candidates2, sources };
    }
    if (mode === "url") {
      const safeUrl = validatePublicHttpUrl(req.url || "");
      const cargo2 = String(req.cargo || "").trim().slice(0, 120);
      const materia2 = String(req.materia || "").trim().slice(0, 120);
      const urlPrompt = [
        `Acesse e leia o conte\xFAdo da p\xE1gina ${safeUrl}.`,
        `Extraia at\xE9 ${quantidade} quest\xF5es de concurso p\xFAblico presentes nesta p\xE1gina.`,
        cargo2 ? `Cargo de refer\xEAncia (caso a p\xE1gina n\xE3o cite): ${cargo2}.` : "",
        materia2 ? `Mat\xE9ria de refer\xEAncia (caso a p\xE1gina n\xE3o cite): ${materia2}.` : "",
        "Transcreva banca, nome completo da prova/concurso, ano, enunciado completo, alternativas, gabarito oficial e explica\xE7\xE3o."
      ].filter(Boolean).join("\n");
      const urlResponse = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: urlPrompt,
        config: {
          tools: [{ urlContext: {} }]
        }
      });
      const extractedText = (urlResponse.text ?? "").trim();
      if (!extractedText) {
        throw Object.assign(new Error("N\xE3o foi poss\xEDvel extrair quest\xF5es desta URL."), { status: 422 });
      }
      const structured2 = await normalizeToStructuredJson(ai, extractedText, catalog, {
        cargo: cargo2,
        materia: materia2,
        quantidade,
        sourceUrls: [safeUrl]
      });
      const candidates2 = linkAndNormalizeCandidates(structured2, catalog, [safeUrl]);
      return {
        candidates: candidates2,
        sources: [{ title: safeUrl, uri: safeUrl }]
      };
    }
    const rawText = String(req.rawText || "").trim();
    const pdfBase64 = String(req.pdfBase64 || "").trim();
    if (!rawText && !pdfBase64) {
      throw Object.assign(
        new Error("Envie um arquivo PDF de prova ou cole o texto das quest\xF5es."),
        { status: 400 }
      );
    }
    if (pdfBase64.length > 85e5) {
      throw Object.assign(new Error("O arquivo PDF excede o limite m\xE1ximo de 6 MB."), { status: 400 });
    }
    const cargo = String(req.cargo || "").trim().slice(0, 120);
    const materia = String(req.materia || "").trim().slice(0, 120);
    const ano = String(req.ano || "").trim().slice(0, 10);
    const bancas = Array.isArray(req.bancas) ? req.bancas.map((b) => String(b).trim()).filter(Boolean) : [];
    const catalogContext = buildCatalogContext(catalog);
    const extractionPrompt = [
      `Extraia at\xE9 ${quantidade} quest\xF5es de concurso p\xFAblico do conte\xFAdo fornecido.`,
      "REGRAS OBRIGAT\xD3RIAS:",
      "1. Toda quest\xE3o DEVE conter banca e prova (nome do concurso/\xF3rg\xE3o/caderno onde estava presente).",
      "2. Se o PDF ou texto contiver cabe\xE7alho da prova (banca, \xF3rg\xE3o, cargo, ano), utilize essas informa\xE7\xF5es em todas as quest\xF5es extra\xEDdas.",
      "3. Se o gabarito estiver ao final do documento/texto ou impl\xEDcito, associe-o corretamente e gere uma explica\xE7\xE3o did\xE1tica objetiva.",
      "4. Relacione cada quest\xE3o ao cargo e mat\xE9ria mais adequados (reutilizando nomes existentes abaixo quando compat\xEDvel).",
      bancas.length ? `Banca informada pelo admin: ${bancas.join(", ")}.` : "",
      cargo ? `Cargo informado pelo admin: ${cargo}.` : "",
      materia ? `Mat\xE9ria informada pelo admin: ${materia}.` : "",
      ano ? `Ano informado pelo admin: ${ano}.` : "",
      "",
      catalogContext,
      rawText ? `
TEXTO COLADO PELO ADMIN:
${rawText.slice(0, 6e4)}` : ""
    ].filter(Boolean).join("\n");
    const parts = [];
    if (pdfBase64) {
      const cleanedBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, "");
      parts.push({
        inlineData: {
          mimeType: "application/pdf",
          data: cleanedBase64
        }
      });
    }
    parts.push({ text: extractionPrompt });
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: { parts },
      config: {
        systemInstruction: "Voc\xEA \xE9 um extrator rigoroso de quest\xF5es de provas de concurso p\xFAblico. Responda apenas com JSON v\xE1lido seguindo o schema.",
        responseMimeType: "application/json",
        responseSchema: EXTRACTION_SCHEMA
      }
    });
    const jsonText = (response.text ?? "[]").trim();
    const parsed = JSON.parse(jsonText);
    const structured = Array.isArray(parsed) ? parsed : [];
    const candidates = linkAndNormalizeCandidates(structured, catalog, []);
    return { candidates, sources: [] };
  } catch (err) {
    if (err && typeof err.status === "number" && err.status < 500) {
      throw err;
    }
    mapGeminiError(err);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  collectQuestions,
  validatePublicHttpUrl
});

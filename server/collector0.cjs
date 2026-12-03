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
  filterAndDeduplicateCandidates: () => filterAndDeduplicateCandidates,
  linkAndNormalizeCandidates: () => linkAndNormalizeCandidates,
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
function normalizeQuestionStem(enunciado) {
  const stripped = String(enunciado ?? "").replace(/^\s*(?:quest[aã]o\s*)?\d{1,4}\s*(?:[).:\-–—]|º|ª)?\s+/i, "").replace(/^\s*\(\s*[^)]{2,40}\s*\)\s*/i, "");
  return normalizeText(stripped);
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
function decodeHtmlEntities(text) {
  return text.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&ndash;|&mdash;/gi, "-").replace(/&ordm;/gi, "\xBA").replace(/&ordf;/gi, "\xAA").replace(/&#(\d+);/g, (_, num) => {
    const code = Number(num);
    return Number.isFinite(code) && code > 0 && code < 65535 ? String.fromCharCode(code) : " ";
  });
}
function htmlToReadableText(html) {
  const withoutNoise = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "\n").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "\n").replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "\n").replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "\n").replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, "\n").replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, "\n").replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, "\n").replace(/<(?:br|p|div|li|tr|h[1-6]|section|article)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withoutNoise).replace(/[ \t\r]+/g, " ").replace(/\n\s+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
async function resolvePublicRedirectUrl(startUrl) {
  let current = sanitizeHttpUrl(startUrl);
  if (!current) return "";
  for (let hop = 0; hop < 4; hop++) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch {
      return "";
    }
    if (isPrivateOrBlockedHost(parsed.hostname)) return "";
    try {
      const resp = await fetch(current, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; SimulaConcurso/1.0)",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8"
        },
        signal: AbortSignal.timeout(4500)
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get("location");
        if (!loc) break;
        const nextUrl = new URL(loc, current).toString();
        const safeNext = sanitizeHttpUrl(nextUrl);
        if (!safeNext) return "";
        current = safeNext;
        continue;
      }
      try {
        await resp.body?.cancel();
      } catch {
      }
      break;
    } catch {
      break;
    }
  }
  return current;
}
async function fetchReadablePageText(targetUrl) {
  let current = sanitizeHttpUrl(targetUrl);
  if (!current) return { url: "", text: "" };
  for (let hop = 0; hop < 4; hop++) {
    let parsed;
    try {
      parsed = new URL(current);
    } catch {
      return { url: "", text: "" };
    }
    if (!["http:", "https:"].includes(parsed.protocol) || isPrivateOrBlockedHost(parsed.hostname)) {
      return { url: "", text: "" };
    }
    try {
      const resp = await fetch(current, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
          "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
        },
        signal: AbortSignal.timeout(6500)
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get("location");
        if (!loc) return { url: current, text: "" };
        const nextUrl = sanitizeHttpUrl(new URL(loc, current).toString());
        if (!nextUrl) return { url: "", text: "" };
        current = nextUrl;
        continue;
      }
      if (!resp.ok) {
        return { url: current, text: "" };
      }
      const contentType = (resp.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("text/html") && !contentType.includes("text/plain") && !contentType.includes("application/xhtml")) {
        try {
          await resp.body?.cancel();
        } catch {
        }
        return { url: current, text: "" };
      }
      const buf = await resp.arrayBuffer();
      let decoded = "";
      if (/iso-8859-1|latin1|windows-1252/i.test(contentType)) {
        decoded = new TextDecoder("windows-1252").decode(buf);
      } else {
        decoded = new TextDecoder("utf-8").decode(buf);
        if (/<meta[^>]+charset=["']?(?:iso-8859-1|windows-1252)/i.test(decoded.slice(0, 2e3))) {
          decoded = new TextDecoder("windows-1252").decode(buf);
        }
      }
      const raw = decoded.slice(0, 85e4);
      const readable = htmlToReadableText(raw);
      return { url: current, text: readable.slice(0, 45e3) };
    } catch {
      return { url: current, text: "" };
    }
  }
  return { url: current, text: "" };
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
        description: 'Lista com 2 a 5 alternativas completas (sem prefixo A), B), etc.). Para Certo/Errado use ["Certo", "Errado"].'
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
        description: 'Nome da prova/concurso onde a quest\xE3o foi aplicada (ex: "TRT 2\xAA Regi\xE3o \u2014 Analista Judici\xE1rio" ou "Prova oficial FGV (2024)"). Obrigat\xF3rio.'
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
function buildFingerprint(enunciado, alternativas = []) {
  const stem = normalizeQuestionStem(enunciado);
  const tokens = stem.split(" ").filter((w) => w.length >= 3);
  const altsKey = alternativas.slice(0, 3).map((a) => normalizeText(a).slice(0, 40)).filter(Boolean).join("|");
  return {
    stem,
    prefix: stem.slice(0, 90),
    tokens,
    tokenSet: new Set(tokens),
    altsKey
  };
}
function areFingerprintsDuplicate(a, b) {
  if (!a.stem || !b.stem) return false;
  if (a.stem === b.stem) return true;
  if (a.prefix.length >= 28 && (b.stem.includes(a.prefix) || a.stem.includes(b.prefix))) {
    return true;
  }
  const minTokens = Math.min(a.tokens.length, b.tokens.length);
  if (minTokens >= 5) {
    let hits = 0;
    for (const t of a.tokenSet) {
      if (b.tokenSet.has(t)) hits++;
    }
    const overlapMin = hits / Math.max(minTokens, 1);
    const overlapUnion = hits / Math.max(a.tokenSet.size + b.tokenSet.size - hits, 1);
    if (overlapMin >= 0.84 || overlapUnion >= 0.78) {
      return true;
    }
    if (overlapMin >= 0.65 && a.altsKey && b.altsKey && a.altsKey === b.altsKey) {
      return true;
    }
  } else if (a.altsKey && b.altsKey && a.altsKey === b.altsKey) {
    let hits = 0;
    for (const t of a.tokenSet) {
      if (b.tokenSet.has(t)) hits++;
    }
    if (hits / Math.max(minTokens, 1) >= 0.6) return true;
  }
  return false;
}
function candidateRichnessScore(c) {
  return (c.fonte ? 10 : 0) + (c.ano ? 4 : 0) + Math.min(c.alternativas.length, 5) * 3 + Math.min(c.explicacao.length, 300) / 30 + Math.min(c.enunciado.length, 400) / 80;
}
function filterAndDeduplicateCandidates(candidates, existingQuestoes, removeDuplicates) {
  const existingFingerprints = existingQuestoes.map((q) => buildFingerprint(q.enunciado, Array.isArray(q.alternativas) ? q.alternativas : [])).filter((fp) => Boolean(fp.stem));
  const uniqueInBatch = [];
  let withinBatchRemoved = 0;
  for (const cand of candidates) {
    const fp = buildFingerprint(cand.enunciado, cand.alternativas);
    const dupIdx = uniqueInBatch.findIndex((entry) => areFingerprintsDuplicate(fp, entry.fp));
    if (dupIdx >= 0) {
      withinBatchRemoved++;
      if (candidateRichnessScore(cand) > candidateRichnessScore(uniqueInBatch[dupIdx].candidate)) {
        uniqueInBatch[dupIdx] = { candidate: cand, fp };
      }
      continue;
    }
    uniqueInBatch.push({ candidate: cand, fp });
  }
  let catalogRemoved = 0;
  const finalCandidates = [];
  for (const { candidate, fp } of uniqueInBatch) {
    const matchesCatalog = existingFingerprints.some((efp) => areFingerprintsDuplicate(fp, efp));
    if (matchesCatalog) {
      if (removeDuplicates) {
        catalogRemoved++;
        continue;
      }
      finalCandidates.push({ ...candidate, possibleDuplicate: true });
    } else {
      finalCandidates.push({ ...candidate, possibleDuplicate: false });
    }
  }
  return {
    candidates: finalCandidates,
    stats: {
      totalExtracted: candidates.length,
      withinBatchRemoved,
      catalogRemoved,
      totalRemoved: withinBatchRemoved + catalogRemoved
    }
  };
}
function parseJsonArraySafe(raw) {
  const cleaned = String(raw || "").trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim();
  if (!cleaned) return [];
  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(cleaned.slice(start, end + 1));
        return Array.isArray(sliced) ? sliced : [];
      } catch {
        return [];
      }
    }
    return [];
  }
}
function linkAndNormalizeCandidates(rawItems, catalog, fallbackUrls = []) {
  const letters = ["A", "B", "C", "D", "E"];
  const out = [];
  for (let idx = 0; idx < rawItems.length; idx++) {
    const item = rawItems[idx];
    const enunciado = String(item.enunciado || "").trim().slice(0, 4e3);
    if (enunciado.length < 15 || /consulte o enunciado|no caderno oficial/i.test(enunciado)) continue;
    const rawAlts = Array.isArray(item.alternativas) ? item.alternativas.map((a) => String(a || "").replace(/^[A-Ea-e][).:\-]\s*/, "").trim()).filter((a) => Boolean(a) && !/alternativa [a-e] no caderno/i.test(a)).slice(0, 5) : [];
    if (rawAlts.length < 2) continue;
    const rawGab = String(item.gabarito || "A").trim().toUpperCase().slice(0, 1);
    const maxLetterIdx = rawAlts.length - 1;
    const gabIdx = letters.indexOf(rawGab);
    const gabarito = letters[gabIdx >= 0 && gabIdx <= maxLetterIdx ? gabIdx : 0];
    const banca = String(item.banca || "").trim().slice(0, 120) || "Banca n\xE3o informada";
    const ano = String(item.ano || "").trim().slice(0, 20);
    const provaRaw = String(item.prova || "").trim().slice(0, 240);
    const prova = provaRaw || `Prova oficial ${banca}${ano ? " (" + ano + ")" : ""}`;
    const explicacao = String(item.explicacao || "").trim().slice(0, 3e3) || `Gabarito oficial: alternativa ${gabarito} (${banca}${ano ? " - " + ano : ""}).`;
    const cargoSugerido = String(item.cargoSugerido || "").trim().slice(0, 140) || "Concursos Gerais";
    const cargoDescricaoSugerida = String(item.cargoDescricaoSugerida || "").trim().slice(0, 280) || `Quest\xF5es de concursos para o cargo de ${cargoSugerido}.`;
    const materiaSugerida = String(item.materiaSugerida || "").trim().slice(0, 140) || "Conhecimentos Gerais";
    const matchedCargo = matchExistingCargo(cargoSugerido, catalog.cargos);
    const matchedMateria = matchedCargo ? matchExistingMateria(materiaSugerida, matchedCargo.id, catalog.materias) : void 0;
    const itemUrl = sanitizeHttpUrl(item.fonte) || sanitizeHttpUrl(fallbackUrls[0]) || "";
    out.push({
      tempId: `cand_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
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
      possibleDuplicate: false
    });
  }
  return out;
}
async function normalizeToStructuredJson(ai, sourceMaterial, catalog, hints) {
  if (!sourceMaterial.trim()) return [];
  const catalogContext = buildCatalogContext(catalog);
  const limitRule = hints.isUnlimited ? "1. Extraia TODAS as quest\xF5es completas presentes no material abaixo, sem omitir nenhuma." : `1. Extraia at\xE9 ${hints.targetCount} quest\xF5es completas presentes no material abaixo.`;
  const prompt = [
    "Converta as quest\xF5es de concursos presentes no material abaixo em um array JSON estrito.",
    "REGRAS OBRIGAT\xD3RIAS:",
    limitRule,
    '2. TODA quest\xE3o deve informar "banca" e "prova". Se o material trouxer apenas a banca e ano sem citar o \xF3rg\xE3o espec\xEDfico, preencha "prova" com a refer\xEAncia dispon\xEDvel (ex.: "Prova comentada FGV (2024)" ou o t\xEDtulo do concurso citado).',
    "3. Inclua toda quest\xE3o que possua enunciado e alternativas completas (A\u2013E ou Certo/Errado). Se o gabarito estiver indicado ou comentado no material, preencha a letra correta e a explica\xE7\xE3o.",
    '4. Para quest\xF5es estilo Cebraspe Certo/Errado, use alternativas ["Certo", "Errado"] e gabarito "A" (Certo) ou "B" (Errado).',
    '5. Transcreva sempre o enunciado e as alternativas na \xEDntegra; nunca responda "consulte o PDF" ou "alternativa no caderno".',
    "6. Em cargoSugerido e materiaSugerida, reutilize exatamente o nome de um cargo/mat\xE9ria existente abaixo quando corresponder; caso contr\xE1rio, proponha um nome claro e padronizado.",
    hints.bancas?.length ? `Bancas de refer\xEAncia: ${hints.bancas.join(", ")}` : "",
    hints.cargo ? `Cargo alvo sugerido: ${hints.cargo}` : "",
    hints.materia ? `Mat\xE9ria alvo sugerida: ${hints.materia}` : "",
    hints.ano ? `Ano de refer\xEAncia: ${hints.ano}` : "",
    hints.sourceUrls?.length ? `Fontes web encontradas:
${hints.sourceUrls.slice(0, 12).join("\n")}` : "",
    "",
    catalogContext,
    "",
    "MATERIAL EXTRA\xCDDO:",
    sourceMaterial.slice(0, 75e3)
  ].filter(Boolean).join("\n");
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      systemInstruction: "Voc\xEA \xE9 um especialista em organiza\xE7\xE3o de bancos de quest\xF5es de concursos p\xFAblicos brasileiros. Responda somente com JSON v\xE1lido seguindo o schema.",
      responseMimeType: "application/json",
      responseSchema: EXTRACTION_SCHEMA,
      thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
    }
  });
  return parseJsonArraySafe(response.text ?? "[]");
}
function mapGeminiError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("GEMINI_API_KEY")) {
    throw Object.assign(new Error(msg), { status: 503 });
  }
  if (msg.includes("403") || msg.includes("PERMISSION_DENIED") || msg.includes("API_KEY_INVALID")) {
    throw Object.assign(
      new Error("Chave da API Gemini inv\xE1lida ou sem permiss\xE3o. Verifique GEMINI_API_KEY nas vari\xE1veis de ambiente."),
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
function extractGroundingSources(response) {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const seen = /* @__PURE__ */ new Set();
  const sources = [];
  for (const c of chunks) {
    const uri = sanitizeHttpUrl(c.web?.uri);
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({
      uri,
      title: String(c.web?.title || uri).slice(0, 140)
    });
  }
  return sources;
}
function splitTextIntoChunks(text, chunkSize = 24e3, overlap = 1200) {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];
  const chunks = [];
  let start = 0;
  while (start < clean.length && chunks.length < 8) {
    let end = Math.min(start + chunkSize, clean.length);
    if (end < clean.length) {
      const lastBreak = clean.lastIndexOf("\n", end);
      if (lastBreak > start + chunkSize * 0.65) {
        end = lastBreak;
      }
    }
    chunks.push(clean.slice(start, end));
    if (end >= clean.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks;
}
function parseMultipleUrls(rawUrlField) {
  const tokens = String(rawUrlField || "").split(/[\n,\s]+/).map((x) => x.trim()).filter(Boolean);
  if (!tokens.length) {
    throw Object.assign(new Error("Informe pelo menos uma URL v\xE1lida."), { status: 400 });
  }
  const unique = [];
  const seen = /* @__PURE__ */ new Set();
  for (const t of tokens.slice(0, 15)) {
    const safe = validatePublicHttpUrl(t);
    if (!seen.has(safe)) {
      seen.add(safe);
      unique.push(safe);
    }
  }
  return unique;
}
function scoreSourceUrlPriority(url) {
  const lower = url.toLowerCase();
  let score = 0;
  if (/quest[oõ]es|simulado|prova|gabarito|comentad/i.test(lower)) score += 5;
  if (/estrategiaconcursos|grancursosonline|direcaoconcursos|gabarite|todamateria|brasilescola|novaconcursos|pciconcursos|concursosnobrasil|descomplica|stoodi/i.test(lower)) score += 6;
  if (/qconcursos\.com\/questoes|tecconcursos\.com/i.test(lower)) score -= 4;
  return score;
}
async function runSearchPass(ai, queryParts) {
  const bancaText = queryParts.bancas.length ? queryParts.bancas.join(" ou ") : "FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio";
  const focusTerms = [
    queryParts.materia ? `mat\xE9ria "${queryParts.materia}"` : "",
    queryParts.tema ? `assunto "${queryParts.tema}"` : "",
    queryParts.cargo ? `cargo "${queryParts.cargo}"` : "",
    queryParts.ano ? `ano ${queryParts.ano}` : ""
  ].filter(Boolean).join(", ");
  const prompt = [
    `Fa\xE7a uma busca no Google por p\xE1ginas abertas em portugu\xEAs contendo quest\xF5es comentadas reais de concursos p\xFAblicos brasileiros com enunciado e alternativas completas.`,
    `Crit\xE9rios: banca ${bancaText}${focusTerms ? "; " + focusTerms : ""}.`,
    `Objetivo: reunir ${queryParts.wantLabel} quest\xF5es completas e reais.`,
    "",
    "DICAS DE BUSCA:",
    '- Busque termos como "quest\xF5es comentadas" "gabarito" "A)" "B)" em portais abertos (como Estrat\xE9gia Concursos blog, Gran Cursos blog, Dire\xE7\xE3o Concursos, Gabarite, Toda Mat\xE9ria, Brasil Escola, Nova Concursos, PCI Concursos, Jusbrasil e provas comentadas).',
    "- Transcreva na sua resposta o m\xE1ximo de quest\xF5es completas que encontrar nos resultados, incluindo para cada uma: banca, prova/concurso, ano, enunciado completo, TODAS as alternativas (A, B, C, D, E ou Certo/Errado), gabarito oficial e explica\xE7\xE3o."
  ].join("\n");
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.MEDIUM }
    }
  });
  return {
    text: (response.text ?? "").trim(),
    sources: extractGroundingSources(response)
  };
}
async function extractFromUrlsViaContext(ai, urls, hints) {
  if (!urls.length) return "";
  const urlList = urls.slice(0, 6).join("\n");
  const prompt = [
    `Leia o conte\xFAdo das p\xE1ginas p\xFAblicas abaixo e extraia ${hints.wantLabel} quest\xF5es de concurso p\xFAblico com enunciado e alternativas completas:`,
    urlList,
    "",
    hints.bancas?.length ? `Bancas de refer\xEAncia: ${hints.bancas.join(", ")}.` : "",
    hints.cargo ? `Cargo de refer\xEAncia (se n\xE3o constar na p\xE1gina): ${hints.cargo}.` : "",
    hints.materia ? `Mat\xE9ria de refer\xEAncia (se n\xE3o constar na p\xE1gina): ${hints.materia}.` : "",
    "Transcreva integralmente: banca, prova/concurso, ano, enunciado completo, todas as alternativas (ou Certo/Errado), gabarito, breve explica\xE7\xE3o e URL."
  ].filter(Boolean).join("\n");
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      tools: [{ urlContext: {} }],
      thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
    }
  });
  return (response.text ?? "").trim();
}
async function harvestGroundedSources(ai, rawSources, catalog, hints, alreadyFetchedUrls, hasTimeBudget) {
  const items = [];
  const resolvedList = [];
  const toResolve = rawSources.slice(0, 8);
  const resolvedResults = await Promise.allSettled(
    toResolve.map(async (src) => {
      const realUri = /vertexaisearch\.cloud\.google\.com/i.test(src.uri) ? await resolvePublicRedirectUrl(src.uri) : src.uri;
      const finalUri = sanitizeHttpUrl(realUri) || src.uri;
      return { title: src.title, uri: finalUri };
    })
  );
  for (const r of resolvedResults) {
    if (r.status === "fulfilled" && r.value.uri) {
      resolvedList.push(r.value);
    }
  }
  const candidateUrls = resolvedList.map((s) => s.uri).filter((u) => !alreadyFetchedUrls.has(u) && !/vertexaisearch\.cloud\.google\.com/i.test(u)).sort((a, b) => scoreSourceUrlPriority(b) - scoreSourceUrlPriority(a)).slice(0, 6);
  if (!candidateUrls.length || !hasTimeBudget(36e3)) {
    return { items, resolvedSources: resolvedList };
  }
  candidateUrls.forEach((u) => alreadyFetchedUrls.add(u));
  const fetchedPages = await Promise.allSettled(candidateUrls.map((u) => fetchReadablePageText(u)));
  const richPageTexts = [];
  const urlsForContextFallback = [];
  for (let i = 0; i < fetchedPages.length; i++) {
    const res = fetchedPages[i];
    const origUrl = candidateUrls[i];
    if (res.status === "fulfilled" && res.value.text.length >= 600) {
      richPageTexts.push(`=== FONTE: ${res.value.url || origUrl} ===
${res.value.text.slice(0, 18e3)}`);
    } else {
      urlsForContextFallback.push(origUrl);
    }
  }
  if (richPageTexts.length > 0 && hasTimeBudget(42e3)) {
    const combinedText = richPageTexts.join("\n\n");
    const extracted = await normalizeToStructuredJson(ai, combinedText, catalog, {
      bancas: hints.bancas,
      cargo: hints.cargo,
      materia: hints.materia,
      ano: hints.ano,
      targetCount: hints.targetCount,
      isUnlimited: hints.isUnlimited,
      sourceUrls: candidateUrls
    });
    items.push(...extracted);
  }
  const needMore = hints.isUnlimited || items.length < hints.targetCount;
  if (needMore && urlsForContextFallback.length > 0 && hasTimeBudget(4e4)) {
    try {
      const ctxText = await extractFromUrlsViaContext(ai, urlsForContextFallback.slice(0, 4), {
        cargo: hints.cargo,
        materia: hints.materia,
        bancas: hints.bancas,
        wantLabel: hints.wantLabel
      });
      if (ctxText) {
        const extractedCtx = await normalizeToStructuredJson(ai, ctxText, catalog, {
          bancas: hints.bancas,
          cargo: hints.cargo,
          materia: hints.materia,
          ano: hints.ano,
          targetCount: hints.targetCount,
          isUnlimited: hints.isUnlimited,
          sourceUrls: urlsForContextFallback
        });
        items.push(...extractedCtx);
      }
    } catch {
    }
  }
  return { items, resolvedSources: resolvedList };
}
async function collectQuestions(req) {
  const mode = req.mode;
  if (!["search", "url", "text_pdf"].includes(mode)) {
    throw Object.assign(new Error("Modo de coleta inv\xE1lido."), { status: 400 });
  }
  const catalog = {
    cargos: Array.isArray(req.catalog?.cargos) ? req.catalog.cargos.slice(0, 500) : [],
    materias: Array.isArray(req.catalog?.materias) ? req.catalog.materias.slice(0, 2e3) : [],
    questoes: Array.isArray(req.catalog?.questoes) ? req.catalog.questoes.slice(0, 5e3) : []
  };
  const rawQtd = req.quantidade;
  const parsedQtd = Number(rawQtd);
  const isUnlimited = rawQtd === void 0 || rawQtd === null || rawQtd === "" || rawQtd === "unlimited" || rawQtd === "ilimitado" || !Number.isFinite(parsedQtd) || parsedQtd <= 0;
  const targetCount = isUnlimited ? Infinity : Math.max(1, Math.round(parsedQtd));
  const removeDuplicates = req.removeDuplicates !== false;
  const ai = getAiClient();
  const startedAt = Date.now();
  const hasTimeBudget = (marginMs = 44e3) => Date.now() - startedAt < marginMs;
  try {
    if (mode === "search") {
      const bancas2 = Array.isArray(req.bancas) ? req.bancas.map((b) => String(b).trim()).filter(Boolean).slice(0, 12) : [];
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
      const wantLabel = isUnlimited ? "o m\xE1ximo poss\xEDvel de (todas as encontradas)" : `at\xE9 ${targetCount}`;
      const allSourcesMap = /* @__PURE__ */ new Map();
      const alreadyFetchedUrls = /* @__PURE__ */ new Set();
      const collectedStructured2 = [];
      const recordSources = (list) => {
        for (const s of list) {
          if (s.uri && !/vertexaisearch\.cloud\.google\.com/i.test(s.uri) && !allSourcesMap.has(s.uri)) {
            allSourcesMap.set(s.uri, s);
          }
        }
      };
      const pass1 = await runSearchPass(ai, { bancas: bancas2, cargo: cargo2, materia: materia2, ano: ano2, tema, wantLabel });
      if (pass1.text) {
        const items1 = await normalizeToStructuredJson(ai, pass1.text, catalog, {
          bancas: bancas2,
          cargo: cargo2,
          materia: materia2,
          ano: ano2,
          targetCount,
          isUnlimited,
          sourceUrls: pass1.sources.map((s) => s.uri)
        });
        collectedStructured2.push(...items1);
      }
      const needMoreAfterPass1 = isUnlimited || collectedStructured2.length < targetCount;
      if (needMoreAfterPass1 && pass1.sources.length > 0 && hasTimeBudget(38e3)) {
        const harvested = await harvestGroundedSources(
          ai,
          pass1.sources,
          catalog,
          { bancas: bancas2, cargo: cargo2, materia: materia2, ano: ano2, targetCount, isUnlimited, wantLabel },
          alreadyFetchedUrls,
          hasTimeBudget
        );
        recordSources(harvested.resolvedSources);
        collectedStructured2.push(...harvested.items);
      } else {
        recordSources(pass1.sources);
      }
      if (collectedStructured2.length === 0 && hasTimeBudget(42e3)) {
        const primaryBanca = bancas2.slice(0, 2);
        const mainTopic = materia2 || tema || cargo2 || "Conhecimentos Gerais";
        const pass2 = await runSearchPass(ai, {
          bancas: primaryBanca,
          cargo: "",
          materia: mainTopic,
          ano: "",
          tema: materia2 && tema ? tema : "",
          wantLabel
        });
        if (pass2.text) {
          const items2 = await normalizeToStructuredJson(ai, pass2.text, catalog, {
            bancas: primaryBanca,
            cargo: cargo2,
            materia: mainTopic,
            ano: ano2,
            targetCount,
            isUnlimited,
            sourceUrls: pass2.sources.map((s) => s.uri)
          });
          collectedStructured2.push(...items2);
        }
        if ((isUnlimited || collectedStructured2.length < targetCount) && pass2.sources.length > 0 && hasTimeBudget(44e3)) {
          const harvested2 = await harvestGroundedSources(
            ai,
            pass2.sources,
            catalog,
            { bancas: primaryBanca, cargo: cargo2, materia: mainTopic, ano: ano2, targetCount, isUnlimited, wantLabel },
            alreadyFetchedUrls,
            hasTimeBudget
          );
          recordSources(harvested2.resolvedSources);
          collectedStructured2.push(...harvested2.items);
        } else {
          recordSources(pass2.sources);
        }
      }
      const sources = [...allSourcesMap.values()];
      const normalized2 = linkAndNormalizeCandidates(
        collectedStructured2,
        catalog,
        sources.map((s) => s.uri)
      );
      const { candidates: candidates2, stats: stats2 } = filterAndDeduplicateCandidates(
        normalized2,
        catalog.questoes,
        removeDuplicates
      );
      const finalList2 = isUnlimited ? candidates2 : candidates2.slice(0, targetCount);
      return { candidates: finalList2, sources, stats: stats2 };
    }
    if (mode === "url") {
      const urls = parseMultipleUrls(req.url || "");
      const cargo2 = String(req.cargo || "").trim().slice(0, 120);
      const materia2 = String(req.materia || "").trim().slice(0, 120);
      const wantLabel = isUnlimited ? "TODAS as" : `at\xE9 ${targetCount}`;
      const collectedStructured2 = [];
      const directFetched = await Promise.allSettled(urls.map((u) => fetchReadablePageText(u)));
      const directTexts = [];
      const fallbackUrls = [];
      for (let i = 0; i < directFetched.length; i++) {
        const res = directFetched[i];
        if (res.status === "fulfilled" && res.value.text.length >= 400) {
          directTexts.push(`=== FONTE: ${res.value.url || urls[i]} ===
${res.value.text}`);
        } else {
          fallbackUrls.push(urls[i]);
        }
      }
      for (const pageText of directTexts) {
        if (!hasTimeBudget(44e3)) break;
        const chunks = splitTextIntoChunks(pageText, 24e3, 1e3);
        for (const chunk of chunks) {
          if (!hasTimeBudget(44e3)) break;
          const structured = await normalizeToStructuredJson(ai, chunk, catalog, {
            cargo: cargo2,
            materia: materia2,
            targetCount,
            isUnlimited,
            sourceUrls: urls
          });
          collectedStructured2.push(...structured);
          if (!isUnlimited && collectedStructured2.length >= targetCount) break;
        }
        if (!isUnlimited && collectedStructured2.length >= targetCount) break;
      }
      for (let i = 0; i < fallbackUrls.length; i += 4) {
        if (!hasTimeBudget(44e3)) break;
        if (!isUnlimited && collectedStructured2.length >= targetCount) break;
        const batchUrls = fallbackUrls.slice(i, i + 4);
        let extractedText = "";
        try {
          extractedText = await extractFromUrlsViaContext(ai, batchUrls, {
            cargo: cargo2,
            materia: materia2,
            wantLabel
          });
        } catch {
          extractedText = "";
        }
        if (extractedText) {
          const structured = await normalizeToStructuredJson(ai, extractedText, catalog, {
            cargo: cargo2,
            materia: materia2,
            targetCount,
            isUnlimited,
            sourceUrls: batchUrls
          });
          collectedStructured2.push(...structured);
        }
      }
      if (!collectedStructured2.length) {
        throw Object.assign(new Error("N\xE3o foi poss\xEDvel extrair quest\xF5es completas desta URL. Tente colar o texto da prova na aba PDF ou Texto."), { status: 422 });
      }
      const normalized2 = linkAndNormalizeCandidates(collectedStructured2, catalog, urls);
      const { candidates: candidates2, stats: stats2 } = filterAndDeduplicateCandidates(
        normalized2,
        catalog.questoes,
        removeDuplicates
      );
      const finalList2 = isUnlimited ? candidates2 : candidates2.slice(0, targetCount);
      return {
        candidates: finalList2,
        sources: urls.map((u) => ({ title: u, uri: u })),
        stats: stats2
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
    const collectedStructured = [];
    const textChunks = rawText ? splitTextIntoChunks(rawText) : [""];
    for (let cIdx = 0; cIdx < textChunks.length; cIdx++) {
      if (cIdx > 0 && !hasTimeBudget(44e3)) break;
      const chunkText = textChunks[cIdx];
      const remainingTarget = isUnlimited ? Infinity : Math.max(1, targetCount - collectedStructured.length);
      const extractionRule = isUnlimited ? "Extraia TODAS as quest\xF5es completas de concurso p\xFAblico presentes no conte\xFAdo fornecido, sem limitar a quantidade." : `Extraia at\xE9 ${remainingTarget} quest\xF5es completas de concurso p\xFAblico do conte\xFAdo fornecido.`;
      const extractionPrompt = [
        extractionRule,
        "REGRAS OBRIGAT\xD3RIAS:",
        "1. Toda quest\xE3o DEVE conter banca e prova (nome do concurso/\xF3rg\xE3o/caderno onde estava presente).",
        "2. Se o PDF ou texto contiver cabe\xE7alho da prova (banca, \xF3rg\xE3o, cargo, ano), utilize essas informa\xE7\xF5es em todas as quest\xF5es extra\xEDdas.",
        "3. Se o gabarito estiver ao final do documento/texto ou impl\xEDcito, associe-o corretamente e gere uma explica\xE7\xE3o did\xE1tica objetiva.",
        "4. Relacione cada quest\xE3o ao cargo e mat\xE9ria mais adequados (reutilizando nomes existentes abaixo quando compat\xEDvel).",
        '5. Nunca responda "consulte o PDF"; transcreva enunciado e todas as alternativas na \xEDntegra.',
        bancas.length ? `Banca informada pelo admin: ${bancas.join(", ")}.` : "",
        cargo ? `Cargo informado pelo admin: ${cargo}.` : "",
        materia ? `Mat\xE9ria informada pelo admin: ${materia}.` : "",
        ano ? `Ano informado pelo admin: ${ano}.` : "",
        "",
        catalogContext,
        chunkText ? `
TEXTO FORNECIDO PELO ADMIN (parte ${cIdx + 1}/${textChunks.length}):
${chunkText}` : ""
      ].filter(Boolean).join("\n");
      const parts = [];
      if (cIdx === 0 && pdfBase64) {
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
          responseSchema: EXTRACTION_SCHEMA,
          thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
        }
      });
      const parsed = parseJsonArraySafe(response.text ?? "[]");
      collectedStructured.push(...parsed);
      if (!isUnlimited && collectedStructured.length >= targetCount) break;
    }
    const normalized = linkAndNormalizeCandidates(collectedStructured, catalog, []);
    const { candidates, stats } = filterAndDeduplicateCandidates(
      normalized,
      catalog.questoes,
      removeDuplicates
    );
    const finalList = isUnlimited ? candidates : candidates.slice(0, targetCount);
    return { candidates: finalList, sources: [], stats };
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
  filterAndDeduplicateCandidates,
  linkAndNormalizeCandidates,
  validatePublicHttpUrl
});

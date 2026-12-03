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

// src/concursos.ts
var concursos_exports = {};
__export(concursos_exports, {
  PHASE_META: () => PHASE_META,
  _resetConcursosCacheForTests: () => _resetConcursosCacheForTests,
  detectBancaFromText: () => detectBancaFromText,
  detectConcursoChanges: () => detectConcursoChanges,
  detectConcursoPhase: () => detectConcursoPhase,
  fetchConcursosAbertos: () => fetchConcursosAbertos,
  isPciDetailUrl: () => isPciDetailUrl,
  makeConcursoId: () => makeConcursoId,
  mergeNewsIntoConcursos: () => mergeNewsIntoConcursos,
  parsePciConcursosHtml: () => parsePciConcursosHtml,
  parsePciDetailHtml: () => parsePciDetailHtml,
  startConcursosAutoDetector: () => startConcursosAutoDetector
});
module.exports = __toCommonJS(concursos_exports);

// src/news.ts
var PCI_NOTICIAS_URL = "https://www.pciconcursos.com.br/noticias/";
var BING_RSS_URL = "https://www.bing.com/news/search?q=concurso+p%C3%BAblico+edital&format=rss&mkt=pt-BR";
var CACHE_TTL_MS = 10 * 60 * 1e3;
var REFRESH_COOLDOWN_MS = 30 * 1e3;
var memoryCache = null;
var NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "\u2013",
  mdash: "\u2014",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201C",
  rdquo: "\u201D",
  ordm: "\xBA",
  ordf: "\xAA",
  aacute: "\xE1",
  agrave: "\xE0",
  acirc: "\xE2",
  atilde: "\xE3",
  eacute: "\xE9",
  ecirc: "\xEA",
  iacute: "\xED",
  oacute: "\xF3",
  ocirc: "\xF4",
  otilde: "\xF5",
  uacute: "\xFA",
  uuml: "\xFC",
  ccedil: "\xE7",
  Aacute: "\xC1",
  Agrave: "\xC0",
  Acirc: "\xC2",
  Atilde: "\xC3",
  Eacute: "\xC9",
  Ecirc: "\xCA",
  Iacute: "\xCD",
  Oacute: "\xD3",
  Ocirc: "\xD4",
  Otilde: "\xD5",
  Uacute: "\xDA",
  Ccedil: "\xC7"
};
function decodeHtmlEntities(input) {
  return String(input || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&#(\d+);/g, (_, dec) => {
    const code = Number(dec);
    return Number.isFinite(code) && code > 0 && code <= 1114111 ? String.fromCodePoint(code) : "";
  }).replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
    const code = parseInt(hex, 16);
    return Number.isFinite(code) && code > 0 && code <= 1114111 ? String.fromCodePoint(code) : "";
  }).replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name] ?? full);
}
function cleanPlainText(input) {
  const decoded = decodeHtmlEntities(input);
  return decoded.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
function sanitizeExternalUrl(rawUrl) {
  const trimmed = decodeHtmlEntities(String(rawUrl || "")).trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (parsed.hostname.endsWith("bing.com") && parsed.pathname.includes("apiclick.aspx")) {
      const inner = parsed.searchParams.get("url");
      if (inner) {
        const innerParsed = new URL(inner);
        if (innerParsed.protocol === "http:" || innerParsed.protocol === "https:") {
          return innerParsed.toString();
        }
      }
    }
    return parsed.toString();
  } catch {
    return "";
  }
}
function normalizeNewsKey(title) {
  return cleanPlainText(title).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function classifyNews(title, summary = "") {
  const text = normalizeNewsKey(`${title} ${summary}`);
  if (/\b(prorroga\w*|retifica\w*|suspens\w*|reabre|reabertura|retoma\w*|adia\w*)\b/.test(
    text
  )) {
    return {
      category: "prorrogado_retificado",
      categoryLabel: "Prorrogado / Retificado"
    };
  }
  if (/\b(previst\w*|autorizad\w*|comissao formada|banca definida|banca escolhida|solicita\w*|anuncia\w* novo)\b/.test(
    text
  )) {
    return {
      category: "autorizado_previsto",
      categoryLabel: "Previsto / Autorizado"
    };
  }
  if (/\b(edital|abert\w*|inscric\w*|vaga|vagas|processo seletivo|abre concurso|selecao|salarios? de ate)\b/.test(
    text
  )) {
    return {
      category: "edital_aberto",
      categoryLabel: "Edital aberto"
    };
  }
  return {
    category: "concursos_gerais",
    categoryLabel: "Concursos e Sele\xE7\xF5es"
  };
}
function parseBrDateToIso(brDate) {
  const m = brDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return (/* @__PURE__ */ new Date()).toISOString();
  const [, dd, mm, yyyy] = m;
  const iso = `${yyyy}-${mm}-${dd}T12:00:00.000Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
}
function formatDatePtBr(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "Recente";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo"
  }).format(d);
}
function makeItemId(url, title) {
  const slug = normalizeNewsKey(title).slice(0, 48).replace(/\s+/g, "-");
  let hash = 0;
  const src = `${url}|${title}`;
  for (let i = 0; i < src.length; i++) {
    hash = hash * 31 + src.charCodeAt(i) >>> 0;
  }
  return `news_${hash.toString(36)}_${slug || "item"}`;
}
function parsePciNoticiasHtml(html) {
  const items = [];
  const sections = String(html || "").split(/<h2[^>]*class="principal"[^>]*>/i);
  if (sections.length <= 1) return items;
  const fallbackTodayLabel = formatDatePtBr(/* @__PURE__ */ new Date());
  for (let i = 1; i < sections.length; i++) {
    const chunk = sections[i];
    const headingEnd = chunk.indexOf("</h2>");
    if (headingEnd === -1) continue;
    const heading = cleanPlainText(chunk.slice(0, headingEnd));
    const isDateHeading = /^\d{2}\/\d{2}\/\d{4}$/.test(heading);
    const isDestaques = /^destaques$/i.test(heading);
    if (!isDateHeading && !isDestaques) continue;
    const listMatch = chunk.slice(headingEnd + 5).match(/<ul[^>]*class="noticias[^"]*"[^>]*>([\s\S]*?)<\/ul>/i);
    if (!listMatch) continue;
    const liMatches = listMatch[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
    for (const li of liMatches) {
      const anchorMatch = li[1].match(
        /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
      );
      if (!anchorMatch) continue;
      const url = sanitizeExternalUrl(anchorMatch[1]);
      if (!url || !url.includes("pciconcursos.com.br/noticias/")) continue;
      const fullText = cleanPlainText(anchorMatch[2]);
      if (fullText.length < 16) continue;
      const dateLabel = isDateHeading ? heading : fallbackTodayLabel;
      const publishedAt = isDateHeading ? parseBrDateToIso(heading) : (/* @__PURE__ */ new Date()).toISOString();
      const { category, categoryLabel } = classifyNews(fullText);
      items.push({
        id: makeItemId(url, fullText),
        title: fullText,
        summary: isDestaques ? "Destaque nacional com inscri\xE7\xF5es ou edital em evid\xEAncia no portal PCI Concursos." : `Publicado em ${dateLabel} no portal PCI Concursos.`,
        url,
        source: "PCI Concursos",
        publishedAt,
        dateLabel,
        category,
        categoryLabel
      });
      if (items.length >= 30) return items;
    }
  }
  return items;
}
function parseBingRssXml(xml) {
  const items = [];
  const matches = String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const m of matches) {
    const block = m[1];
    const title = cleanPlainText(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "");
    const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "";
    const url = sanitizeExternalUrl(rawLink);
    if (!title || title.length < 16 || !url) continue;
    const desc = cleanPlainText(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || ""
    );
    const source = cleanPlainText(
      block.match(/<News:Source>([\s\S]*?)<\/News:Source>/i)?.[1] || ""
    ) || "Portal de Not\xEDcias";
    const rawPubDate = cleanPlainText(
      block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || ""
    );
    const parsedTime = rawPubDate ? Date.parse(rawPubDate) : NaN;
    const publishedAt = Number.isFinite(parsedTime) ? new Date(parsedTime).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
    const dateLabel = Number.isFinite(parsedTime) ? formatDatePtBr(new Date(parsedTime)) : formatDatePtBr(/* @__PURE__ */ new Date());
    const { category, categoryLabel } = classifyNews(title, desc);
    items.push({
      id: makeItemId(url, title),
      title,
      summary: desc || `Not\xEDcia publicada por ${source} em ${dateLabel}.`,
      url,
      source,
      publishedAt,
      dateLabel,
      category,
      categoryLabel
    });
    if (items.length >= 24) break;
  }
  return items;
}
function mergeAndDeduplicateNews(lists) {
  const seen = /* @__PURE__ */ new Map();
  for (const list of lists) {
    for (const item of list) {
      const key = normalizeNewsKey(item.title);
      if (!key) continue;
      const existing = seen.get(key);
      if (!existing) {
        seen.set(key, item);
        continue;
      }
      if (item.summary.length > existing.summary.length) {
        seen.set(key, item);
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 36);
}
async function fetchTextWithTimeout(fetchFn, url, timeoutMs = 8e3) {
  const resp = await fetchFn(url, {
    headers: {
      "User-Agent": "SimulaConcurso/1.0 (+https://simulaconcurso.vercel.app)",
      Accept: "text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8"
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao consultar ${url}`);
  }
  return resp.text();
}
async function fetchConcursoNews(options) {
  const now = Date.now();
  const forceRefresh = Boolean(options?.forceRefresh);
  if (memoryCache && (!forceRefresh || now - memoryCache.storedAt < REFRESH_COOLDOWN_MS) && now - memoryCache.storedAt < CACHE_TTL_MS) {
    return {
      ...memoryCache.data,
      cached: true
    };
  }
  const fetchFn = options?.fetchFn || fetch;
  const [bingRes, pciRes] = await Promise.allSettled([
    fetchTextWithTimeout(fetchFn, BING_RSS_URL),
    fetchTextWithTimeout(fetchFn, PCI_NOTICIAS_URL)
  ]);
  const bingItems = bingRes.status === "fulfilled" ? parseBingRssXml(bingRes.value) : [];
  const pciItems = pciRes.status === "fulfilled" ? parsePciNoticiasHtml(pciRes.value) : [];
  const merged = mergeAndDeduplicateNews([bingItems, pciItems]);
  const sources = [...new Set(merged.map((x) => x.source))];
  const response = {
    items: merged,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    sources,
    cached: false,
    ...merged.length === 0 ? {
      error: "N\xE3o foi poss\xEDvel carregar as not\xEDcias de concursos no momento. Tente atualizar novamente em instantes."
    } : {}
  };
  if (merged.length > 0) {
    memoryCache = {
      data: response,
      storedAt: now
    };
  }
  return response;
}

// src/concursos.ts
var PCI_CONCURSOS_URL = "https://www.pciconcursos.com.br/concursos/";
var AUTO_REFRESH_TTL_MS = 5 * 60 * 1e3;
var REFRESH_COOLDOWN_MS2 = 20 * 1e3;
var DETAIL_CACHE_TTL_MS = 30 * 60 * 1e3;
var MAX_ITEMS = 200;
var MAX_PARSE_ITEMS = 300;
var MAX_DETAIL_ENRICH = 12;
var PHASE_META = {
  previsto_autorizado: { label: "Previsto / Autorizado", step: 1 },
  edital_publicado: { label: "Edital Publicado", step: 2 },
  inscricoes_abertas: { label: "Inscri\xE7\xF5es Abertas", step: 3 },
  retificado_prorrogado: { label: "Retificado / Prorrogado", step: 3 },
  provas_etapas: { label: "Provas / Em Andamento", step: 4 },
  gabarito_resultado: { label: "Gabarito / Resultado", step: 5 }
};
var UF_LABELS = {
  NACIONAL: "Nacional",
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amap\xE1",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Cear\xE1",
  DF: "Distrito Federal",
  ES: "Esp\xEDrito Santo",
  GO: "Goi\xE1s",
  MA: "Maranh\xE3o",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Par\xE1",
  PB: "Para\xEDba",
  PR: "Paran\xE1",
  PE: "Pernambuco",
  PI: "Piau\xED",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rond\xF4nia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "S\xE3o Paulo",
  SE: "Sergipe",
  TO: "Tocantins"
};
var KNOWN_BANCAS = [
  { pattern: /\bcebraspe\b|\bcespe\b/i, name: "Cebraspe" },
  { pattern: /\bfgv\b|fundacao getulio vargas/i, name: "FGV" },
  { pattern: /\bfcc\b|fundacao carlos chagas/i, name: "FCC" },
  { pattern: /\bvunesp\b/i, name: "Vunesp" },
  { pattern: /\bibfc\b/i, name: "IBFC" },
  { pattern: /\bidecan\b/i, name: "IDECAN" },
  { pattern: /\bquadrix\b/i, name: "Instituto Quadrix" },
  { pattern: /\biades\b/i, name: "IADES" },
  { pattern: /\bfundatec\b/i, name: "Fundatec" },
  { pattern: /\binstituto aocp\b|\baocp\b/i, name: "Instituto AOCP" },
  { pattern: /\binstituto consulplan\b|\bconsulplan\b/i, name: "Consulplan" },
  { pattern: /\bcesgranrio\b/i, name: "Cesgranrio" },
  { pattern: /\binstituto avalia\b/i, name: "Instituto Avalia" },
  { pattern: /\bselecon\b/i, name: "Instituto Selecon" },
  { pattern: /\bfepese\b/i, name: "FEPESE" },
  { pattern: /\bfauel\b/i, name: "FAUEL" },
  { pattern: /\bibam\b/i, name: "IBAM" },
  { pattern: /\bvun\b|\binstituto mais\b/i, name: "Instituto Mais" },
  { pattern: /\binstituto access\b/i, name: "Instituto Access" },
  { pattern: /\bobjetiva concursos\b/i, name: "Objetiva Concursos" },
  { pattern: /\blegalle\b/i, name: "Legalle Concursos" },
  { pattern: /\bnosr?um\b|\binstituto ind[eê]p/i, name: "Instituto Indec" },
  { pattern: /\bfadesp\b/i, name: "FADESP" },
  { pattern: /\bfundep\b/i, name: "FUNDEP" },
  { pattern: /\bfunrio\b/i, name: "Funrio" }
];
var STOPWORDS = /* @__PURE__ */ new Set([
  "abre",
  "abertura",
  "edital",
  "concurso",
  "concursos",
  "publico",
  "publica",
  "processo",
  "seletivo",
  "simplificado",
  "com",
  "para",
  "vagas",
  "vaga",
  "salarios",
  "salario",
  "ate",
  "novo",
  "nova",
  "nacional",
  "estado",
  "prefeitura",
  "municipal",
  "camara",
  "instituto",
  "federal",
  "fundacao",
  "secretaria",
  "governo",
  "dos",
  "das",
  "nos",
  "nas",
  "por",
  "que",
  "em",
  "de",
  "do",
  "da"
]);
var snapshotState = null;
var detailCache = /* @__PURE__ */ new Map();
function parseBrDateMs(brDate) {
  const m = String(brDate || "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const ms = Date.UTC(yyyy, mm - 1, dd, 23, 59, 59);
  return Number.isFinite(ms) ? ms : null;
}
function extractAllBrDatesMs(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/\b\d{2}\/\d{2}\/\d{4}\b/g)) {
    const ms = parseBrDateMs(m[0]);
    if (ms !== null) out.push(ms);
  }
  return out;
}
function todayMidnightUtcMs(now) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0);
}
function detectBancaFromText(text) {
  const normalized = normalizeNewsKey(text);
  for (const entry of KNOWN_BANCAS) {
    if (entry.pattern.test(normalized)) return entry.name;
  }
  return "";
}
function makeConcursoId(orgao, uf, fallbackTitle = "") {
  const baseSource = cleanPlainText(orgao) || cleanPlainText(fallbackTitle);
  const slug = normalizeNewsKey(baseSource).split(" ").filter((w) => w && !["de", "do", "da", "dos", "das", "e", "em"].includes(w)).slice(0, 7).join("-");
  const ufPart = normalizeNewsKey(uf || "nacional").replace(/\s+/g, "-") || "nacional";
  const key = `${ufPart}-${slug || "certame"}`.slice(0, 72);
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = hash * 31 + key.charCodeAt(i) >>> 0;
  }
  return `conc_${hash.toString(36)}_${key.slice(0, 36)}`;
}
function detectConcursoPhase(input) {
  const now = input.now || /* @__PURE__ */ new Date();
  const titleNorm = normalizeNewsKey(input.title || "");
  const inscNorm = normalizeNewsKey(input.inscricoesAte || "");
  const fullNorm = `${titleNorm} ${normalizeNewsKey(input.summary || "")} ${inscNorm}`;
  if (/\b(gabarito|recursos?\b|resultado\s+(preliminar|final)|homologac\w*|classificac\w*\s+final|aprovados)\b/.test(
    fullNorm
  )) {
    return {
      phase: "gabarito_resultado",
      phaseLabel: PHASE_META.gabarito_resultado.label,
      phaseStep: PHASE_META.gabarito_resultado.step,
      phaseDetail: "Etapa de gabarito, recursos ou divulga\xE7\xE3o de resultados/homologa\xE7\xE3o. Confira os documentos oficiais."
    };
  }
  if (/\b(prorrogad\w*|prorroga\w*|retificad\w*|retifica\w*|reabre|reabert\w*|suspens\w*|suspende\w*|adiad\w*|retoma\w*)\b/.test(
    `${titleNorm} ${inscNorm}`
  )) {
    const prazo = cleanPlainText(input.inscricoesAte || "");
    return {
      phase: "retificado_prorrogado",
      phaseLabel: PHASE_META.retificado_prorrogado.label,
      phaseStep: PHASE_META.retificado_prorrogado.step,
      phaseDetail: prazo ? `Edital com altera\xE7\xE3o/prorroga\xE7\xE3o detectada (${prazo}). Verifique o documento retificador.` : "Edital sofreu retifica\xE7\xE3o, reabertura ou altera\xE7\xE3o de cronograma."
    };
  }
  if (/\b(previst\w*|preve\b|autoriz\w*|comissao\s+(formada|organizadora)|banca\s+(definida|escolhida|contratada)|solicita\w*\s+concurso|anuncia\w*\s+novo|edital\s+iminente)\b/.test(
    fullNorm
  ) && !/\bedital\s+publicado\b|\babre\s+(concurso|processo|inscric)/.test(titleNorm)) {
    return {
      phase: "previsto_autorizado",
      phaseLabel: PHASE_META.previsto_autorizado.label,
      phaseStep: PHASE_META.previsto_autorizado.step,
      phaseDetail: "Sele\xE7\xE3o autorizada ou em prepara\xE7\xE3o (banca/comiss\xE3o), aguardando a publica\xE7\xE3o oficial do edital."
    };
  }
  if (/\b(locais?\s+de\s+prova|convocac\w*\s+para\s+prova|cartao\s+de\s+confirmacao|aplicacao\s+das\s+provas|etapa\s+de\s+taf)\b/.test(
    fullNorm
  )) {
    return {
      phase: "provas_etapas",
      phaseLabel: PHASE_META.provas_etapas.label,
      phaseStep: PHASE_META.provas_etapas.step,
      phaseDetail: "Concurso em etapa de provas, convoca\xE7\xF5es ou avalia\xE7\xF5es pr\xE1ticas."
    };
  }
  const dates = extractAllBrDatesMs(input.inscricoesAte || "");
  const todayStart = todayMidnightUtcMs(now);
  if (dates.length >= 2) {
    const [startMs, endMs] = dates;
    if (todayStart < startMs - 864e5) {
      return {
        phase: "edital_publicado",
        phaseLabel: PHASE_META.edital_publicado.label,
        phaseStep: PHASE_META.edital_publicado.step,
        phaseDetail: `Edital publicado. Per\xEDodo de inscri\xE7\xF5es previsto para ${cleanPlainText(
          input.inscricoesAte || ""
        )}.`
      };
    }
    if (todayStart <= endMs) {
      return {
        phase: "inscricoes_abertas",
        phaseLabel: PHASE_META.inscricoes_abertas.label,
        phaseStep: PHASE_META.inscricoes_abertas.step,
        phaseDetail: `Inscri\xE7\xF5es abertas no per\xEDodo de ${cleanPlainText(
          input.inscricoesAte || ""
        )}.`
      };
    }
    return {
      phase: "provas_etapas",
      phaseLabel: PHASE_META.provas_etapas.label,
      phaseStep: PHASE_META.provas_etapas.step,
      phaseDetail: `Prazo de inscri\xE7\xF5es encerrado em ${cleanPlainText(
        input.inscricoesAte || ""
      )}. Acompanhe pr\xF3ximas convoca\xE7\xF5es e provas.`
    };
  }
  if (dates.length === 1) {
    const deadlineMs = dates[0];
    if (todayStart <= deadlineMs) {
      return {
        phase: "inscricoes_abertas",
        phaseLabel: PHASE_META.inscricoes_abertas.label,
        phaseStep: PHASE_META.inscricoes_abertas.step,
        phaseDetail: `Inscri\xE7\xF5es abertas at\xE9 ${cleanPlainText(
          input.inscricoesAte || ""
        )}. Confira os requisitos no edital.`
      };
    }
    return {
      phase: "provas_etapas",
      phaseLabel: PHASE_META.provas_etapas.label,
      phaseStep: PHASE_META.provas_etapas.step,
      phaseDetail: `Inscri\xE7\xF5es encerradas (${cleanPlainText(
        input.inscricoesAte || ""
      )}). Concurso em andamento para provas e etapas.`
    };
  }
  if (/\b(edital\s+publicado|divulga\s+edital|lanca\s+edital)\b/.test(fullNorm)) {
    return {
      phase: "edital_publicado",
      phaseLabel: PHASE_META.edital_publicado.label,
      phaseStep: PHASE_META.edital_publicado.step,
      phaseDetail: "Edital divulgado oficialmente. Verifique a data de abertura das inscri\xE7\xF5es."
    };
  }
  return {
    phase: "inscricoes_abertas",
    phaseLabel: PHASE_META.inscricoes_abertas.label,
    phaseStep: PHASE_META.inscricoes_abertas.step,
    phaseDetail: "Sele\xE7\xE3o divulgada com edital ativo. Consulte o prazo completo no edital."
  };
}
function parseCdDetails(cdHtml) {
  const parts = String(cdHtml || "").split(/<br\s*\/?>/i).map((chunk) => cleanPlainText(chunk)).filter(Boolean);
  const line0 = parts[0] || "";
  const line1 = parts[1] || "V\xE1rios cargos";
  const line2 = parts[2] || "Consultar edital";
  let vagas = "Ver edital";
  let salario = "Conforme edital";
  const vagasMatch = line0.match(/(\d[\d.]*\s+vagas?(?:\s*\+\s*CR)?|\d+\s+vaga|cadastro\s+de?\s*reserva)/i);
  if (vagasMatch) {
    vagas = vagasMatch[1].replace(/\s+/g, " ").trim();
  }
  const salMatch = line0.match(/(?:até\s*)?(R\$\s*[\d.,]+)/i);
  if (salMatch) {
    salario = /até/i.test(line0) ? `At\xE9 ${salMatch[1]}` : salMatch[1];
  } else if (!vagasMatch && line0) {
    vagas = line0;
  }
  return {
    vagas,
    salario,
    cargosResumo: line1,
    escolaridade: line2
  };
}
function buildSignature(item) {
  const raw = [
    item.phase,
    item.inscricoesAte,
    item.vagas,
    item.salario,
    item.editalUrl,
    item.newsLinks.map((n) => n.url).slice(0, 5).join(",")
  ].join("|");
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = hash * 33 + raw.charCodeAt(i) >>> 0;
  }
  return hash.toString(36);
}
function parsePciConcursosHtml(html, now = /* @__PURE__ */ new Date()) {
  const raw = String(html || "");
  if (!raw) return [];
  const ufMarkers = [];
  for (const m of raw.matchAll(/<div\s+id="([A-Z]{2}|NACIONAL)"\s+class="ua"/gi)) {
    ufMarkers.push({ index: m.index ?? 0, uf: m[1].toUpperCase() });
  }
  const getUfAt = (pos) => {
    let uf = "NACIONAL";
    for (const marker of ufMarkers) {
      if (marker.index <= pos) uf = marker.uf;
      else break;
    }
    return uf;
  };
  const items = [];
  const seenIds = /* @__PURE__ */ new Set();
  const caRegex = /<div\s+class="ca">\s*<a[^>]+href="([^"]+)"(?:\s+title="([^"]*)")?[^>]*>([\s\S]*?)<\/a>[\s\S]*?<div\s+class="cc">([\s\S]*?)<\/div>\s*<div\s+class="cd">([\s\S]*?)<\/div>\s*<div\s+class="ce">([\s\S]*?)<\/div>/gi;
  for (const m of raw.matchAll(caRegex)) {
    const pos = m.index ?? 0;
    const rawUrl = m[1];
    const titleAttr = cleanPlainText(m[2] || "");
    const orgao = cleanPlainText(m[3] || "");
    const ccUf = cleanPlainText(m[4] || "").toUpperCase();
    const cdDetails = parseCdDetails(m[5] || "");
    const inscricoesAte = cleanPlainText(m[6] || "") || "Consultar edital";
    const pageUrl = sanitizeExternalUrl(rawUrl);
    if (!pageUrl || !orgao) continue;
    const uf = /^[A-Z]{2}$/.test(ccUf) ? ccUf : getUfAt(pos);
    const title = titleAttr && titleAttr.length >= 10 ? titleAttr : `${orgao} \u2014 ${cdDetails.cargosResumo}`;
    const id = makeConcursoId(orgao, uf, title);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const phaseInfo = detectConcursoPhase({
      title,
      inscricoesAte,
      summary: `${cdDetails.vagas} ${cdDetails.cargosResumo}`,
      now
    });
    const banca = detectBancaFromText(`${title} ${orgao}`) || "Ver no edital";
    const editalUrl = pageUrl.includes("pciconcursos.com.br/noticias/") ? `${pageUrl.split("#")[0]}#links` : pageUrl;
    const newsLinks = [
      {
        title,
        url: pageUrl,
        source: "PCI Concursos",
        dateLabel: inscricoesAte,
        categoryLabel: phaseInfo.phaseLabel
      }
    ];
    const updatedAt = now.toISOString();
    const signature = buildSignature({
      phase: phaseInfo.phase,
      inscricoesAte,
      vagas: cdDetails.vagas,
      salario: cdDetails.salario,
      editalUrl,
      newsLinks
    });
    items.push({
      id,
      orgao,
      title,
      uf,
      regionLabel: UF_LABELS[uf] || uf,
      vagas: cdDetails.vagas,
      salario: cdDetails.salario,
      cargosResumo: cdDetails.cargosResumo,
      escolaridade: cdDetails.escolaridade,
      banca,
      inscricoesAte,
      phase: phaseInfo.phase,
      phaseLabel: phaseInfo.phaseLabel,
      phaseStep: phaseInfo.phaseStep,
      phaseDetail: phaseInfo.phaseDetail,
      editalUrl,
      editalLabel: "Acessar Edital e Anexos",
      newsLinks,
      source: "PCI Concursos",
      updatedAt,
      statusChange: "estavel",
      changeSummary: "",
      signature
    });
    if (items.length >= MAX_PARSE_ITEMS) break;
  }
  return items;
}
function isPciDetailUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "www.pciconcursos.com.br" && parsed.pathname.startsWith("/noticias/");
  } catch {
    return false;
  }
}
function parsePciDetailHtml(html, baseUrl) {
  const raw = String(html || "");
  const nowMs = Date.now();
  const result = { fetchedAt: nowMs };
  const provaLinkMatch = raw.match(
    /href="https:\/\/www\.pciconcursos\.com\.br\/provas\/([^"/#?]+)"/i
  );
  if (provaLinkMatch) {
    const slug = cleanPlainText(provaLinkMatch[1]).replace(/-/g, " ");
    const detected = detectBancaFromText(slug) || slug.replace(/\b\w/g, (c) => c.toUpperCase());
    if (detected) result.banca = detected;
  }
  const directLinks = [...raw.matchAll(/<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  for (const m of directLinks) {
    const candidate = sanitizeExternalUrl(m[1]);
    const label = cleanPlainText(m[2] || "").toLowerCase();
    if (!candidate) continue;
    if (/\.pdf(?:$|\?)/i.test(candidate) || /\bedital\b/.test(label) && !candidate.includes("pciconcursos.com.br/noticias/")) {
      result.editalUrl = candidate;
      result.editalLabel = /\.pdf/i.test(candidate) ? "Abrir Edital (PDF)" : "Acessar Edital Oficial";
      break;
    }
  }
  if (!result.editalUrl && isPciDetailUrl(baseUrl)) {
    const hasLinksBox = /id="links"/i.test(raw);
    result.editalUrl = hasLinksBox ? `${baseUrl.split("#")[0]}#links` : baseUrl;
    result.editalLabel = "Acessar Edital e Anexos";
  }
  const articleText = cleanPlainText(
    raw.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  );
  if (!result.banca) {
    const banca = detectBancaFromText(articleText.slice(0, 5e3));
    if (banca) result.banca = banca;
  }
  const provaMatch = articleText.match(
    /provas?\s+(?:objetivas?\s+)?(?:est[aã]o\s+)?previstas?\s+para\s+(?:o\s+dia\s+)?(\d{2}\/\d{2}\/\d{4}|\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4})/i
  );
  if (provaMatch) {
    result.provaData = provaMatch[1];
  }
  return result;
}
function extractSignificantTokens(text) {
  return normalizeNewsKey(text).split(" ").filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}
function matchNewsToConcurso(news, concurso) {
  const newsTokens = new Set(extractSignificantTokens(`${news.title} ${news.summary}`));
  const orgaoTokens = extractSignificantTokens(concurso.orgao);
  if (orgaoTokens.length === 0) return false;
  let hits = 0;
  for (const tok of orgaoTokens) {
    if (newsTokens.has(tok)) hits++;
  }
  if (orgaoTokens.length === 1) return hits === 1 && orgaoTokens[0].length >= 4;
  return hits >= Math.min(2, orgaoTokens.length);
}
function inferOrgaoFromNewsTitle(title) {
  const clean = cleanPlainText(title);
  const split = clean.split(
    /\s+(?:abre|divulga|lanca|lança|publica|autoriza|prorroga|retifica|suspende|reabre|confirma|define|anuncia|homologa)\b/i
  );
  const candidate = (split[0] || "").trim();
  if (candidate.length >= 3 && candidate.length <= 70) return candidate;
  return clean.split(/[:\-–—]/)[0].trim().slice(0, 70) || "Concurso P\xFAblico";
}
function inferUfFromText(text) {
  const m = String(text || "").match(/\b(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/);
  if (m && UF_LABELS[m[1]]) return m[1];
  return "NACIONAL";
}
function extractVagasSalarioFromText(text) {
  const clean = cleanPlainText(text);
  const vagasMatch = clean.match(/(\d[\d.]*\s+vagas?)/i);
  const salMatch = clean.match(/(?:até\s*)?(R\$\s*[\d.,]+)/i);
  return {
    vagas: vagasMatch ? vagasMatch[1] : "Consultar not\xEDcia/edital",
    salario: salMatch ? /\baté\b/i.test(clean) ? `At\xE9 ${salMatch[1]}` : salMatch[1] : "Conforme edital"
  };
}
function mergeNewsIntoConcursos(baseItems, newsItems, now = /* @__PURE__ */ new Date()) {
  const items = baseItems.map((item) => ({
    ...item,
    newsLinks: [...item.newsLinks]
  }));
  const unmatchedNews = [];
  for (const news of newsItems) {
    const url = sanitizeExternalUrl(news.url);
    if (!url) continue;
    let matched = false;
    for (const conc of items) {
      if (!matchNewsToConcurso(news, conc)) continue;
      matched = true;
      if (!conc.newsLinks.some((l) => l.url === url)) {
        conc.newsLinks.push({
          title: news.title,
          url,
          source: news.source,
          dateLabel: news.dateLabel,
          categoryLabel: news.categoryLabel
        });
      }
      const newsPhase = detectConcursoPhase({
        title: news.title,
        summary: news.summary,
        inscricoesAte: conc.inscricoesAte,
        now
      });
      if (newsPhase.phase === "retificado_prorrogado" || newsPhase.phase === "gabarito_resultado") {
        conc.phase = newsPhase.phase;
        conc.phaseLabel = newsPhase.phaseLabel;
        conc.phaseStep = newsPhase.phaseStep;
        conc.phaseDetail = `${newsPhase.phaseDetail} (${news.title})`;
      }
      if (conc.banca === "Ver no edital") {
        const b = detectBancaFromText(`${news.title} ${news.summary}`);
        if (b) conc.banca = b;
      }
    }
    if (!matched) unmatchedNews.push(news);
  }
  const existingIds = new Set(items.map((x) => x.id));
  for (const news of unmatchedNews.slice(0, 28)) {
    const url = sanitizeExternalUrl(news.url);
    if (!url) continue;
    const normTitle = normalizeNewsKey(news.title);
    if (/^(concursos?\s+publicos?\s+\d|confira\b|veja\b|\d+\s+(editais|concursos)\b|selecoes\s+abertas)/.test(
      normTitle
    )) {
      continue;
    }
    const phaseInfo = detectConcursoPhase({
      title: news.title,
      summary: news.summary,
      now
    });
    if (![
      "previsto_autorizado",
      "edital_publicado",
      "retificado_prorrogado",
      "gabarito_resultado",
      "inscricoes_abertas"
    ].includes(phaseInfo.phase)) {
      continue;
    }
    const orgao = inferOrgaoFromNewsTitle(news.title);
    const uf = inferUfFromText(`${news.title} ${news.summary}`);
    const id = makeConcursoId(orgao, uf, news.title);
    if (existingIds.has(id)) continue;
    existingIds.add(id);
    const vs = extractVagasSalarioFromText(`${news.title} ${news.summary}`);
    const banca = detectBancaFromText(`${news.title} ${news.summary}`) || "A definir / Ver not\xEDcia";
    const editalUrl = url.includes("pciconcursos.com.br/noticias/") ? `${url.split("#")[0]}#links` : url;
    const conc = {
      id,
      orgao,
      title: news.title,
      uf,
      regionLabel: UF_LABELS[uf] || uf,
      vagas: vs.vagas,
      salario: vs.salario,
      cargosResumo: news.summary.slice(0, 120) || "Consulte os cargos previstos na not\xEDcia",
      escolaridade: "Consultar edital",
      banca,
      inscricoesAte: phaseInfo.phase === "previsto_autorizado" ? "Aguardando edital" : news.dateLabel || "Consultar not\xEDcia",
      phase: phaseInfo.phase,
      phaseLabel: phaseInfo.phaseLabel,
      phaseStep: phaseInfo.phaseStep,
      phaseDetail: phaseInfo.phaseDetail,
      editalUrl,
      editalLabel: phaseInfo.phase === "previsto_autorizado" ? "Acompanhar an\xFAncio / p\xE1gina oficial" : "Acessar Edital / Publica\xE7\xE3o",
      newsLinks: [
        {
          title: news.title,
          url,
          source: news.source,
          dateLabel: news.dateLabel,
          categoryLabel: news.categoryLabel
        }
      ],
      source: news.source,
      updatedAt: news.publishedAt || now.toISOString(),
      statusChange: "estavel",
      changeSummary: "",
      signature: ""
    };
    conc.signature = buildSignature(conc);
    items.push(conc);
  }
  return items.map((item) => ({
    ...item,
    newsLinks: item.newsLinks.slice(0, 6),
    signature: buildSignature(item)
  }));
}
function detectConcursoChanges(previousSignatures, nextItems, detectedAt) {
  if (!previousSignatures || previousSignatures.size === 0) {
    return {
      itemsWithStatus: nextItems.map((it) => ({
        ...it,
        statusChange: "estavel",
        changeSummary: ""
      })),
      changes: []
    };
  }
  const changes = [];
  const itemsWithStatus = nextItems.map((it) => {
    const prev = previousSignatures.get(it.id);
    if (!prev) {
      const msg = `Novo concurso detectado em fase "${it.phaseLabel}".`;
      changes.push({
        id: `chg_${it.id}_${Date.parse(detectedAt) || Date.now()}`,
        concursoId: it.id,
        orgao: it.orgao,
        title: it.title,
        type: "novo",
        newPhase: it.phase,
        newPhaseLabel: it.phaseLabel,
        message: msg,
        detectedAt,
        editalUrl: it.editalUrl
      });
      return { ...it, statusChange: "novo", changeSummary: msg };
    }
    if (prev.phase !== it.phase) {
      const msg = `Mudan\xE7a de fase: ${prev.phaseLabel} \u2192 ${it.phaseLabel}.`;
      changes.push({
        id: `chg_${it.id}_${Date.parse(detectedAt) || Date.now()}`,
        concursoId: it.id,
        orgao: it.orgao,
        title: it.title,
        type: "fase_alterada",
        previousPhase: prev.phase,
        previousPhaseLabel: prev.phaseLabel,
        newPhase: it.phase,
        newPhaseLabel: it.phaseLabel,
        message: msg,
        detectedAt,
        editalUrl: it.editalUrl
      });
      return { ...it, statusChange: "fase_alterada", changeSummary: msg };
    }
    if (prev.signature !== it.signature) {
      const msg = "Edital, prazo ou not\xEDcias relacionadas atualizadas.";
      changes.push({
        id: `chg_${it.id}_${Date.parse(detectedAt) || Date.now()}`,
        concursoId: it.id,
        orgao: it.orgao,
        title: it.title,
        type: "edital_atualizado",
        newPhase: it.phase,
        newPhaseLabel: it.phaseLabel,
        message: msg,
        detectedAt,
        editalUrl: it.editalUrl
      });
      return { ...it, statusChange: "edital_atualizado", changeSummary: msg };
    }
    return { ...it, statusChange: "estavel", changeSummary: "" };
  });
  return { itemsWithStatus, changes };
}
function countByPhase(items) {
  const counts = {
    previsto_autorizado: 0,
    edital_publicado: 0,
    inscricoes_abertas: 0,
    retificado_prorrogado: 0,
    provas_etapas: 0,
    gabarito_resultado: 0
  };
  for (const item of items) {
    counts[item.phase] = (counts[item.phase] || 0) + 1;
  }
  return counts;
}
async function fetchHtmlWithTimeout(fetchFn, url, timeoutMs = 8e3) {
  const resp = await fetchFn(url, {
    headers: {
      "User-Agent": "SimulaConcurso/1.0 (+https://simulaconcurso.vercel.app)",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao consultar ${url}`);
  }
  return resp.text();
}
async function enrichConcursosFromDetails(items, fetchFn) {
  const nowMs = Date.now();
  const candidates = items.filter((it) => it.newsLinks[0] && isPciDetailUrl(it.newsLinks[0].url)).slice(0, MAX_DETAIL_ENRICH);
  const toFetch = [];
  for (const item of candidates) {
    const url = item.newsLinks[0].url;
    const cached = detailCache.get(url);
    if (cached && nowMs - cached.fetchedAt < DETAIL_CACHE_TTL_MS) {
      applyEnrichment(item, cached);
    } else {
      toFetch.push({ item, url });
    }
  }
  const concurrency = 4;
  for (let i = 0; i < toFetch.length; i += concurrency) {
    const batch = toFetch.slice(i, i + concurrency);
    await Promise.allSettled(
      batch.map(async ({ item, url }) => {
        const html = await fetchHtmlWithTimeout(fetchFn, url, 3500);
        const info = parsePciDetailHtml(html, url);
        detailCache.set(url, info);
        applyEnrichment(item, info);
      })
    );
  }
  return items;
}
function applyEnrichment(item, info) {
  if (info.banca && (item.banca === "Ver no edital" || item.banca === "A definir / Ver not\xEDcia")) {
    item.banca = info.banca;
  }
  if (info.editalUrl) {
    item.editalUrl = info.editalUrl;
    if (info.editalLabel) item.editalLabel = info.editalLabel;
  }
  if (info.provaData && !item.phaseDetail.includes(info.provaData)) {
    item.phaseDetail = `${item.phaseDetail} Prova prevista: ${info.provaData}.`;
  }
}
async function fetchConcursosAbertos(options) {
  const now = options?.now || /* @__PURE__ */ new Date();
  const nowMs = now.getTime();
  const forceRefresh = Boolean(options?.forceRefresh);
  if (snapshotState && (!forceRefresh || nowMs - snapshotState.storedAt < REFRESH_COOLDOWN_MS2) && nowMs - snapshotState.storedAt < AUTO_REFRESH_TTL_MS) {
    return {
      ...snapshotState.data,
      cached: true
    };
  }
  const fetchFn = options?.fetchFn || fetch;
  const [pciConcursosRes, newsRes] = await Promise.allSettled([
    fetchHtmlWithTimeout(fetchFn, PCI_CONCURSOS_URL, 9e3),
    fetchConcursoNews({ forceRefresh, fetchFn })
  ]);
  let baseItems = [];
  if (pciConcursosRes.status === "fulfilled") {
    baseItems = parsePciConcursosHtml(pciConcursosRes.value, now);
  }
  if (baseItems.length > 0 && !options?.skipDetailEnrich) {
    await enrichConcursosFromDetails(baseItems, fetchFn);
  }
  const newsItems = newsRes.status === "fulfilled" && Array.isArray(newsRes.value.items) ? newsRes.value.items : [];
  const sortedAll = mergeNewsIntoConcursos(baseItems, newsItems, now).sort((a, b) => {
    const rank = (p) => {
      if (p === "retificado_prorrogado") return 1;
      if (p === "inscricoes_abertas") return 2;
      if (p === "edital_publicado") return 3;
      if (p === "previsto_autorizado") return 4;
      if (p === "provas_etapas") return 5;
      return 6;
    };
    const diff = rank(a.phase) - rank(b.phase);
    if (diff !== 0) return diff;
    return (a.uf === "NACIONAL" ? 0 : 1) - (b.uf === "NACIONAL" ? 0 : 1);
  });
  const nonOpen = sortedAll.filter((x) => x.phase !== "inscricoes_abertas");
  const openOnly = sortedAll.filter((x) => x.phase === "inscricoes_abertas");
  const openCap = Math.max(80, MAX_ITEMS - nonOpen.length);
  const mergedItems = [...openOnly.slice(0, openCap), ...nonOpen].sort((a, b) => {
    const rank = (p) => {
      if (p === "inscricoes_abertas") return 1;
      if (p === "retificado_prorrogado") return 2;
      if (p === "edital_publicado") return 3;
      if (p === "previsto_autorizado") return 4;
      if (p === "provas_etapas") return 5;
      return 6;
    };
    const diff = rank(a.phase) - rank(b.phase);
    if (diff !== 0) return diff;
    return (a.uf === "NACIONAL" ? 0 : 1) - (b.uf === "NACIONAL" ? 0 : 1);
  }).slice(0, MAX_ITEMS);
  const updatedAt = now.toISOString();
  const { itemsWithStatus, changes } = detectConcursoChanges(
    snapshotState ? snapshotState.signatures : null,
    mergedItems,
    updatedAt
  );
  const prevChanges = snapshotState ? snapshotState.recentChanges : [];
  const recentChanges = [...changes, ...prevChanges].slice(0, 30);
  const sourcesSet = /* @__PURE__ */ new Set();
  for (const item of itemsWithStatus) {
    if (item.source) sourcesSet.add(item.source);
    for (const nl of item.newsLinks) {
      if (nl.source) sourcesSet.add(nl.source);
    }
  }
  const response = {
    items: itemsWithStatus,
    updatedAt,
    nextAutoCheckAt: new Date(nowMs + AUTO_REFRESH_TTL_MS).toISOString(),
    autoRefreshIntervalMs: AUTO_REFRESH_TTL_MS,
    sources: [...sourcesSet],
    cached: false,
    phaseCounts: countByPhase(itemsWithStatus),
    recentChanges,
    changesDetectedNow: changes.length,
    ...itemsWithStatus.length === 0 ? {
      error: "N\xE3o foi poss\xEDvel consultar a lista de concursos abertos agora. Tente atualizar novamente em instantes."
    } : {}
  };
  if (itemsWithStatus.length > 0) {
    const nextSignatures = /* @__PURE__ */ new Map();
    for (const item of itemsWithStatus) {
      nextSignatures.set(item.id, {
        phase: item.phase,
        phaseLabel: item.phaseLabel,
        signature: item.signature,
        orgao: item.orgao,
        title: item.title
      });
    }
    snapshotState = {
      data: response,
      storedAt: nowMs,
      signatures: nextSignatures,
      recentChanges
    };
  }
  return response;
}
var watcherTimer = null;
function startConcursosAutoDetector() {
  if (watcherTimer) return;
  void fetchConcursosAbertos({ forceRefresh: false }).catch(() => {
  });
  watcherTimer = setInterval(() => {
    void fetchConcursosAbertos({ forceRefresh: true }).catch(() => {
    });
  }, AUTO_REFRESH_TTL_MS);
  if (typeof watcherTimer.unref === "function") {
    watcherTimer.unref();
  }
}
function _resetConcursosCacheForTests() {
  snapshotState = null;
  detailCache.clear();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PHASE_META,
  _resetConcursosCacheForTests,
  detectBancaFromText,
  detectConcursoChanges,
  detectConcursoPhase,
  fetchConcursosAbertos,
  isPciDetailUrl,
  makeConcursoId,
  mergeNewsIntoConcursos,
  parsePciConcursosHtml,
  parsePciDetailHtml,
  startConcursosAutoDetector
});

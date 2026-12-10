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
  DEFAULT_AUTO_MATERIA_SLUGS: () => DEFAULT_HUB_SLUGS,
  _resetGabaritoCacheForTests: () => _resetGabaritoCacheForTests,
  collectQuestions: () => collectQuestions,
  computeQuestionGabaritoCacheKey: () => computeQuestionGabaritoCacheKey,
  extractFromEstudeGratisUrls: () => extractFromEstudeGratisUrls,
  fetchEstudeGratisQuestion: () => fetchEstudeGratisQuestion,
  filterAndDeduplicateCandidates: () => filterAndDeduplicateCandidates,
  generateCommentedGabarito: () => generateCommentedGabarito,
  isEstudeGratisUrl: () => isEstudeGratisUrl,
  linkAndNormalizeCandidates: () => linkAndNormalizeCandidates,
  parseEstudeGratisListingHtml: () => parseEstudeGratisListingHtml,
  parseEstudeGratisQuestionHtml: () => parseEstudeGratisQuestionHtml,
  runAutoInsertQuestions: () => runAutoInsertQuestions,
  validatePublicHttpUrl: () => validatePublicHttpUrl
});
module.exports = __toCommonJS(collector_exports);
var import_node_crypto = require("node:crypto");
var import_genai = require("@google/genai");

// src/estudegratis.ts
var ALLOWED_HOSTS = /* @__PURE__ */ new Set(["estudegratis.com.br", "www.estudegratis.com.br"]);
function isEstudeGratisUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return ["http:", "https:"].includes(parsed.protocol) && ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
function validateEstudeGratisUrl(rawUrl) {
  const safe = validatePublicHttpUrl(rawUrl);
  const parsed = new URL(safe);
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw Object.assign(new Error("URL fora do dom\xEDnio permitido (estudegratis.com.br)."), { status: 400 });
  }
  parsed.protocol = "https:";
  return parsed.toString();
}
function decodeHtmlEntities(text) {
  return String(text || "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&ndash;/gi, "\u2013").replace(/&mdash;/gi, "\u2014").replace(/&ordm;/gi, "\xBA").replace(/&ordf;/gi, "\xAA").replace(/&ldquo;|&rdquo;/gi, '"').replace(/&lsquo;|&rsquo;/gi, "'").replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
    const code = parseInt(hex, 16);
    return Number.isFinite(code) && code > 0 && code < 65535 ? String.fromCharCode(code) : " ";
  }).replace(/&#(\d+);/g, (_, num) => {
    const code = Number(num);
    return Number.isFinite(code) && code > 0 && code < 65535 ? String.fromCharCode(code) : " ";
  });
}
function cleanHtmlFragment(fragment, preserveBreaks = false) {
  let s = String(fragment || "");
  if (preserveBreaks) {
    s = s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, "\n").replace(/<(?:p|div|li|tr)\b[^>]*>/gi, "");
  }
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeHtmlEntities(s);
  if (preserveBreaks) {
    return s.replace(/[ \t\r]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return s.replace(/\s+/g, " ").trim();
}
function normalizeCmp(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function normalizeBancaName(rawBanca) {
  const b = cleanHtmlFragment(rawBanca).slice(0, 120);
  if (!b) return "Banca n\xE3o informada";
  const low = normalizeCmp(b);
  if (low.includes("cebraspe") || low.includes("cespe")) return "Cebraspe";
  if (low.includes("getulio vargas") || low === "fgv") return "FGV";
  if (low.includes("carlos chagas") || low === "fcc") return "FCC";
  if (low.includes("vunesp")) return "Vunesp";
  if (low.includes("cesgranrio")) return "Cesgranrio";
  if (low.includes("instituto aocp") || low === "aocp") return "Instituto AOCP";
  if (low.includes("ibfc")) return "IBFC";
  if (low.includes("iades")) return "IADES";
  if (low.includes("quadrix")) return "Quadrix";
  if (low.includes("idecan")) return "IDECAN";
  if (low.includes("consulpam")) return "CONSULPAM";
  return b;
}
var CARGO_DESCRIPTIONS = {
  "Analista Administrativo": "Cargo de n\xEDvel superior para \xE1rea administrativa, gest\xE3o e apoio.",
  "T\xE9cnico de Enfermagem": "Cargo de n\xEDvel m\xE9dio na \xE1rea da sa\xFAde e enfermagem.",
  "Professor de Ensino Fundamental": "Cargo de magist\xE9rio para educa\xE7\xE3o b\xE1sica.",
  "PMERJ \u2014 Soldado": "Simulado completo para Soldado Policial Militar Classe C (estilo FGV) com enunciados, alternativas e coment\xE1rios integrados.",
  "Agente de Pol\xEDcia / Investigador": "Carreiras policiais civis, federais e seguran\xE7a p\xFAblica.",
  "T\xE9cnico e Analista Judici\xE1rio": "Tribunais estaduais, federais, do trabalho, eleitorais e Minist\xE9rio P\xFAblico.",
  "Auditor Fiscal / Contador P\xFAblico": "Carreiras fiscais, tribut\xE1rias, contabilidade p\xFAblica e controle externo.",
  "Assistente e T\xE9cnico Administrativo": "Cargos administrativos de n\xEDvel m\xE9dio em \xF3rg\xE3os, autarquias e prefeituras.",
  "Analista de Tecnologia da Informa\xE7\xE3o (TI)": "Cargos p\xFAblicos na \xE1rea de desenvolvimento, redes, dados e seguran\xE7a da informa\xE7\xE3o.",
  "Engenheiro Civil / Analista de Obras": "Cargos de engenharia civil, infraestrutura, saneamento e fiscaliza\xE7\xE3o de obras."
};
function standardizeMateriaName(rawMateria) {
  const n = normalizeCmp(rawMateria);
  if (n === "lingua portuguesa" || n === "portugues") return "L\xEDngua Portuguesa";
  if (n.includes("raciocinio logico")) return "Racioc\xEDnio L\xF3gico";
  if (n === "matematica") return "Matem\xE1tica";
  if (n.includes("informatica basica")) return "Inform\xE1tica";
  if (n.includes("vigilancia sanitaria") || n.includes("servico unico de saude")) return "Sa\xFAde P\xFAblica e Legisla\xE7\xE3o do SUS";
  if (n === "enfermagem") return "Enfermagem e Primeiros Socorros";
  if (n === "pedagogia") return "Pedagogia e Legisla\xE7\xE3o Educacional";
  if (n.includes("administracao financeira e orcamentaria")) return "Administra\xE7\xE3o Financeira e Or\xE7ament\xE1ria (AFO)";
  if (n === "administracao" || n === "administracao geral" || n === "administracao de recursos materiais") {
    return "Administra\xE7\xE3o Geral e de Materiais";
  }
  if (n === "contabilidade geral" || n === "contabilidade publica" || n === "contabilidade") {
    return "Contabilidade Geral e P\xFAblica";
  }
  return rawMateria.trim().slice(0, 120) || "Conhecimentos Gerais";
}
function inferCargoAndMateria(input) {
  const materiaStd = input.hintMateria?.trim() ? input.hintMateria.trim() : standardizeMateriaName(input.materiaRaw);
  if (input.hintCargo && input.hintCargo.trim()) {
    const cargoHint = input.hintCargo.trim();
    return {
      cargoSugerido: cargoHint,
      cargoDescricaoSugerida: CARGO_DESCRIPTIONS[cargoHint] || `Quest\xF5es de concursos para o cargo de ${cargoHint}.`,
      materiaSugerida: materiaStd
    };
  }
  const context = normalizeCmp(`${input.prova} ${input.orgao}`);
  const matNorm = normalizeCmp(materiaStd);
  let cargo = "";
  if (context.includes("pmerj") || context.includes("policia militar") && context.includes("rio de janeiro")) {
    cargo = "PMERJ \u2014 Soldado";
  } else if (/\b(enfermeir|tecnico em enfermagem|tecnico de enfermagem|auxiliar de enfermagem|saude|hospital|coren|hemocentro)\b/.test(context)) {
    cargo = "T\xE9cnico de Enfermagem";
  } else if (/\b(professor|pedagog|docente|magisterio|educacao)\b/.test(context)) {
    cargo = "Professor de Ensino Fundamental";
  } else if (/\b(policia|delegado|escrivao|investigador|agente penitenciario|penal|guarda municipal|prf|bombeiro|perito)\b/.test(context)) {
    cargo = "Agente de Pol\xEDcia / Investigador";
  } else if (/\b(engenheiro civil|engenharia civil|analista de obras|arquiteto)\b/.test(context)) {
    cargo = "Engenheiro Civil / Analista de Obras";
  } else if (/\b(tecnologia da informacao|analista de sistemas|analista de ti|tecnico de informatica|programador|desenvolvedor)\b/.test(context)) {
    cargo = "Analista de Tecnologia da Informa\xE7\xE3o (TI)";
  } else if (/\b(auditor|contador|contabilidade|sefaz|receita|tribut|tesouro|controladoria|tce|tcu|fazenda)\b/.test(context)) {
    cargo = "Auditor Fiscal / Contador P\xFAblico";
  } else if (/\b(tribunal|judiciario|oficial de justica|defensoria|ministerio publico|procurador|trt|tre|trf|tj |stj|stf|oab)\b/.test(context)) {
    cargo = "T\xE9cnico e Analista Judici\xE1rio";
  } else if (/\b(assistente administrativo|tecnico administrativo|agente administrativo|auxiliar administrativo|escriturario)\b/.test(context)) {
    cargo = "Assistente e T\xE9cnico Administrativo";
  } else if (/\b(analista administrativo|administrador)\b/.test(context)) {
    cargo = "Analista Administrativo";
  }
  if (!cargo) {
    if (matNorm.includes("enfermagem") || matNorm.includes("saude publica") || matNorm.includes("sus")) {
      cargo = "T\xE9cnico de Enfermagem";
    } else if (matNorm.includes("pedagogia") || matNorm.includes("educacao")) {
      cargo = "Professor de Ensino Fundamental";
    } else if (matNorm.includes("engenharia civil") || matNorm.includes("engenharia ambiental")) {
      cargo = "Engenheiro Civil / Analista de Obras";
    } else if (matNorm.includes("engenharia de software") || matNorm.includes("banco de dados") || matNorm.includes("seguranca da informacao") || matNorm.includes("redes de computadores") || matNorm.includes("sistemas de informacao")) {
      cargo = "Analista de Tecnologia da Informa\xE7\xE3o (TI)";
    } else if (matNorm.includes("contabilidade") || matNorm.includes("tributario") || matNorm.includes("afo") || matNorm.includes("orcamentaria") || matNorm.includes("economia")) {
      cargo = "Auditor Fiscal / Contador P\xFAblico";
    } else if (matNorm.includes("direito penal") || matNorm.includes("processual penal") || matNorm.includes("direitos humanos")) {
      cargo = "Agente de Pol\xEDcia / Investigador";
    } else if (matNorm.includes("direito constitucional") || matNorm.includes("direito civil") || matNorm.includes("processual civil") || matNorm.includes("direito do trabalho")) {
      cargo = "T\xE9cnico e Analista Judici\xE1rio";
    } else if (matNorm.includes("arquivologia") || matNorm.includes("administracao geral") || matNorm.includes("etica") || matNorm.includes("raciocinio logico")) {
      cargo = "Assistente e T\xE9cnico Administrativo";
    } else {
      cargo = "Analista Administrativo";
    }
  }
  let finalMateria = materiaStd;
  if (cargo === "Analista Administrativo" && matNorm === "raciocinio logico") {
    finalMateria = "Matem\xE1tica e Racioc\xEDnio L\xF3gico";
  }
  return {
    cargoSugerido: cargo,
    cargoDescricaoSugerida: CARGO_DESCRIPTIONS[cargo] || `Quest\xF5es de concursos para o cargo de ${cargo}.`,
    materiaSugerida: finalMateria
  };
}
async function fetchEstudeGratisText(url, timeoutMs = 9e3) {
  let current = validateEstudeGratisUrl(url);
  for (let hop = 0; hop < 4; hop++) {
    const safe = validateEstudeGratisUrl(current);
    const resp = await fetch(safe, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/json,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get("location");
      if (!loc) return { finalUrl: safe, text: "" };
      const next = new URL(loc, safe).toString();
      if (!isEstudeGratisUrl(next)) return { finalUrl: safe, text: "" };
      current = next;
      continue;
    }
    if (!resp.ok) {
      try {
        await resp.body?.cancel();
      } catch {
      }
      return { finalUrl: safe, text: "" };
    }
    const text = (await resp.text()).slice(0, 9e5);
    return { finalUrl: safe, text };
  }
  return { finalUrl: current, text: "" };
}
function parseEstudeGratisListingHtml(html) {
  const questionUrls = [];
  const seenUrls = /* @__PURE__ */ new Set();
  const linkRegex = /href=["'](https?:\/\/(?:www\.)?estudegratis\.com\.br\/questao-de-concurso\/\d+)["']/gi;
  for (const m of html.matchAll(linkRegex)) {
    const clean = m[1].replace(/^http:/i, "https:");
    if (!seenUrls.has(clean)) {
      seenUrls.add(clean);
      questionUrls.push(clean);
    }
  }
  const matSelect = html.match(/<select[^>]*name=["']materia["'][^>]*>[\s\S]*?<\/select>/i)?.[0] || "";
  const materias = [];
  const seenSlugs = /* @__PURE__ */ new Set();
  for (const m of matSelect.matchAll(/<option[^>]*value=["']([^"']+)["'][^>]*>([\s\S]*?)<\/option>/gi)) {
    const slug = m[1].trim();
    const nome = cleanHtmlFragment(m[2]);
    if (slug && nome && !seenSlugs.has(slug)) {
      seenSlugs.add(slug);
      materias.push({ slug, nome });
    }
  }
  return { questionUrls, materias };
}
function parseEstudeGratisQuestionHtml(html, sourceUrl, hints = {}) {
  const idMatch = sourceUrl.match(/questao-de-concurso\/(\d+)/i) || html.match(/data-questao-id=["'](\d+)["']/i);
  const externalId = idMatch ? idMatch[1] : "";
  if (!externalId) return null;
  const mainStart = html.indexOf("<main");
  const mainEnd = html.indexOf("</main>");
  const mainHtml = mainStart >= 0 ? html.slice(mainStart, mainEnd > mainStart ? mainEnd : void 0) : html;
  const enunBoundaryMatch = mainHtml.match(
    /<div\s+class=["']questao-enunciado["'][^>]*itemprop=["']text["'][^>]*>([\s\S]*?)(?:<!--\s*Alternativas|<div\s+class=["']questao-(?:alternativas|certo-errado)["'])/i
  );
  const enunSection = enunBoundaryMatch?.[1] || "";
  const innerRoleText = enunSection.match(
    /<div\s+class=["']questao-enunciado["'][^>]*role=["']text["'][^>]*>([\s\S]*?)<\/div>/i
  );
  const rawEnunHtml = (innerRoleText?.[1] || enunSection.replace(/<h1[^>]*class=["'][^"']*visually-hidden[^"']*["'][^>]*>[\s\S]*?<\/h1>/gi, "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")).trim();
  if (!rawEnunHtml || /<img\b|<svg\b|<canvas\b|<table\b/i.test(rawEnunHtml)) {
    return null;
  }
  const enunciado = cleanHtmlFragment(rawEnunHtml, true).replace(/\u00a0/g, " ").slice(0, 3500);
  if (enunciado.length < 20 || /adsbygoogle|btnResponder|Fa[çc]a login para participar/i.test(enunciado) || /\b(anulada|quest[aã]o anulada)\b/i.test(enunciado) || /\b(a figura (?:a seguir|abaixo|acima)|a imagem (?:a seguir|abaixo|acima)|a charge (?:a seguir|abaixo|acima)|o gr[aá]fico (?:a seguir|abaixo|acima)|a tabela (?:a seguir|abaixo|acima)|o mapa (?:a seguir|abaixo|acima))\b/i.test(
    enunciado
  )) {
    return null;
  }
  const gabMatch = html.match(/(?:const|let|var)\s+gabarito\s*=\s*["']([A-Ea-eCcEe])["']/);
  const rawGabarito = (gabMatch?.[1] || "").toUpperCase();
  if (!rawGabarito) return null;
  const isCertoErradoBlock = /<div\s+class=["']questao-certo-errado["']/i.test(mainHtml);
  let alternativas = [];
  let gabarito = "A";
  if (isCertoErradoBlock) {
    alternativas = ["Certo", "Errado"];
    if (rawGabarito === "C" || rawGabarito === "A") gabarito = "A";
    else if (rawGabarito === "E" || rawGabarito === "B") gabarito = "B";
    else return null;
  } else {
    const altsBlockMatch = mainHtml.match(
      /<div\s+class=["']questao-alternativas["'][\s\S]*?<\/div>\s*(?:<!--|<div\s+class=["']questao-submit)/i
    );
    const altsBlock = altsBlockMatch?.[0] || mainHtml;
    const altMatches = [
      ...altsBlock.matchAll(/<span\s+class=["']alternativa-texto["'][^>]*>([\s\S]*?)<\/span>/gi)
    ];
    if (altMatches.length < 2) return null;
    for (const m of altMatches.slice(0, 5)) {
      if (/<img\b|<svg\b/i.test(m[1])) return null;
      const altText = cleanHtmlFragment(m[1]).replace(/^[A-Ea-e][).:\-]\s*/, "").trim();
      if (!altText) return null;
      alternativas.push(altText.slice(0, 800));
    }
    const letters = ["A", "B", "C", "D", "E"];
    const idx = letters.indexOf(rawGabarito);
    if (idx < 0 || idx >= alternativas.length) return null;
    gabarito = letters[idx];
  }
  const anoMatch = mainHtml.match(/title=["']Ano[^"']*["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/span>/i);
  const bancaMatch = mainHtml.match(/title=["']Banca organizadora["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/span>/i);
  const orgaoMatch = mainHtml.match(/title=["'](?:Ó|&Oacute;)rg(?:ã|&atilde;)o["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/span>/i);
  const materiaMatch = mainHtml.match(/class=["']tag tag-materia["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/a>/i);
  const assuntoMatch = mainHtml.match(/class=["']tag tag-assunto["'][^>]*>([\s\S]*?)<\/a>/i);
  const provaMatch = mainHtml.match(/class=["']questao-prova["'][\s\S]*?<strong>([\s\S]*?)<\/strong>/i);
  const banca = normalizeBancaName(bancaMatch?.[1] || "");
  const orgao = cleanHtmlFragment(orgaoMatch?.[1] || "").slice(0, 140);
  const materiaEstudeGratis = cleanHtmlFragment(materiaMatch?.[1] || "") || "Conhecimentos Gerais";
  const assunto = cleanHtmlFragment(assuntoMatch?.[1] || "").slice(0, 140);
  let prova = cleanHtmlFragment(provaMatch?.[1] || "").slice(0, 220);
  let ano = cleanHtmlFragment(anoMatch?.[1] || "").replace(/[^0-9]/g, "").slice(0, 4);
  if (!ano) {
    ano = (prova.match(/\b(199\d|20[0-3]\d)\b/) || [])[1] || "";
  }
  if (!prova) {
    prova = [orgao || `Prova oficial ${banca}`, ano ? `(${ano})` : ""].filter(Boolean).join(" ");
  }
  const classified = inferCargoAndMateria({
    materiaRaw: materiaEstudeGratis,
    prova,
    orgao,
    assunto,
    hintCargo: hints.cargo,
    hintMateria: hints.materia
  });
  const altLabel = isCertoErradoBlock ? `${gabarito} (${gabarito === "A" ? "Certo" : "Errado"})` : gabarito;
  const baseExplicacao = [
    `Gabarito oficial: alternativa ${altLabel}.`,
    `Banca: ${banca}${ano ? ` (${ano})` : ""}.`,
    orgao ? `\xD3rg\xE3o: ${orgao}.` : "",
    assunto ? `Assunto: ${assunto}.` : ""
  ].filter(Boolean).join(" ");
  return {
    externalId,
    enunciado,
    alternativas,
    gabarito,
    baseExplicacao,
    banca,
    prova,
    ano,
    orgao,
    fonte: `https://www.estudegratis.com.br/questao-de-concurso/${externalId}`,
    materiaEstudeGratis,
    assunto,
    ...classified
  };
}
async function fetchBestCommentExplanation(questionId) {
  try {
    const url = `https://www.estudegratis.com.br/api/comentarios.php?questao_id=${encodeURIComponent(questionId)}`;
    const { text } = await fetchEstudeGratisText(url, 4500);
    if (!text) return "";
    const json = JSON.parse(text);
    const comments = Array.isArray(json.comentarios) ? json.comentarios : [];
    const cleaned = comments.map((c) => ({
      votos: Number(c.comentario_votos) || 0,
      texto: cleanHtmlFragment(String(c.comentario_conteudo || ""), true)
    })).filter(
      (c) => c.texto.length >= 35 && c.texto.length <= 1200 && !/youtube|instagram|cupom|canal|inscreva/i.test(c.texto)
    ).sort((a, b) => b.votos - a.votos);
    return cleaned[0]?.texto || "";
  } catch {
    return "";
  }
}
async function fetchEstudeGratisQuestion(questionUrl, options = {}) {
  const { finalUrl, text } = await fetchEstudeGratisText(questionUrl, 7500);
  if (!text) return null;
  const parsed = parseEstudeGratisQuestionHtml(text, finalUrl, {
    cargo: options.cargo,
    materia: options.materia
  });
  if (!parsed) return null;
  let explicacao = parsed.baseExplicacao;
  if (options.includeComments !== false) {
    const comment = await fetchBestCommentExplanation(parsed.externalId);
    if (comment) {
      explicacao = `${comment.slice(0, 900)}${comment.length > 900 ? "..." : ""}

(${parsed.baseExplicacao})`;
    }
  }
  return {
    externalId: parsed.externalId,
    enunciado: parsed.enunciado,
    alternativas: parsed.alternativas,
    gabarito: parsed.gabarito,
    explicacao: explicacao.slice(0, 1400),
    banca: parsed.banca,
    prova: parsed.prova,
    ano: parsed.ano,
    orgao: parsed.orgao,
    fonte: parsed.fonte,
    materiaEstudeGratis: parsed.materiaEstudeGratis,
    assunto: parsed.assunto,
    cargoSugerido: parsed.cargoSugerido,
    cargoDescricaoSugerida: parsed.cargoDescricaoSugerida,
    materiaSugerida: parsed.materiaSugerida
  };
}
var DEFAULT_HUB_SLUGS = [
  "portugues",
  "direito-constitucional",
  "direito-administrativo",
  "raciocinio-logico",
  "informatica",
  "administracao-publica",
  "direito-penal",
  "contabilidade-geral",
  "enfermagem",
  "pedagogia",
  "direito-civil",
  "direito-processual-civil",
  "direito-tributario",
  "engenharia-civil",
  "seguranca-da-informacao",
  "etica-no-servico-publico"
];
function matchMateriaSlug(requestedMateria, available) {
  const norm = normalizeCmp(requestedMateria);
  if (!norm) return [];
  const exact = available.filter((m) => normalizeCmp(m.nome) === norm || m.slug === norm.replace(/\s+/g, "-"));
  if (exact.length) return exact.map((m) => m.slug);
  const partial = available.filter((m) => {
    const mn = normalizeCmp(m.nome);
    return mn.includes(norm) || norm.includes(mn);
  });
  return partial.slice(0, 3).map((m) => m.slug);
}
function mapBancaSlug(banca) {
  const n = normalizeCmp(banca);
  if (n.includes("fgv")) return "fgv";
  if (n.includes("cebraspe") || n.includes("cespe")) return "cespe-cebraspe";
  if (n.includes("fcc")) return "fcc";
  if (n.includes("vunesp")) return "vunesp";
  if (n.includes("aocp")) return "instituto-aocp";
  if (n.includes("ibfc")) return "ibfc";
  if (n.includes("cesgranrio")) return "cesgranrio";
  if (n.includes("iades")) return "iades";
  if (n.includes("quadrix")) return "quadrix";
  if (n.includes("idecan")) return "idecan";
  return "";
}
async function extractFromEstudeGratisUrls(urls, options = {}) {
  const maxItems = Math.min(Math.max(Number(options.maxItems) || 35, 1), 80);
  const pageNum = Math.min(Math.max(Math.floor(Number(options.page) || 1), 1), 50);
  const discoveredQuestionUrls = [];
  const seenQuestions = /* @__PURE__ */ new Set();
  const sourceUrls = [];
  let usedSlug = "";
  const pushQuestionUrl = (u) => {
    const clean = u.replace(/^http:/i, "https:");
    if (!seenQuestions.has(clean)) {
      seenQuestions.add(clean);
      discoveredQuestionUrls.push(clean);
    }
  };
  for (const rawUrl of urls) {
    if (!isEstudeGratisUrl(rawUrl)) continue;
    const safeUrl = validateEstudeGratisUrl(rawUrl);
    sourceUrls.push(safeUrl);
    const parsed = new URL(safeUrl);
    const path = parsed.pathname.replace(/\/+$/, "");
    if (/^\/questao-de-concurso\/\d+$/i.test(path)) {
      pushQuestionUrl(safeUrl);
      continue;
    }
    const { text } = await fetchEstudeGratisText(safeUrl, 8500);
    if (!text) continue;
    const listing = parseEstudeGratisListingHtml(text);
    listing.questionUrls.forEach(pushQuestionUrl);
    const isRootHub = path === "" || path === "/questoes" || path === "/questoes-de-concurso";
    if (isRootHub || listing.questionUrls.length === 0) {
      let slugs = options.materia ? matchMateriaSlug(options.materia, listing.materias) : [];
      if (!slugs.length) {
        const startIdx = Math.abs(Math.floor(Number(options.startSlugIndex) || 0)) % DEFAULT_HUB_SLUGS.length;
        slugs = [
          ...DEFAULT_HUB_SLUGS.slice(startIdx),
          ...DEFAULT_HUB_SLUGS.slice(0, startIdx)
        ];
      }
      usedSlug = slugs[0] || "";
      const bancaSlug = options.bancas?.length ? mapBancaSlug(options.bancas[0]) : "";
      const pagQuery = pageNum > 1 ? `?pag=${pageNum}` : "";
      const targetListingUrls = slugs.slice(0, 4).map(
        (slug) => bancaSlug ? `https://www.estudegratis.com.br/questoes-de-concurso/materia/${slug}/banca/${bancaSlug}${pagQuery}` : `https://www.estudegratis.com.br/questoes-de-concurso/materia/${slug}${pagQuery}`
      );
      const subPages = await Promise.allSettled(
        targetListingUrls.map((u) => fetchEstudeGratisText(u, 7500))
      );
      for (const sp of subPages) {
        if (sp.status === "fulfilled" && sp.value.text) {
          sourceUrls.push(sp.value.finalUrl);
          const subListing = parseEstudeGratisListingHtml(sp.value.text);
          subListing.questionUrls.forEach(pushQuestionUrl);
        }
      }
    }
  }
  const targetUrls = discoveredQuestionUrls.slice(0, maxItems);
  const items = [];
  const batchSize = 6;
  for (let i = 0; i < targetUrls.length; i += batchSize) {
    const batch = targetUrls.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map(
        (qUrl) => fetchEstudeGratisQuestion(qUrl, {
          cargo: options.cargo,
          materia: options.materia,
          includeComments: options.includeComments
        })
      )
    );
    for (const r of results) {
      if (r.status === "fulfilled" && r.value) {
        items.push(r.value);
      }
    }
  }
  return {
    items,
    sourceUrls: [...new Set(sourceUrls)].slice(0, 20),
    usedSlug,
    usedPage: pageNum
  };
}

// src/collector.ts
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
function decodeHtmlEntities2(text) {
  return text.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&ndash;|&mdash;/gi, "-").replace(/&ordm;/gi, "\xBA").replace(/&ordf;/gi, "\xAA").replace(/&#(\d+);/g, (_, num) => {
    const code = Number(num);
    return Number.isFinite(code) && code > 0 && code < 65535 ? String.fromCharCode(code) : " ";
  });
}
function htmlToReadableText(html) {
  const withoutNoise = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "\n").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "\n").replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "\n").replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, "\n").replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, "\n").replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, "\n").replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, "\n").replace(/<(?:br|p|div|li|tr|h[1-6]|section|article)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities2(withoutNoise).replace(/[ \t\r]+/g, " ").replace(/\n\s+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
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
function isRateLimitError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  const status = err?.status;
  return status === 429 || msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED");
}
async function generateContentSafe(ai, params) {
  const tryModels = params.allowLiteFallback ? ["gemini-4-hydrogen", "gemini-3.1-flash-lite"] : ["gemini-4-hydrogen"];
  let lastErr;
  for (const model of tryModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await ai.models.generateContent({
          model,
          contents: params.contents,
          config: params.config
        });
      } catch (err) {
        lastErr = err;
        if (isRateLimitError(err) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        break;
      }
    }
    if (!isRateLimitError(lastErr)) break;
  }
  throw lastErr;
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
    sourceMaterial.slice(0, 65e3)
  ].filter(Boolean).join("\n");
  const response = await generateContentSafe(ai, {
    contents: prompt,
    config: {
      systemInstruction: "Voc\xEA \xE9 um especialista em organiza\xE7\xE3o de bancos de quest\xF5es de concursos p\xFAblicos brasileiros. Responda somente com JSON v\xE1lido seguindo o schema.",
      responseMimeType: "application/json",
      responseSchema: EXTRACTION_SCHEMA,
      thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
    },
    allowLiteFallback: true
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
      new Error("Cota da API Gemini excedida (erro 429). Confira seus limites em https://ai.dev/rate-limit, aguarde a renova\xE7\xE3o da cota gratuita ou selecione uma chave com faturamento (Billing) em Settings > Secrets / Vercel."),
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
  const response = await generateContentSafe(ai, {
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
    },
    allowLiteFallback: false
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
  const response = await generateContentSafe(ai, {
    contents: prompt,
    config: {
      tools: [{ urlContext: {} }],
      thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
    },
    allowLiteFallback: true
  });
  return (response.text ?? "").trim();
}
async function fetchGroundedPageMaterial(rawSources, alreadyFetchedUrls, hasTimeBudget) {
  const resolvedList = [];
  const toResolve = rawSources.slice(0, 6);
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
  const candidateUrls = resolvedList.map((s) => s.uri).filter((u) => !alreadyFetchedUrls.has(u) && !/vertexaisearch\.cloud\.google\.com/i.test(u)).sort((a, b) => scoreSourceUrlPriority(b) - scoreSourceUrlPriority(a)).slice(0, 4);
  if (!candidateUrls.length || !hasTimeBudget(36e3)) {
    return { pageTexts: [], blockedUrls: [], resolvedSources: resolvedList };
  }
  candidateUrls.forEach((u) => alreadyFetchedUrls.add(u));
  const fetchedPages = await Promise.allSettled(candidateUrls.map((u) => fetchReadablePageText(u)));
  const pageTexts = [];
  const blockedUrls = [];
  for (let i = 0; i < fetchedPages.length; i++) {
    const res = fetchedPages[i];
    const origUrl = candidateUrls[i];
    if (res.status === "fulfilled" && res.value.text.length >= 600) {
      pageTexts.push(`=== FONTE: ${res.value.url || origUrl} ===
${res.value.text.slice(0, 14e3)}`);
    } else {
      blockedUrls.push(origUrl);
    }
  }
  return { pageTexts, blockedUrls, resolvedSources: resolvedList };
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
  let aiInstance = null;
  const ensureAi = () => {
    if (!aiInstance) aiInstance = getAiClient();
    return aiInstance;
  };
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
      let geminiSearchError = null;
      try {
        const ai2 = ensureAi();
        const pass1 = await runSearchPass(ai2, { bancas: bancas2, cargo: cargo2, materia: materia2, ano: ano2, tema, wantLabel });
        const fetched1 = pass1.sources.length > 0 ? await fetchGroundedPageMaterial(pass1.sources, alreadyFetchedUrls, hasTimeBudget) : { pageTexts: [], blockedUrls: [], resolvedSources: [] };
        recordSources(fetched1.resolvedSources);
        const combinedChunks = [];
        if (pass1.text) combinedChunks.push(`=== RESULTADO DA BUSCA ===
${pass1.text.slice(0, 2e4)}`);
        if (fetched1.pageTexts.length > 0) combinedChunks.push(...fetched1.pageTexts);
        if (combinedChunks.length > 0) {
          const items1 = await normalizeToStructuredJson(ai2, combinedChunks.join("\n\n"), catalog, {
            bancas: bancas2,
            cargo: cargo2,
            materia: materia2,
            ano: ano2,
            targetCount,
            isUnlimited,
            sourceUrls: [...allSourcesMap.keys()]
          });
          collectedStructured2.push(...items1);
        }
        if (collectedStructured2.length === 0 && fetched1.blockedUrls.length > 0 && hasTimeBudget(38e3)) {
          try {
            const ctxText = await extractFromUrlsViaContext(ai2, fetched1.blockedUrls.slice(0, 3), {
              cargo: cargo2,
              materia: materia2,
              bancas: bancas2,
              wantLabel
            });
            if (ctxText) {
              const itemsCtx = await normalizeToStructuredJson(ai2, ctxText, catalog, {
                bancas: bancas2,
                cargo: cargo2,
                materia: materia2,
                ano: ano2,
                targetCount,
                isUnlimited,
                sourceUrls: fetched1.blockedUrls
              });
              collectedStructured2.push(...itemsCtx);
            }
          } catch (ctxErr) {
            if (isRateLimitError(ctxErr)) throw ctxErr;
          }
        }
        if (collectedStructured2.length === 0 && hasTimeBudget(42e3)) {
          const primaryBanca = bancas2.slice(0, 2);
          const mainTopic = materia2 || tema || cargo2 || "Conhecimentos Gerais";
          const pass2 = await runSearchPass(ai2, {
            bancas: primaryBanca,
            cargo: "",
            materia: mainTopic,
            ano: "",
            tema: materia2 && tema ? tema : "",
            wantLabel
          });
          const fetched2 = pass2.sources.length > 0 ? await fetchGroundedPageMaterial(pass2.sources, alreadyFetchedUrls, hasTimeBudget) : { pageTexts: [], blockedUrls: [], resolvedSources: [] };
          recordSources(fetched2.resolvedSources);
          const combined2 = [];
          if (pass2.text) combined2.push(`=== RESULTADO DA BUSCA AMPLIADA ===
${pass2.text.slice(0, 2e4)}`);
          if (fetched2.pageTexts.length > 0) combined2.push(...fetched2.pageTexts);
          if (combined2.length > 0) {
            const items2 = await normalizeToStructuredJson(ai2, combined2.join("\n\n"), catalog, {
              bancas: primaryBanca,
              cargo: cargo2,
              materia: mainTopic,
              ano: ano2,
              targetCount,
              isUnlimited,
              sourceUrls: [...allSourcesMap.keys()]
            });
            collectedStructured2.push(...items2);
          }
        }
      } catch (searchErr) {
        geminiSearchError = searchErr;
      }
      if (collectedStructured2.length === 0 && hasTimeBudget(44e3)) {
        try {
          const egFallback = await extractFromEstudeGratisUrls(
            ["https://www.estudegratis.com.br/questoes"],
            {
              cargo: cargo2,
              materia: materia2 || tema,
              bancas: bancas2,
              maxItems: isUnlimited ? 40 : Math.min(targetCount, 60),
              includeComments: true
            }
          );
          if (egFallback.items.length > 0) {
            egFallback.sourceUrls.forEach((uri) => recordSources([{ title: "Estude Gr\xE1tis", uri }]));
            for (const item of egFallback.items) {
              collectedStructured2.push({
                enunciado: item.enunciado,
                alternativas: item.alternativas,
                gabarito: item.gabarito,
                explicacao: item.explicacao,
                banca: item.banca,
                prova: item.prova,
                ano: item.ano,
                fonte: item.fonte,
                cargoSugerido: item.cargoSugerido,
                cargoDescricaoSugerida: item.cargoDescricaoSugerida,
                materiaSugerida: item.materiaSugerida
              });
            }
          }
        } catch {
        }
      }
      if (collectedStructured2.length === 0 && geminiSearchError) {
        throw geminiSearchError;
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
      const bancas2 = Array.isArray(req.bancas) ? req.bancas.map((b) => String(b).trim()).filter(Boolean).slice(0, 12) : [];
      const wantLabel = isUnlimited ? "TODAS as" : `at\xE9 ${targetCount}`;
      const collectedStructured2 = [];
      const collectedSources = new Set(urls);
      const estudeGratisUrls = urls.filter((u) => isEstudeGratisUrl(u));
      const otherUrls = urls.filter((u) => !isEstudeGratisUrl(u));
      if (estudeGratisUrls.length > 0) {
        const egResult = await extractFromEstudeGratisUrls(estudeGratisUrls, {
          cargo: cargo2,
          materia: materia2,
          bancas: bancas2,
          maxItems: isUnlimited ? 60 : Math.min(targetCount, 80),
          includeComments: true
        });
        egResult.sourceUrls.forEach((u) => collectedSources.add(u));
        for (const item of egResult.items) {
          collectedStructured2.push({
            enunciado: item.enunciado,
            alternativas: item.alternativas,
            gabarito: item.gabarito,
            explicacao: item.explicacao,
            banca: item.banca,
            prova: item.prova,
            ano: item.ano,
            fonte: item.fonte,
            cargoSugerido: item.cargoSugerido,
            cargoDescricaoSugerida: item.cargoDescricaoSugerida,
            materiaSugerida: item.materiaSugerida
          });
        }
      }
      if (otherUrls.length > 0 && (isUnlimited || collectedStructured2.length < targetCount)) {
        const ai2 = ensureAi();
        const directFetched = await Promise.allSettled(otherUrls.map((u) => fetchReadablePageText(u)));
        const directTexts = [];
        const fallbackUrls = [];
        for (let i = 0; i < directFetched.length; i++) {
          const res = directFetched[i];
          if (res.status === "fulfilled" && res.value.text.length >= 400) {
            directTexts.push(`=== FONTE: ${res.value.url || otherUrls[i]} ===
${res.value.text}`);
          } else {
            fallbackUrls.push(otherUrls[i]);
          }
        }
        for (const pageText of directTexts) {
          if (!hasTimeBudget(44e3)) break;
          const chunks = splitTextIntoChunks(pageText, 24e3, 1e3);
          for (const chunk of chunks) {
            if (!hasTimeBudget(44e3)) break;
            const structured = await normalizeToStructuredJson(ai2, chunk, catalog, {
              cargo: cargo2,
              materia: materia2,
              targetCount,
              isUnlimited,
              sourceUrls: otherUrls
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
            extractedText = await extractFromUrlsViaContext(ai2, batchUrls, {
              cargo: cargo2,
              materia: materia2,
              wantLabel
            });
          } catch {
            extractedText = "";
          }
          if (extractedText) {
            const structured = await normalizeToStructuredJson(ai2, extractedText, catalog, {
              cargo: cargo2,
              materia: materia2,
              targetCount,
              isUnlimited,
              sourceUrls: batchUrls
            });
            collectedStructured2.push(...structured);
          }
        }
      }
      if (!collectedStructured2.length) {
        throw Object.assign(new Error("N\xE3o foi poss\xEDvel extrair quest\xF5es completas desta URL. Tente colar o texto da prova na aba PDF ou Texto."), { status: 422 });
      }
      const sourceUriList = [...collectedSources];
      const normalized2 = linkAndNormalizeCandidates(collectedStructured2, catalog, sourceUriList);
      const { candidates: candidates2, stats: stats2 } = filterAndDeduplicateCandidates(
        normalized2,
        catalog.questoes,
        removeDuplicates
      );
      const finalList2 = isUnlimited ? candidates2 : candidates2.slice(0, targetCount);
      return {
        candidates: finalList2,
        sources: sourceUriList.map((u) => ({ title: u, uri: u })),
        stats: stats2
      };
    }
    const ai = ensureAi();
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
      const response = await generateContentSafe(ai, {
        contents: { parts },
        config: {
          systemInstruction: "Voc\xEA \xE9 um extrator rigoroso de quest\xF5es de provas de concurso p\xFAblico. Responda apenas com JSON v\xE1lido seguindo o schema.",
          responseMimeType: "application/json",
          responseSchema: EXTRACTION_SCHEMA,
          thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
        },
        allowLiteFallback: true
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
function makeSafeCatalogSlug(name, prefix, existingIds) {
  const base = normalizeText(name).replace(/\s+/g, "_").replace(/[^a-z0-9_-]/g, "").slice(0, 48);
  let id = `${prefix}_${base || Date.now().toString(36)}`.slice(0, 80);
  if (!existingIds.has(id)) {
    existingIds.add(id);
    return id;
  }
  let suffix = 2;
  while (existingIds.has(`${id}_${suffix}`.slice(0, 96))) {
    suffix++;
  }
  id = `${id}_${suffix}`.slice(0, 96);
  existingIds.add(id);
  return id;
}
function makeAutoQuestionId(externalOrSeed, existingIds) {
  const clean = String(externalOrSeed || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  let id = `auto_${clean || Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`.slice(0, 80);
  while (existingIds.has(id)) {
    id = `auto_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 80);
  }
  existingIds.add(id);
  return id;
}
async function runAutoInsertQuestions(req, deps) {
  const catalog = {
    cargos: Array.isArray(req?.catalog?.cargos) ? req.catalog.cargos : [],
    materias: Array.isArray(req?.catalog?.materias) ? req.catalog.materias : [],
    questoes: Array.isArray(req?.catalog?.questoes) ? req.catalog.questoes : []
  };
  const sourceMode = req?.source || "auto";
  const cargoHint = String(req?.cargo || "").trim().slice(0, 120);
  const materiaHint = String(req?.materia || "").trim().slice(0, 120);
  const customUrl = String(req?.customUrl || "").trim();
  const bancas = Array.isArray(req?.bancas) ? req.bancas.map((b) => String(b || "").trim()).filter(Boolean).slice(0, 8) : [];
  const allowNewCargos = req?.allowNewCargos !== false;
  const allowNewMaterias = req?.allowNewMaterias !== false;
  const rawQty = Number(req?.quantidade);
  const quantidade = Number.isFinite(rawQty) ? Math.min(Math.max(Math.floor(rawQty), 1), 30) : 10;
  const cycleIndex = Math.max(0, Math.floor(Number(req?.cycleIndex) || 0));
  const slugIdx = cycleIndex % DEFAULT_HUB_SLUGS.length;
  const pageNum = Math.floor(cycleIndex / DEFAULT_HUB_SLUGS.length) + 1;
  const rotatedMateriaSlug = materiaHint || DEFAULT_HUB_SLUGS[slugIdx];
  const extractFn = deps?.extractEstudeGratis || extractFromEstudeGratisUrls;
  const collectWebFn = deps?.collectWeb || collectQuestions;
  let candidates = [];
  let sources = [];
  let totalExtracted = 0;
  let duplicatesRemoved = 0;
  let sourceUsed = "Estude Gr\xE1tis";
  if (sourceMode === "url") {
    const urls = parseMultipleUrls(customUrl);
    if (urls.every((u) => isEstudeGratisUrl(u))) {
      const eg = await extractFn(urls, {
        cargo: cargoHint,
        materia: materiaHint,
        bancas,
        maxItems: Math.min(quantidade * 2, 45),
        includeComments: true,
        page: pageNum,
        startSlugIndex: slugIdx
      });
      sources = eg.sourceUrls.map((uri) => ({ title: "Estude Gr\xE1tis", uri }));
      const normalized = linkAndNormalizeCandidates(
        eg.items,
        catalog,
        eg.sourceUrls
      );
      const deduped = filterAndDeduplicateCandidates(normalized, catalog.questoes, true);
      candidates = deduped.candidates;
      totalExtracted = deduped.stats.totalExtracted;
      duplicatesRemoved = deduped.stats.totalRemoved;
      sourceUsed = "URL (Estude Gr\xE1tis)";
    } else {
      const webRes = await collectWebFn({
        mode: "url",
        url: customUrl,
        cargo: cargoHint,
        materia: materiaHint,
        bancas,
        quantidade,
        removeDuplicates: true,
        catalog
      });
      candidates = webRes.candidates;
      sources = webRes.sources;
      totalExtracted = webRes.stats.totalExtracted;
      duplicatesRemoved = webRes.stats.totalRemoved;
      sourceUsed = "URL personalizada";
    }
  } else if (sourceMode === "web_ai") {
    const webRes = await collectWebFn({
      mode: "search",
      bancas: bancas.length ? bancas : ["FGV", "Cebraspe", "FCC", "Vunesp"],
      cargo: cargoHint,
      materia: materiaHint || rotatedMateriaSlug.replace(/-/g, " "),
      quantidade,
      removeDuplicates: true,
      catalog
    });
    candidates = webRes.candidates;
    sources = webRes.sources;
    totalExtracted = webRes.stats.totalExtracted;
    duplicatesRemoved = webRes.stats.totalRemoved;
    sourceUsed = "Busca Web IA";
  } else {
    const targetUrls = ["https://www.estudegratis.com.br/questoes"];
    let egError = null;
    try {
      const eg = await extractFn(targetUrls, {
        cargo: cargoHint,
        materia: materiaHint || rotatedMateriaSlug,
        bancas,
        maxItems: Math.min(quantidade * 2 + 6, 45),
        includeComments: true,
        page: pageNum,
        startSlugIndex: slugIdx
      });
      sources = eg.sourceUrls.map((uri) => ({ title: "Estude Gr\xE1tis", uri }));
      const normalized = linkAndNormalizeCandidates(
        eg.items,
        catalog,
        eg.sourceUrls
      );
      const deduped = filterAndDeduplicateCandidates(normalized, catalog.questoes, true);
      candidates = deduped.candidates;
      totalExtracted = deduped.stats.totalExtracted;
      duplicatesRemoved = deduped.stats.totalRemoved;
    } catch (err) {
      egError = err;
    }
    if (candidates.length === 0 && sourceMode === "auto" && process.env.GEMINI_API_KEY?.trim()) {
      const webRes = await collectWebFn({
        mode: "search",
        bancas: bancas.length ? bancas : ["FGV", "Cebraspe"],
        cargo: cargoHint,
        materia: materiaHint || rotatedMateriaSlug.replace(/-/g, " "),
        quantidade,
        removeDuplicates: true,
        catalog
      });
      candidates = webRes.candidates;
      sources = webRes.sources;
      totalExtracted = webRes.stats.totalExtracted;
      duplicatesRemoved = webRes.stats.totalRemoved;
      sourceUsed = "Busca Web IA (fallback)";
    } else if (candidates.length === 0 && egError && totalExtracted === 0) {
      throw egError;
    }
  }
  const remainingQuestionRoom = Math.max(0, 2e3 - catalog.questoes.length);
  const targetLimit = Math.min(quantidade, remainingQuestionRoom);
  const existingCargoIds = new Set(catalog.cargos.map((c) => c.id));
  const existingMateriaIds = new Set(catalog.materias.map((m) => m.id));
  const existingQuestionIds = new Set(catalog.questoes.map((q) => q.id));
  const workingCargos = catalog.cargos.map((c) => ({ ...c }));
  const workingMaterias = catalog.materias.map((m) => ({ ...m }));
  const newCargos = [];
  const newMaterias = [];
  const newQuestoes = [];
  const letters = ["A", "B", "C", "D", "E"];
  let invalidSkipped = 0;
  for (const cand of candidates) {
    if (newQuestoes.length >= targetLimit) break;
    const enunciado = String(cand.enunciado || "").trim();
    const alts = Array.isArray(cand.alternativas) ? cand.alternativas.map((a) => String(a || "").trim()).filter(Boolean).slice(0, 5) : [];
    const explicacao = String(cand.explicacao || "").trim();
    const banca = String(cand.banca || "").trim();
    const prova = String(cand.prova || "").trim();
    const gabValid = letters.slice(0, alts.length).includes(cand.gabarito);
    if (enunciado.length < 20 || alts.length < 2 || !gabValid || explicacao.length < 10 || !banca || !prova) {
      invalidSkipped++;
      continue;
    }
    let cargoId = cand.matchedCargoId;
    if (!cargoId) {
      const matchedWorking = matchExistingCargo(cand.cargoSugerido, workingCargos);
      if (matchedWorking) {
        cargoId = matchedWorking.id;
      } else if (allowNewCargos && workingCargos.length < 200) {
        const nome = String(cand.cargoSugerido || "").trim().slice(0, 140) || "Concursos Gerais";
        const descricao = String(cand.cargoDescricaoSugerida || "").trim().slice(0, 280) || `Quest\xF5es de concursos para ${nome}.`;
        cargoId = makeSafeCatalogSlug(nome, "cargo", existingCargoIds);
        const createdCargo = { id: cargoId, nome, descricao };
        workingCargos.push(createdCargo);
        newCargos.push(createdCargo);
      } else {
        invalidSkipped++;
        continue;
      }
    }
    let materiaId = "";
    if (cand.matchedMateriaId && cand.matchedCargoId === cargoId) {
      materiaId = cand.matchedMateriaId;
    } else {
      const matchedMat = matchExistingMateria(cand.materiaSugerida, cargoId, workingMaterias);
      if (matchedMat) {
        materiaId = matchedMat.id;
      } else if (allowNewMaterias && workingMaterias.length < 1e3) {
        const matNome = String(cand.materiaSugerida || "").trim().slice(0, 140) || "Conhecimentos Gerais";
        materiaId = makeSafeCatalogSlug(matNome, "mat", existingMateriaIds);
        const createdMat = { id: materiaId, nome: matNome, cargoId };
        workingMaterias.push(createdMat);
        newMaterias.push(createdMat);
      } else {
        invalidSkipped++;
        continue;
      }
    }
    const egIdMatch = String(cand.fonte || "").match(/questao-de-concurso\/(\d+)/i);
    const idSeed = egIdMatch ? `eg_${egIdMatch[1]}` : cand.tempId;
    const qId = makeAutoQuestionId(idSeed, existingQuestionIds);
    newQuestoes.push({
      id: qId,
      cargoId,
      materiaId,
      enunciado: enunciado.slice(0, 4e3),
      alternativas: alts,
      gabarito: cand.gabarito,
      explicacao: explicacao.slice(0, 3e3),
      banca: banca.slice(0, 120),
      prova: prova.slice(0, 240),
      ano: String(cand.ano || "").trim().slice(0, 20)
    });
  }
  return {
    inserted: {
      cargos: newCargos,
      materias: newMaterias,
      questoes: newQuestoes
    },
    stats: {
      totalExtracted,
      duplicatesRemoved,
      invalidSkipped,
      readyToInsert: newQuestoes.length,
      newCargosCount: newCargos.length,
      newMateriasCount: newMaterias.length
    },
    cycleInfo: {
      cycleIndex,
      nextCycleIndex: cycleIndex + 1,
      rotatedMateriaSlug,
      page: pageNum,
      sourceUsed
    },
    sources
  };
}
var GABARITO_LETTERS = ["A", "B", "C", "D", "E"];
function computeQuestionGabaritoCacheKey(input) {
  const normEnunciado = normalizeText(input.enunciado);
  const alts = Array.isArray(input.alternativas) ? input.alternativas.slice(0, 5) : [];
  const normAlts = alts.map((a) => normalizeText(a)).join("||");
  const rawGab = String(input.gabarito || "A").trim().toUpperCase().slice(0, 1);
  const maxIdx = Math.max(0, alts.length - 1);
  const idx = GABARITO_LETTERS.indexOf(rawGab);
  const gab = GABARITO_LETTERS[idx >= 0 && idx <= maxIdx ? idx : 0];
  const canonical = `${normEnunciado}::${normAlts}::${gab}`;
  const hex = (0, import_node_crypto.createHash)("sha256").update(canonical, "utf8").digest("hex");
  return `gab_${hex.slice(0, 32)}`;
}
var GABARITO_GENERATION_SCHEMA = {
  type: import_genai.Type.OBJECT,
  properties: {
    explicacao: {
      type: import_genai.Type.STRING,
      description: "Explica\xE7\xE3o clara, objetiva e fundamentada justificando o gabarito oficial (entre 60 e 1800 caracteres)."
    },
    baseLegal: {
      type: import_genai.Type.STRING,
      description: "Refer\xEAncia legal, constitucional, s\xFAmula, regra gramatical ou conceito-chave (m\xE1ximo 220 caracteres)."
    },
    dica: {
      type: import_genai.Type.STRING,
      description: "Dica r\xE1pida e estrat\xE9gica para ajudar o candidato antes de revelar a resposta (m\xE1ximo 220 caracteres)."
    },
    comentariosAlternativas: {
      type: import_genai.Type.OBJECT,
      properties: {
        A: { type: import_genai.Type.STRING, description: "Coment\xE1rio objetivo sobre a alternativa A (m\xE1ximo 280 caracteres)." },
        B: { type: import_genai.Type.STRING, description: "Coment\xE1rio objetivo sobre a alternativa B (m\xE1ximo 280 caracteres)." },
        C: { type: import_genai.Type.STRING, description: "Coment\xE1rio objetivo sobre a alternativa C (m\xE1ximo 280 caracteres)." },
        D: { type: import_genai.Type.STRING, description: "Coment\xE1rio objetivo sobre a alternativa D (m\xE1ximo 280 caracteres)." },
        E: { type: import_genai.Type.STRING, description: "Coment\xE1rio objetivo sobre a alternativa E (m\xE1ximo 280 caracteres)." }
      }
    }
  },
  required: ["explicacao", "baseLegal", "dica", "comentariosAlternativas"]
};
function parseJsonObjectSafe(raw) {
  const cleaned = String(raw || "").trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim();
  if (!cleaned) return {};
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(cleaned.slice(start, end + 1));
        return sliced && typeof sliced === "object" && !Array.isArray(sliced) ? sliced : {};
      } catch {
        return {};
      }
    }
    return {};
  }
}
var gabaritoMemoryCache = /* @__PURE__ */ new Map();
function _resetGabaritoCacheForTests() {
  gabaritoMemoryCache.clear();
}
async function generateCommentedGabarito(rawInput, deps = {}) {
  const enunciado = String(rawInput?.enunciado || "").trim().slice(0, 4e3);
  if (enunciado.length < 10) {
    throw Object.assign(
      new Error("Informe o enunciado completo da quest\xE3o (m\xEDnimo de 10 caracteres)."),
      { status: 400 }
    );
  }
  const alternativas = Array.isArray(rawInput?.alternativas) ? rawInput.alternativas.map((a) => String(a || "").trim()).filter(Boolean).slice(0, 5) : [];
  if (alternativas.length < 2) {
    throw Object.assign(
      new Error("Informe pelo menos 2 alternativas para gerar o gabarito comentado."),
      { status: 400 }
    );
  }
  const rawGab = String(rawInput?.gabarito || "A").trim().toUpperCase().slice(0, 1);
  const gabIdx = GABARITO_LETTERS.indexOf(rawGab);
  if (gabIdx < 0 || gabIdx >= alternativas.length) {
    throw Object.assign(
      new Error("Informe uma letra de gabarito v\xE1lida compat\xEDvel com as alternativas."),
      { status: 400 }
    );
  }
  const gabarito = GABARITO_LETTERS[gabIdx];
  const forceRegenerate = Boolean(rawInput?.forceRegenerate);
  const cacheKey = computeQuestionGabaritoCacheKey({ enunciado, alternativas, gabarito });
  if (!forceRegenerate && gabaritoMemoryCache.has(cacheKey)) {
    const hit = gabaritoMemoryCache.get(cacheKey);
    return {
      ...hit,
      comentariosAlternativas: { ...hit.comentariosAlternativas },
      cached: true
    };
  }
  const banca = String(rawInput?.banca || "").trim().slice(0, 120);
  const prova = String(rawInput?.prova || "").trim().slice(0, 240);
  const ano = String(rawInput?.ano || "").trim().slice(0, 20);
  const materia = String(rawInput?.materia || "").trim().slice(0, 120);
  const cargo = String(rawInput?.cargo || "").trim().slice(0, 120);
  const altsBlock = alternativas.map((txt, idx) => `${GABARITO_LETTERS[idx]}) ${txt}`).join("\n");
  const prompt = [
    "Elabore um gabarito comentado completo em portugu\xEAs para a quest\xE3o de concurso p\xFAblico abaixo.",
    "REGRAS:",
    "- Respeite estritamente o gabarito oficial informado.",
    '- Em "explicacao", justifique claramente por que a alternativa correta est\xE1 certa e o racioc\xEDnio central da quest\xE3o.',
    '- Em "baseLegal", cite artigo de lei, s\xFAmula, norma t\xE9cnica, regra gramatical ou conceito doutrin\xE1rio aplic\xE1vel (m\xE1x. 220 caracteres).',
    '- Em "dica", escreva uma dica curta e \xFAtil para orientar o aluno antes de revelar a resposta, SEM entregar diretamente a letra correta (m\xE1x. 220 caracteres).',
    `- Em "comentariosAlternativas", preencha um coment\xE1rio objetivo (m\xE1x. 280 caracteres) apenas para as letras presentes (${alternativas.map((_, i) => GABARITO_LETTERS[i]).join(", ")}).`,
    "",
    cargo ? `Cargo: ${cargo}` : "",
    materia ? `Mat\xE9ria: ${materia}` : "",
    banca ? `Banca: ${banca}` : "",
    prova ? `Prova: ${prova}` : "",
    ano ? `Ano: ${ano}` : "",
    "",
    `ENUNCIADO:
${enunciado}`,
    "",
    `ALTERNATIVAS:
${altsBlock}`,
    "",
    `GABARITO OFICIAL: ${gabarito}`
  ].filter(Boolean).join("\n");
  const modelName = "gemini-4-hydrogen";
  let rawText = "";
  try {
    if (typeof deps.generateFn === "function") {
      rawText = await deps.generateFn(prompt);
    } else {
      const ai = deps.aiClient || getAiClient();
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction: "Voc\xEA \xE9 um professor especialista em prepara\xE7\xE3o para concursos p\xFAblicos brasileiros. Responda somente com JSON v\xE1lido seguindo exatamente o schema solicitado.",
          responseMimeType: "application/json",
          responseSchema: GABARITO_GENERATION_SCHEMA,
          thinkingConfig: { thinkingLevel: import_genai.ThinkingLevel.LOW }
        }
      });
      rawText = String(response.text ?? "").trim();
    }
  } catch (err) {
    mapGeminiError(err);
  }
  const parsed = parseJsonObjectSafe(rawText);
  let explicacao = String(parsed.explicacao || "").trim().slice(0, 3e3);
  if (explicacao.length < 10) {
    explicacao = `Gabarito oficial: alternativa ${gabarito}. Revise os conceitos principais abordados no enunciado${banca ? ` (${banca})` : ""}.`;
  }
  const baseLegal = String(parsed.baseLegal || "").trim().slice(0, 240);
  const dica = String(parsed.dica || "").trim().slice(0, 240);
  const rawAltCom = parsed.comentariosAlternativas && typeof parsed.comentariosAlternativas === "object" && !Array.isArray(parsed.comentariosAlternativas) ? parsed.comentariosAlternativas : {};
  const comentariosAlternativas = {};
  for (let i = 0; i < alternativas.length; i++) {
    const letter = GABARITO_LETTERS[i];
    const comment = String(rawAltCom[letter] || "").trim().slice(0, 300);
    if (comment) {
      comentariosAlternativas[letter] = comment;
    }
  }
  const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
  const entry = {
    cacheKey,
    gabarito,
    explicacao,
    baseLegal,
    dica,
    comentariosAlternativas,
    model: modelName,
    cached: false,
    generatedAt
  };
  if (gabaritoMemoryCache.size >= 500) {
    const oldestKey = gabaritoMemoryCache.keys().next().value;
    if (oldestKey) gabaritoMemoryCache.delete(oldestKey);
  }
  gabaritoMemoryCache.set(cacheKey, {
    ...entry,
    comentariosAlternativas: { ...entry.comentariosAlternativas }
  });
  return entry;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_AUTO_MATERIA_SLUGS,
  _resetGabaritoCacheForTests,
  collectQuestions,
  computeQuestionGabaritoCacheKey,
  extractFromEstudeGratisUrls,
  fetchEstudeGratisQuestion,
  filterAndDeduplicateCandidates,
  generateCommentedGabarito,
  isEstudeGratisUrl,
  linkAndNormalizeCandidates,
  parseEstudeGratisListingHtml,
  parseEstudeGratisQuestionHtml,
  runAutoInsertQuestions,
  validatePublicHttpUrl
});

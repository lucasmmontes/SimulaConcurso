import { createHash } from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  DEFAULT_AUTO_MATERIA_SLUGS,
  extractFromEstudeGratisUrls,
  fetchEstudeGratisQuestion,
  isEstudeGratisUrl,
  parseEstudeGratisListingHtml,
  parseEstudeGratisQuestionHtml,
} from './estudegratis';
export {
  DEFAULT_AUTO_MATERIA_SLUGS,
  extractFromEstudeGratisUrls,
  fetchEstudeGratisQuestion,
  isEstudeGratisUrl,
  parseEstudeGratisListingHtml,
  parseEstudeGratisQuestionHtml,
};

export interface CatalogCargoInput {
  id: string;
  nome: string;
  descricao?: string;
}

export interface CatalogMateriaInput {
  id: string;
  nome: string;
  cargoId: string;
}

export interface CatalogQuestaoInput {
  id: string;
  enunciado: string;
  alternativas?: string[];
  banca?: string;
  prova?: string;
  ano?: string;
}

export interface CatalogSnapshot {
  cargos: CatalogCargoInput[];
  materias: CatalogMateriaInput[];
  questoes: CatalogQuestaoInput[];
}

export interface CollectRequest {
  mode: 'search' | 'url' | 'text_pdf';
  bancas?: string[];
  cargo?: string;
  materia?: string;
  ano?: string;
  tema?: string;
  quantidade?: number | string | null;
  removeDuplicates?: boolean;
  url?: string;
  rawText?: string;
  pdfBase64?: string;
  pdfName?: string;
  catalog: CatalogSnapshot;
}

export interface CollectedCandidate {
  tempId: string;
  enunciado: string;
  alternativas: string[];
  gabarito: 'A' | 'B' | 'C' | 'D' | 'E';
  explicacao: string;
  banca: string;
  prova: string;
  ano: string;
  fonte: string;
  cargoSugerido: string;
  cargoDescricaoSugerida: string;
  materiaSugerida: string;
  matchedCargoId: string;
  matchedMateriaId: string;
  isNewCargo: boolean;
  isNewMateria: boolean;
  possibleDuplicate: boolean;
}

export interface CollectStats {
  totalExtracted: number;
  withinBatchRemoved: number;
  catalogRemoved: number;
  totalRemoved: number;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw Object.assign(
      new Error('GEMINI_API_KEY não configurada no servidor. Configure a variável GEMINI_API_KEY nas variáveis de ambiente (Vercel ou Settings > Secrets).'),
      { status: 503 }
    );
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeQuestionStem(enunciado: unknown): string {
  const stripped = String(enunciado ?? '')
    .replace(/^\s*(?:quest[aã]o\s*)?\d{1,4}\s*(?:[).:\-–—]|º|ª)?\s+/i, '')
    .replace(/^\s*\(\s*[^)]{2,40}\s*\)\s*/i, '');
  return normalizeText(stripped);
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

export function validatePublicHttpUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2000) {
    throw Object.assign(new Error('Informe uma URL válida.'), { status: 400 });
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw Object.assign(new Error('URL inválida. Use o formato https://...'), { status: 400 });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Object.assign(new Error('Apenas URLs HTTP ou HTTPS são permitidas.'), { status: 400 });
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw Object.assign(new Error('Endereço de URL não permitido.'), { status: 400 });
  }
  return parsed.toString();
}

function sanitizeHttpUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const u = new URL(rawUrl.trim());
    if (['http:', 'https:'].includes(u.protocol) && !isPrivateOrBlockedHost(u.hostname)) {
      return u.toString().slice(0, 1000);
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&mdash;/gi, '-')
    .replace(/&ordm;/gi, 'º')
    .replace(/&ordf;/gi, 'ª')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 65535 ? String.fromCharCode(code) : ' ';
    });
}

function htmlToReadableText(html: string): string {
  const withoutNoise = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '\n')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '\n')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, '\n')
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '\n')
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '\n')
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, '\n')
    .replace(/<(?:br|p|div|li|tr|h[1-6]|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutNoise)
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function resolvePublicRedirectUrl(startUrl: string): Promise<string> {
  let current = sanitizeHttpUrl(startUrl);
  if (!current) return '';
  for (let hop = 0; hop < 4; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      return '';
    }
    if (isPrivateOrBlockedHost(parsed.hostname)) return '';
    // Só resolve redirecionamentos automaticamente se for o redirector do grounding ou outro HTTP redirect
    try {
      const resp = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SimulaConcurso/1.0)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, current).toString();
        const safeNext = sanitizeHttpUrl(nextUrl);
        if (!safeNext) return '';
        current = safeNext;
        continue;
      }
      // Consome/cancela body para liberar socket
      try {
        await resp.body?.cancel();
      } catch {
        // ignore
      }
      break;
    } catch {
      break;
    }
  }
  return current;
}

async function fetchReadablePageText(targetUrl: string): Promise<{ url: string; text: string }> {
  let current = sanitizeHttpUrl(targetUrl);
  if (!current) return { url: '', text: '' };

  for (let hop = 0; hop < 4; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      return { url: '', text: '' };
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || isPrivateOrBlockedHost(parsed.hostname)) {
      return { url: '', text: '' };
    }

    try {
      const resp = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(6500),
      });

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) return { url: current, text: '' };
        const nextUrl = sanitizeHttpUrl(new URL(loc, current).toString());
        if (!nextUrl) return { url: '', text: '' };
        current = nextUrl;
        continue;
      }

      if (!resp.ok) {
        return { url: current, text: '' };
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (
        !contentType.includes('text/html') &&
        !contentType.includes('text/plain') &&
        !contentType.includes('application/xhtml')
      ) {
        try {
          await resp.body?.cancel();
        } catch {
          // ignore
        }
        return { url: current, text: '' };
      }

      const buf = await resp.arrayBuffer();
      let decoded = '';
      if (/iso-8859-1|latin1|windows-1252/i.test(contentType)) {
        decoded = new TextDecoder('windows-1252').decode(buf);
      } else {
        decoded = new TextDecoder('utf-8').decode(buf);
        if (/<meta[^>]+charset=["']?(?:iso-8859-1|windows-1252)/i.test(decoded.slice(0, 2000))) {
          decoded = new TextDecoder('windows-1252').decode(buf);
        }
      }
      const raw = decoded.slice(0, 850000);
      const readable = htmlToReadableText(raw);
      return { url: current, text: readable.slice(0, 45000) };
    } catch {
      return { url: current, text: '' };
    }
  }
  return { url: current, text: '' };
}

const EXTRACTION_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      enunciado: {
        type: Type.STRING,
        description: 'Enunciado completo e claro da questão.',
      },
      alternativas: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Lista com 2 a 5 alternativas completas (sem prefixo A), B), etc.). Para Certo/Errado use ["Certo", "Errado"].',
      },
      gabarito: {
        type: Type.STRING,
        description: 'Letra da alternativa correta: A, B, C, D ou E.',
      },
      explicacao: {
        type: Type.STRING,
        description: 'Comentário explicativo justificando por que o gabarito está correto.',
      },
      banca: {
        type: Type.STRING,
        description: 'Nome da banca organizadora (ex: FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio). Obrigatório.',
      },
      prova: {
        type: Type.STRING,
        description: 'Nome da prova/concurso onde a questão foi aplicada (ex: "TRT 2ª Região — Analista Judiciário" ou "Prova oficial FGV (2024)"). Obrigatório.',
      },
      ano: {
        type: Type.STRING,
        description: 'Ano de aplicação da prova (ex: "2024").',
      },
      cargoSugerido: {
        type: Type.STRING,
        description: 'Nome do cargo ao qual a questão pertence (preferindo cargos existentes quando compatível).',
      },
      cargoDescricaoSugerida: {
        type: Type.STRING,
        description: 'Descrição curta do cargo caso seja um novo cargo.',
      },
      materiaSugerida: {
        type: Type.STRING,
        description: 'Nome da matéria/disciplina da questão (ex: Língua Portuguesa, Direito Constitucional, Raciocínio Lógico).',
      },
      fonte: {
        type: Type.STRING,
        description: 'URL da fonte pública onde a questão ou prova foi encontrada, se disponível.',
      },
    },
    required: [
      'enunciado',
      'alternativas',
      'gabarito',
      'explicacao',
      'banca',
      'prova',
      'ano',
      'cargoSugerido',
      'materiaSugerida',
    ],
  },
};

function buildCatalogContext(catalog: CatalogSnapshot): string {
  const cargosList = catalog.cargos
    .slice(0, 60)
    .map((c) => `- ${c.nome}`)
    .join('\n');
  const materiasList = catalog.materias
    .slice(0, 120)
    .map((m) => {
      const cargo = catalog.cargos.find((c) => c.id === m.cargoId);
      return `- ${m.nome} (Cargo: ${cargo ? cargo.nome : m.cargoId})`;
    })
    .join('\n');
  return [
    'Cargos já cadastrados na plataforma (reutilize o nome exato quando compatível):',
    cargosList || '(nenhum cargo cadastrado ainda)',
    '',
    'Matérias já cadastradas na plataforma (reutilize o nome exato quando compatível):',
    materiasList || '(nenhuma matéria cadastrada ainda)',
  ].join('\n');
}

function matchExistingCargo(
  suggested: string,
  cargos: CatalogCargoInput[]
): CatalogCargoInput | undefined {
  const norm = normalizeText(suggested);
  if (!norm) return undefined;

  const exact = cargos.find((c) => normalizeText(c.nome) === norm);
  if (exact) return exact;

  const contains = cargos.find((c) => {
    const cn = normalizeText(c.nome);
    return cn.includes(norm) || norm.includes(cn);
  });
  if (contains) return contains;

  const tokens = new Set(norm.split(' ').filter((w) => w.length >= 4));
  if (tokens.size === 0) return undefined;
  let best: { cargo: CatalogCargoInput; score: number } | undefined;
  for (const c of cargos) {
    const cTokens = normalizeText(c.nome).split(' ').filter((w) => w.length >= 4);
    const hits = cTokens.filter((t) => tokens.has(t)).length;
    const score = hits / Math.max(tokens.size, cTokens.length, 1);
    if (hits >= 1 && score >= 0.5 && (!best || score > best.score)) {
      best = { cargo: c, score };
    }
  }
  return best?.cargo;
}

const MATERIA_ALIASES: Record<string, string[]> = {
  'lingua portuguesa': ['portugues', 'interpretacao de texto', 'gramatica'],
  'matematica e raciocinio logico': ['matematica', 'raciocinio logico', 'rlm', 'logica'],
  'direito administrativo': ['administrativo', 'lei 8112', 'atos administrativos', 'licitacoes'],
  'direito constitucional': ['constitucional', 'constituicao federal'],
  'direito penal': ['penal', 'codigo penal'],
  'direito processual penal': ['processo penal', 'cpp'],
  'informatica': ['nocoes de informatica', 'ti', 'tecnologia da informacao'],
};

function matchExistingMateria(
  suggested: string,
  cargoId: string,
  materias: CatalogMateriaInput[]
): CatalogMateriaInput | undefined {
  if (!cargoId) return undefined;
  const scoped = materias.filter((m) => m.cargoId === cargoId);
  if (scoped.length === 0) return undefined;

  const norm = normalizeText(suggested);
  if (!norm) return undefined;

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
  return undefined;
}

interface QuestionFingerprint {
  stem: string;
  prefix: string;
  tokens: string[];
  tokenSet: Set<string>;
  altsKey: string;
}

function buildFingerprint(enunciado: string, alternativas: string[] = []): QuestionFingerprint {
  const stem = normalizeQuestionStem(enunciado);
  const tokens = stem.split(' ').filter((w) => w.length >= 3);
  const altsKey = alternativas
    .slice(0, 3)
    .map((a) => normalizeText(a).slice(0, 40))
    .filter(Boolean)
    .join('|');
  return {
    stem,
    prefix: stem.slice(0, 90),
    tokens,
    tokenSet: new Set(tokens),
    altsKey,
  };
}

function areFingerprintsDuplicate(a: QuestionFingerprint, b: QuestionFingerprint): boolean {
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

function candidateRichnessScore(c: CollectedCandidate): number {
  return (
    (c.fonte ? 10 : 0) +
    (c.ano ? 4 : 0) +
    Math.min(c.alternativas.length, 5) * 3 +
    Math.min(c.explicacao.length, 300) / 30 +
    Math.min(c.enunciado.length, 400) / 80
  );
}

export function filterAndDeduplicateCandidates(
  candidates: CollectedCandidate[],
  existingQuestoes: CatalogQuestaoInput[],
  removeDuplicates: boolean
): { candidates: CollectedCandidate[]; stats: CollectStats } {
  const existingFingerprints = existingQuestoes
    .map((q) => buildFingerprint(q.enunciado, Array.isArray(q.alternativas) ? q.alternativas : []))
    .filter((fp) => Boolean(fp.stem));

  const uniqueInBatch: Array<{ candidate: CollectedCandidate; fp: QuestionFingerprint }> = [];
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
  const finalCandidates: CollectedCandidate[] = [];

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
      totalRemoved: withinBatchRemoved + catalogRemoved,
    },
  };
}

function parseJsonArraySafe(raw: string): Array<Record<string, unknown>> {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return [];
  try {
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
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

export function linkAndNormalizeCandidates(
  rawItems: Array<Record<string, unknown>>,
  catalog: CatalogSnapshot,
  fallbackUrls: string[] = []
): CollectedCandidate[] {
  const letters: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];
  const out: CollectedCandidate[] = [];

  for (let idx = 0; idx < rawItems.length; idx++) {
    const item = rawItems[idx];
    const enunciado = String(item.enunciado || '').trim().slice(0, 4000);
    if (enunciado.length < 15 || /consulte o enunciado|no caderno oficial/i.test(enunciado)) continue;

    const rawAlts = Array.isArray(item.alternativas)
      ? item.alternativas
          .map((a) => String(a || '').replace(/^[A-Ea-e][).:\-]\s*/, '').trim())
          .filter((a) => Boolean(a) && !/alternativa [a-e] no caderno/i.test(a))
          .slice(0, 5)
      : [];
    if (rawAlts.length < 2) continue;

    const rawGab = String(item.gabarito || 'A').trim().toUpperCase().slice(0, 1);
    const maxLetterIdx = rawAlts.length - 1;
    const gabIdx = letters.indexOf(rawGab as 'A' | 'B' | 'C' | 'D' | 'E');
    const gabarito = letters[gabIdx >= 0 && gabIdx <= maxLetterIdx ? gabIdx : 0];

    const banca = String(item.banca || '').trim().slice(0, 120) || 'Banca não informada';
    const ano = String(item.ano || '').trim().slice(0, 20);
    const provaRaw = String(item.prova || '').trim().slice(0, 240);
    const prova = provaRaw || `Prova oficial ${banca}${ano ? ' (' + ano + ')' : ''}`;
    const explicacao =
      String(item.explicacao || '').trim().slice(0, 3000) ||
      `Gabarito oficial: alternativa ${gabarito} (${banca}${ano ? ' - ' + ano : ''}).`;

    const cargoSugerido = String(item.cargoSugerido || '').trim().slice(0, 140) || 'Concursos Gerais';
    const cargoDescricaoSugerida =
      String(item.cargoDescricaoSugerida || '').trim().slice(0, 280) ||
      `Questões de concursos para o cargo de ${cargoSugerido}.`;
    const materiaSugerida = String(item.materiaSugerida || '').trim().slice(0, 140) || 'Conhecimentos Gerais';

    const matchedCargo = matchExistingCargo(cargoSugerido, catalog.cargos);
    const matchedMateria = matchedCargo
      ? matchExistingMateria(materiaSugerida, matchedCargo.id, catalog.materias)
      : undefined;

    const itemUrl = sanitizeHttpUrl(item.fonte) || sanitizeHttpUrl(fallbackUrls[0]) || '';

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
      matchedCargoId: matchedCargo ? matchedCargo.id : '',
      matchedMateriaId: matchedMateria ? matchedMateria.id : '',
      isNewCargo: !matchedCargo,
      isNewMateria: !matchedMateria,
      possibleDuplicate: false,
    });
  }

  return out;
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

async function generateContentSafe(
  ai: GoogleGenAI,
  params: {
    contents: unknown;
    config?: Record<string, unknown>;
    allowLiteFallback?: boolean;
  }
): Promise<{ text?: string; candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> }> {
  const tryModels = params.allowLiteFallback
    ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
    : ['gemini-4-hydrogen'];

  let lastErr: unknown;
  for (const model of tryModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return (await ai.models.generateContent({
          model,
          contents: params.contents as never,
          config: params.config as never,
        })) as never;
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

async function normalizeToStructuredJson(
  ai: GoogleGenAI,
  sourceMaterial: string,
  catalog: CatalogSnapshot,
  hints: {
    bancas?: string[];
    cargo?: string;
    materia?: string;
    ano?: string;
    targetCount: number;
    isUnlimited: boolean;
    sourceUrls?: string[];
  }
): Promise<Array<Record<string, unknown>>> {
  if (!sourceMaterial.trim()) return [];
  const catalogContext = buildCatalogContext(catalog);
  const limitRule = hints.isUnlimited
    ? '1. Extraia TODAS as questões completas presentes no material abaixo, sem omitir nenhuma.'
    : `1. Extraia até ${hints.targetCount} questões completas presentes no material abaixo.`;

  const prompt = [
    'Converta as questões de concursos presentes no material abaixo em um array JSON estrito.',
    'REGRAS OBRIGATÓRIAS:',
    limitRule,
    '2. TODA questão deve informar "banca" e "prova". Se o material trouxer apenas a banca e ano sem citar o órgão específico, preencha "prova" com a referência disponível (ex.: "Prova comentada FGV (2024)" ou o título do concurso citado).',
    '3. Inclua toda questão que possua enunciado e alternativas completas (A–E ou Certo/Errado). Se o gabarito estiver indicado ou comentado no material, preencha a letra correta e a explicação.',
    '4. Para questões estilo Cebraspe Certo/Errado, use alternativas ["Certo", "Errado"] e gabarito "A" (Certo) ou "B" (Errado).',
    '5. Transcreva sempre o enunciado e as alternativas na íntegra; nunca responda "consulte o PDF" ou "alternativa no caderno".',
    '6. Em cargoSugerido e materiaSugerida, reutilize exatamente o nome de um cargo/matéria existente abaixo quando corresponder; caso contrário, proponha um nome claro e padronizado.',
    hints.bancas?.length ? `Bancas de referência: ${hints.bancas.join(', ')}` : '',
    hints.cargo ? `Cargo alvo sugerido: ${hints.cargo}` : '',
    hints.materia ? `Matéria alvo sugerida: ${hints.materia}` : '',
    hints.ano ? `Ano de referência: ${hints.ano}` : '',
    hints.sourceUrls?.length ? `Fontes web encontradas:\n${hints.sourceUrls.slice(0, 12).join('\n')}` : '',
    '',
    catalogContext,
    '',
    'MATERIAL EXTRAÍDO:',
    sourceMaterial.slice(0, 65000),
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateContentSafe(ai, {
    contents: prompt,
    config: {
      systemInstruction:
        'Você é um especialista em organização de bancos de questões de concursos públicos brasileiros. Responda somente com JSON válido seguindo o schema.',
      responseMimeType: 'application/json',
      responseSchema: EXTRACTION_SCHEMA,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
    allowLiteFallback: true,
  });

  return parseJsonArraySafe(response.text ?? '[]');
}

function mapGeminiError(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY')) {
    throw Object.assign(new Error(msg), { status: 503 });
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    throw Object.assign(
      new Error('Chave da API Gemini inválida ou sem permissão. Verifique GEMINI_API_KEY nas variáveis de ambiente.'),
      { status: 503 }
    );
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    throw Object.assign(
      new Error('Cota da API Gemini excedida (erro 429). Confira seus limites em https://ai.dev/rate-limit, aguarde a renovação da cota gratuita ou selecione uma chave com faturamento (Billing) em Settings > Secrets / Vercel.'),
      { status: 429 }
    );
  }
  const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 502;
  throw Object.assign(new Error(`Falha ao coletar questões: ${msg}`), { status });
}

function extractGroundingSources(response: {
  candidates?: Array<{
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
    };
  }>;
}): Array<{ title: string; uri: string }> {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const seen = new Set<string>();
  const sources: Array<{ title: string; uri: string }> = [];
  for (const c of chunks) {
    const uri = sanitizeHttpUrl(c.web?.uri);
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({
      uri,
      title: String(c.web?.title || uri).slice(0, 140),
    });
  }
  return sources;
}

function splitTextIntoChunks(text: string, chunkSize = 24000, overlap = 1200): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= chunkSize) return [clean];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length && chunks.length < 8) {
    let end = Math.min(start + chunkSize, clean.length);
    if (end < clean.length) {
      const lastBreak = clean.lastIndexOf('\n', end);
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

function parseMultipleUrls(rawUrlField: string): string[] {
  const tokens = String(rawUrlField || '')
    .split(/[\n,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!tokens.length) {
    throw Object.assign(new Error('Informe pelo menos uma URL válida.'), { status: 400 });
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens.slice(0, 15)) {
    const safe = validatePublicHttpUrl(t);
    if (!seen.has(safe)) {
      seen.add(safe);
      unique.push(safe);
    }
  }
  return unique;
}

function scoreSourceUrlPriority(url: string): number {
  const lower = url.toLowerCase();
  let score = 0;
  if (/quest[oõ]es|simulado|prova|gabarito|comentad/i.test(lower)) score += 5;
  if (/estrategiaconcursos|grancursosonline|direcaoconcursos|gabarite|todamateria|brasilescola|novaconcursos|pciconcursos|concursosnobrasil|descomplica|stoodi/i.test(lower)) score += 6;
  if (/qconcursos\.com\/questoes|tecconcursos\.com/i.test(lower)) score -= 4;
  return score;
}

async function runSearchPass(
  ai: GoogleGenAI,
  queryParts: {
    bancas: string[];
    cargo: string;
    materia: string;
    ano: string;
    tema: string;
    wantLabel: string;
  }
): Promise<{ text: string; sources: Array<{ title: string; uri: string }> }> {
  const bancaText = queryParts.bancas.length
    ? queryParts.bancas.join(' ou ')
    : 'FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio';
  const focusTerms = [
    queryParts.materia ? `matéria "${queryParts.materia}"` : '',
    queryParts.tema ? `assunto "${queryParts.tema}"` : '',
    queryParts.cargo ? `cargo "${queryParts.cargo}"` : '',
    queryParts.ano ? `ano ${queryParts.ano}` : '',
  ]
    .filter(Boolean)
    .join(', ');

  const prompt = [
    `Faça uma busca no Google por páginas abertas em português contendo questões comentadas reais de concursos públicos brasileiros com enunciado e alternativas completas.`,
    `Critérios: banca ${bancaText}${focusTerms ? '; ' + focusTerms : ''}.`,
    `Objetivo: reunir ${queryParts.wantLabel} questões completas e reais.`,
    '',
    'DICAS DE BUSCA:',
    '- Busque termos como "questões comentadas" "gabarito" "A)" "B)" em portais abertos (como Estratégia Concursos blog, Gran Cursos blog, Direção Concursos, Gabarite, Toda Matéria, Brasil Escola, Nova Concursos, PCI Concursos, Jusbrasil e provas comentadas).',
    '- Transcreva na sua resposta o máximo de questões completas que encontrar nos resultados, incluindo para cada uma: banca, prova/concurso, ano, enunciado completo, TODAS as alternativas (A, B, C, D, E ou Certo/Errado), gabarito oficial e explicação.',
  ].join('\n');

  const response = await generateContentSafe(ai, {
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
    allowLiteFallback: false,
  });

  return {
    text: (response.text ?? '').trim(),
    sources: extractGroundingSources(response),
  };
}

async function extractFromUrlsViaContext(
  ai: GoogleGenAI,
  urls: string[],
  hints: { cargo?: string; materia?: string; bancas?: string[]; wantLabel: string }
): Promise<string> {
  if (!urls.length) return '';
  const urlList = urls.slice(0, 6).join('\n');
  const prompt = [
    `Leia o conteúdo das páginas públicas abaixo e extraia ${hints.wantLabel} questões de concurso público com enunciado e alternativas completas:`,
    urlList,
    '',
    hints.bancas?.length ? `Bancas de referência: ${hints.bancas.join(', ')}.` : '',
    hints.cargo ? `Cargo de referência (se não constar na página): ${hints.cargo}.` : '',
    hints.materia ? `Matéria de referência (se não constar na página): ${hints.materia}.` : '',
    'Transcreva integralmente: banca, prova/concurso, ano, enunciado completo, todas as alternativas (ou Certo/Errado), gabarito, breve explicação e URL.',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await generateContentSafe(ai, {
    contents: prompt,
    config: {
      tools: [{ urlContext: {} }],
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
    allowLiteFallback: true,
  });

  return (response.text ?? '').trim();
}

async function fetchGroundedPageMaterial(
  rawSources: Array<{ title: string; uri: string }>,
  alreadyFetchedUrls: Set<string>,
  hasTimeBudget: (ms?: number) => boolean
): Promise<{
  pageTexts: string[];
  blockedUrls: string[];
  resolvedSources: Array<{ title: string; uri: string }>;
}> {
  const resolvedList: Array<{ title: string; uri: string }> = [];
  const toResolve = rawSources.slice(0, 6);
  const resolvedResults = await Promise.allSettled(
    toResolve.map(async (src) => {
      const realUri = /vertexaisearch\.cloud\.google\.com/i.test(src.uri)
        ? await resolvePublicRedirectUrl(src.uri)
        : src.uri;
      const finalUri = sanitizeHttpUrl(realUri) || src.uri;
      return { title: src.title, uri: finalUri };
    })
  );

  for (const r of resolvedResults) {
    if (r.status === 'fulfilled' && r.value.uri) {
      resolvedList.push(r.value);
    }
  }

  const candidateUrls = resolvedList
    .map((s) => s.uri)
    .filter((u) => !alreadyFetchedUrls.has(u) && !/vertexaisearch\.cloud\.google\.com/i.test(u))
    .sort((a, b) => scoreSourceUrlPriority(b) - scoreSourceUrlPriority(a))
    .slice(0, 4);

  if (!candidateUrls.length || !hasTimeBudget(36000)) {
    return { pageTexts: [], blockedUrls: [], resolvedSources: resolvedList };
  }

  candidateUrls.forEach((u) => alreadyFetchedUrls.add(u));
  const fetchedPages = await Promise.allSettled(candidateUrls.map((u) => fetchReadablePageText(u)));
  const pageTexts: string[] = [];
  const blockedUrls: string[] = [];

  for (let i = 0; i < fetchedPages.length; i++) {
    const res = fetchedPages[i];
    const origUrl = candidateUrls[i];
    if (res.status === 'fulfilled' && res.value.text.length >= 600) {
      pageTexts.push(`=== FONTE: ${res.value.url || origUrl} ===\n${res.value.text.slice(0, 14000)}`);
    } else {
      blockedUrls.push(origUrl);
    }
  }

  return { pageTexts, blockedUrls, resolvedSources: resolvedList };
}

export async function collectQuestions(req: CollectRequest): Promise<{
  candidates: CollectedCandidate[];
  sources: Array<{ title: string; uri: string }>;
  stats: CollectStats;
}> {
  const mode = req.mode;
  if (!['search', 'url', 'text_pdf'].includes(mode)) {
    throw Object.assign(new Error('Modo de coleta inválido.'), { status: 400 });
  }
  const catalog: CatalogSnapshot = {
    cargos: Array.isArray(req.catalog?.cargos) ? req.catalog.cargos.slice(0, 500) : [],
    materias: Array.isArray(req.catalog?.materias) ? req.catalog.materias.slice(0, 2000) : [],
    questoes: Array.isArray(req.catalog?.questoes) ? req.catalog.questoes.slice(0, 5000) : [],
  };

  const rawQtd = req.quantidade;
  const parsedQtd = Number(rawQtd);
  const isUnlimited =
    rawQtd === undefined ||
    rawQtd === null ||
    rawQtd === '' ||
    rawQtd === 'unlimited' ||
    rawQtd === 'ilimitado' ||
    !Number.isFinite(parsedQtd) ||
    parsedQtd <= 0;
  const targetCount = isUnlimited ? Infinity : Math.max(1, Math.round(parsedQtd));
  const removeDuplicates = req.removeDuplicates !== false;

  let aiInstance: GoogleGenAI | null = null;
  const ensureAi = (): GoogleGenAI => {
    if (!aiInstance) aiInstance = getAiClient();
    return aiInstance;
  };
  const startedAt = Date.now();
  const hasTimeBudget = (marginMs = 44000): boolean => Date.now() - startedAt < marginMs;

  try {
    if (mode === 'search') {
      const bancas = Array.isArray(req.bancas)
        ? req.bancas.map((b) => String(b).trim()).filter(Boolean).slice(0, 12)
        : [];
      const cargo = String(req.cargo || '').trim().slice(0, 120);
      const materia = String(req.materia || '').trim().slice(0, 120);
      const ano = String(req.ano || '').trim().slice(0, 10);
      const tema = String(req.tema || '').trim().slice(0, 200);

      if (!bancas.length && !cargo && !materia && !tema) {
        throw Object.assign(
          new Error('Informe pelo menos uma banca, cargo, matéria ou tema para buscar.'),
          { status: 400 }
        );
      }

      const wantLabel = isUnlimited ? 'o máximo possível de (todas as encontradas)' : `até ${targetCount}`;
      const allSourcesMap = new Map<string, { title: string; uri: string }>();
      const alreadyFetchedUrls = new Set<string>();
      const collectedStructured: Array<Record<string, unknown>> = [];

      const recordSources = (list: Array<{ title: string; uri: string }>): void => {
        for (const s of list) {
          if (s.uri && !/vertexaisearch\.cloud\.google\.com/i.test(s.uri) && !allSourcesMap.has(s.uri)) {
            allSourcesMap.set(s.uri, s);
          }
        }
      };

      let geminiSearchError: unknown = null;
      try {
        const ai = ensureAi();
        // Passo 1: Google Search (1 chamada)
        const pass1 = await runSearchPass(ai, { bancas, cargo, materia, ano, tema, wantLabel });

        // Passo 2: Lê HTML das páginas descobertas em Node.js (custo 0 de API Gemini)
        const fetched1 = pass1.sources.length > 0
          ? await fetchGroundedPageMaterial(pass1.sources, alreadyFetchedUrls, hasTimeBudget)
          : { pageTexts: [], blockedUrls: [], resolvedSources: [] };
        recordSources(fetched1.resolvedSources);

        // Consolida texto da busca + HTML lido em UMA única chamada estruturada para economizar cota
        const combinedChunks: string[] = [];
        if (pass1.text) combinedChunks.push(`=== RESULTADO DA BUSCA ===\n${pass1.text.slice(0, 20000)}`);
        if (fetched1.pageTexts.length > 0) combinedChunks.push(...fetched1.pageTexts);

        if (combinedChunks.length > 0) {
          const items1 = await normalizeToStructuredJson(ai, combinedChunks.join('\n\n'), catalog, {
            bancas,
            cargo,
            materia,
            ano,
            targetCount,
            isUnlimited,
            sourceUrls: [...allSourcesMap.keys()],
          });
          collectedStructured.push(...items1);
        }

        // Passo 3: Somente se não extraiu nada, tenta urlContext nas URLs bloqueadas OU uma busca ampliada
        if (collectedStructured.length === 0 && fetched1.blockedUrls.length > 0 && hasTimeBudget(38000)) {
          try {
            const ctxText = await extractFromUrlsViaContext(ai, fetched1.blockedUrls.slice(0, 3), {
              cargo,
              materia,
              bancas,
              wantLabel,
            });
            if (ctxText) {
              const itemsCtx = await normalizeToStructuredJson(ai, ctxText, catalog, {
                bancas,
                cargo,
                materia,
                ano,
                targetCount,
                isUnlimited,
                sourceUrls: fetched1.blockedUrls,
              });
              collectedStructured.push(...itemsCtx);
            }
          } catch (ctxErr) {
            if (isRateLimitError(ctxErr)) throw ctxErr;
          }
        }

        if (collectedStructured.length === 0 && hasTimeBudget(42000)) {
          const primaryBanca = bancas.slice(0, 2);
          const mainTopic = materia || tema || cargo || 'Conhecimentos Gerais';
          const pass2 = await runSearchPass(ai, {
            bancas: primaryBanca,
            cargo: '',
            materia: mainTopic,
            ano: '',
            tema: materia && tema ? tema : '',
            wantLabel,
          });
          const fetched2 = pass2.sources.length > 0
            ? await fetchGroundedPageMaterial(pass2.sources, alreadyFetchedUrls, hasTimeBudget)
            : { pageTexts: [], blockedUrls: [], resolvedSources: [] };
          recordSources(fetched2.resolvedSources);

          const combined2: string[] = [];
          if (pass2.text) combined2.push(`=== RESULTADO DA BUSCA AMPLIADA ===\n${pass2.text.slice(0, 20000)}`);
          if (fetched2.pageTexts.length > 0) combined2.push(...fetched2.pageTexts);

          if (combined2.length > 0) {
            const items2 = await normalizeToStructuredJson(ai, combined2.join('\n\n'), catalog, {
              bancas: primaryBanca,
              cargo,
              materia: mainTopic,
              ano,
              targetCount,
              isUnlimited,
              sourceUrls: [...allSourcesMap.keys()],
            });
            collectedStructured.push(...items2);
          }
        }
      } catch (searchErr) {
        geminiSearchError = searchErr;
      }

      if (collectedStructured.length === 0 && hasTimeBudget(44000)) {
        try {
          const egFallback = await extractFromEstudeGratisUrls(
            ['https://www.estudegratis.com.br/questoes'],
            {
              cargo,
              materia: materia || tema,
              bancas,
              maxItems: isUnlimited ? 40 : Math.min(targetCount, 60),
              includeComments: true,
            }
          );
          if (egFallback.items.length > 0) {
            egFallback.sourceUrls.forEach((uri) => recordSources([{ title: 'Estude Grátis', uri }]));
            for (const item of egFallback.items) {
              collectedStructured.push({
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
                materiaSugerida: item.materiaSugerida,
              });
            }
          }
        } catch {
          // ignore fallback error
        }
      }

      if (collectedStructured.length === 0 && geminiSearchError) {
        throw geminiSearchError;
      }

      const sources = [...allSourcesMap.values()];
      const normalized = linkAndNormalizeCandidates(
        collectedStructured,
        catalog,
        sources.map((s) => s.uri)
      );
      const { candidates, stats } = filterAndDeduplicateCandidates(
        normalized,
        catalog.questoes,
        removeDuplicates
      );
      const finalList = isUnlimited ? candidates : candidates.slice(0, targetCount);
      return { candidates: finalList, sources, stats };
    }

    if (mode === 'url') {
      const urls = parseMultipleUrls(req.url || '');
      const cargo = String(req.cargo || '').trim().slice(0, 120);
      const materia = String(req.materia || '').trim().slice(0, 120);
      const bancas = Array.isArray(req.bancas)
        ? req.bancas.map((b) => String(b).trim()).filter(Boolean).slice(0, 12)
        : [];
      const wantLabel = isUnlimited ? 'TODAS as' : `até ${targetCount}`;

      const collectedStructured: Array<Record<string, unknown>> = [];
      const collectedSources = new Set<string>(urls);

      const estudeGratisUrls = urls.filter((u) => isEstudeGratisUrl(u));
      const otherUrls = urls.filter((u) => !isEstudeGratisUrl(u));

      if (estudeGratisUrls.length > 0) {
        const egResult = await extractFromEstudeGratisUrls(estudeGratisUrls, {
          cargo,
          materia,
          bancas,
          maxItems: isUnlimited ? 60 : Math.min(targetCount, 80),
          includeComments: true,
        });
        egResult.sourceUrls.forEach((u) => collectedSources.add(u));
        for (const item of egResult.items) {
          collectedStructured.push({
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
            materiaSugerida: item.materiaSugerida,
          });
        }
      }

      if (otherUrls.length > 0 && (isUnlimited || collectedStructured.length < targetCount)) {
        const ai = ensureAi();
        // Tenta primeiro leitura HTML direta em paralelo (rápida e lida páginas grandes)
        const directFetched = await Promise.allSettled(otherUrls.map((u) => fetchReadablePageText(u)));
        const directTexts: string[] = [];
        const fallbackUrls: string[] = [];

        for (let i = 0; i < directFetched.length; i++) {
          const res = directFetched[i];
          if (res.status === 'fulfilled' && res.value.text.length >= 400) {
            directTexts.push(`=== FONTE: ${res.value.url || otherUrls[i]} ===\n${res.value.text}`);
          } else {
            fallbackUrls.push(otherUrls[i]);
          }
        }

        for (const pageText of directTexts) {
          if (!hasTimeBudget(44000)) break;
          const chunks = splitTextIntoChunks(pageText, 24000, 1000);
          for (const chunk of chunks) {
            if (!hasTimeBudget(44000)) break;
            const structured = await normalizeToStructuredJson(ai, chunk, catalog, {
              cargo,
              materia,
              targetCount,
              isUnlimited,
              sourceUrls: otherUrls,
            });
            collectedStructured.push(...structured);
            if (!isUnlimited && collectedStructured.length >= targetCount) break;
          }
          if (!isUnlimited && collectedStructured.length >= targetCount) break;
        }

        for (let i = 0; i < fallbackUrls.length; i += 4) {
          if (!hasTimeBudget(44000)) break;
          if (!isUnlimited && collectedStructured.length >= targetCount) break;
          const batchUrls = fallbackUrls.slice(i, i + 4);
          let extractedText = '';
          try {
            extractedText = await extractFromUrlsViaContext(ai, batchUrls, {
              cargo,
              materia,
              wantLabel,
            });
          } catch {
            extractedText = '';
          }

          if (extractedText) {
            const structured = await normalizeToStructuredJson(ai, extractedText, catalog, {
              cargo,
              materia,
              targetCount,
              isUnlimited,
              sourceUrls: batchUrls,
            });
            collectedStructured.push(...structured);
          }
        }
      }

      if (!collectedStructured.length) {
        throw Object.assign(new Error('Não foi possível extrair questões completas desta URL. Tente colar o texto da prova na aba PDF ou Texto.'), { status: 422 });
      }

      const sourceUriList = [...collectedSources];
      const normalized = linkAndNormalizeCandidates(collectedStructured, catalog, sourceUriList);
      const { candidates, stats } = filterAndDeduplicateCandidates(
        normalized,
        catalog.questoes,
        removeDuplicates
      );
      const finalList = isUnlimited ? candidates : candidates.slice(0, targetCount);
      return {
        candidates: finalList,
        sources: sourceUriList.map((u) => ({ title: u, uri: u })),
        stats,
      };
    }

    const ai = ensureAi();

    // mode === 'text_pdf'
    const rawText = String(req.rawText || '').trim();
    const pdfBase64 = String(req.pdfBase64 || '').trim();
    if (!rawText && !pdfBase64) {
      throw Object.assign(
        new Error('Envie um arquivo PDF de prova ou cole o texto das questões.'),
        { status: 400 }
      );
    }
    if (pdfBase64.length > 8_500_000) {
      throw Object.assign(new Error('O arquivo PDF excede o limite máximo de 6 MB.'), { status: 400 });
    }

    const cargo = String(req.cargo || '').trim().slice(0, 120);
    const materia = String(req.materia || '').trim().slice(0, 120);
    const ano = String(req.ano || '').trim().slice(0, 10);
    const bancas = Array.isArray(req.bancas)
      ? req.bancas.map((b) => String(b).trim()).filter(Boolean)
      : [];

    const catalogContext = buildCatalogContext(catalog);
    const collectedStructured: Array<Record<string, unknown>> = [];
    const textChunks = rawText ? splitTextIntoChunks(rawText) : [''];

    for (let cIdx = 0; cIdx < textChunks.length; cIdx++) {
      if (cIdx > 0 && !hasTimeBudget(44000)) break;
      const chunkText = textChunks[cIdx];
      const remainingTarget = isUnlimited ? Infinity : Math.max(1, targetCount - collectedStructured.length);
      const extractionRule = isUnlimited
        ? 'Extraia TODAS as questões completas de concurso público presentes no conteúdo fornecido, sem limitar a quantidade.'
        : `Extraia até ${remainingTarget} questões completas de concurso público do conteúdo fornecido.`;

      const extractionPrompt = [
        extractionRule,
        'REGRAS OBRIGATÓRIAS:',
        '1. Toda questão DEVE conter banca e prova (nome do concurso/órgão/caderno onde estava presente).',
        '2. Se o PDF ou texto contiver cabeçalho da prova (banca, órgão, cargo, ano), utilize essas informações em todas as questões extraídas.',
        '3. Se o gabarito estiver ao final do documento/texto ou implícito, associe-o corretamente e gere uma explicação didática objetiva.',
        '4. Relacione cada questão ao cargo e matéria mais adequados (reutilizando nomes existentes abaixo quando compatível).',
        '5. Nunca responda "consulte o PDF"; transcreva enunciado e todas as alternativas na íntegra.',
        bancas.length ? `Banca informada pelo admin: ${bancas.join(', ')}.` : '',
        cargo ? `Cargo informado pelo admin: ${cargo}.` : '',
        materia ? `Matéria informada pelo admin: ${materia}.` : '',
        ano ? `Ano informado pelo admin: ${ano}.` : '',
        '',
        catalogContext,
        chunkText ? `\nTEXTO FORNECIDO PELO ADMIN (parte ${cIdx + 1}/${textChunks.length}):\n${chunkText}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (cIdx === 0 && pdfBase64) {
        const cleanedBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
        parts.push({
          inlineData: {
            mimeType: 'application/pdf',
            data: cleanedBase64,
          },
        });
      }
      parts.push({ text: extractionPrompt });

      const response = await generateContentSafe(ai, {
        contents: { parts },
        config: {
          systemInstruction:
            'Você é um extrator rigoroso de questões de provas de concurso público. Responda apenas com JSON válido seguindo o schema.',
          responseMimeType: 'application/json',
          responseSchema: EXTRACTION_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
        allowLiteFallback: true,
      });

      const parsed = parseJsonArraySafe(response.text ?? '[]');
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
    if (err && typeof (err as { status?: number }).status === 'number' && (err as { status: number }).status < 500) {
      throw err;
    }
    mapGeminiError(err);
  }
}

export interface AutoInsertRequest {
  source?: 'estudegratis' | 'web_ai' | 'auto' | 'url';
  customUrl?: string;
  bancas?: string[];
  cargo?: string;
  materia?: string;
  quantidade?: number | string;
  allowNewCargos?: boolean;
  allowNewMaterias?: boolean;
  cycleIndex?: number;
  catalog: CatalogSnapshot;
}

export interface AutoInsertResult {
  inserted: {
    cargos: Array<{ id: string; nome: string; descricao: string }>;
    materias: Array<{ id: string; nome: string; cargoId: string }>;
    questoes: Array<{
      id: string;
      cargoId: string;
      materiaId: string;
      enunciado: string;
      alternativas: string[];
      gabarito: 'A' | 'B' | 'C' | 'D' | 'E';
      explicacao: string;
      banca: string;
      prova: string;
      ano: string;
    }>;
  };
  stats: {
    totalExtracted: number;
    duplicatesRemoved: number;
    invalidSkipped: number;
    readyToInsert: number;
    newCargosCount: number;
    newMateriasCount: number;
  };
  cycleInfo: {
    cycleIndex: number;
    nextCycleIndex: number;
    rotatedMateriaSlug: string;
    page: number;
    sourceUsed: string;
  };
  sources: Array<{ title: string; uri: string }>;
}

function makeSafeCatalogSlug(name: string, prefix: string, existingIds: Set<string>): string {
  const base = normalizeText(name)
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 48);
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

function makeAutoQuestionId(externalOrSeed: string, existingIds: Set<string>): string {
  const clean = String(externalOrSeed || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  let id = `auto_${clean || Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`.slice(0, 80);
  while (existingIds.has(id)) {
    id = `auto_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 80);
  }
  existingIds.add(id);
  return id;
}

export async function runAutoInsertQuestions(
  req: AutoInsertRequest,
  deps?: {
    extractEstudeGratis?: typeof extractFromEstudeGratisUrls;
    collectWeb?: typeof collectQuestions;
  }
): Promise<AutoInsertResult> {
  const catalog: CatalogSnapshot = {
    cargos: Array.isArray(req?.catalog?.cargos) ? req.catalog.cargos : [],
    materias: Array.isArray(req?.catalog?.materias) ? req.catalog.materias : [],
    questoes: Array.isArray(req?.catalog?.questoes) ? req.catalog.questoes : [],
  };

  const sourceMode = req?.source || 'auto';
  const cargoHint = String(req?.cargo || '').trim().slice(0, 120);
  const materiaHint = String(req?.materia || '').trim().slice(0, 120);
  const customUrl = String(req?.customUrl || '').trim();
  const bancas = Array.isArray(req?.bancas)
    ? req.bancas.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 8)
    : [];
  const allowNewCargos = req?.allowNewCargos !== false;
  const allowNewMaterias = req?.allowNewMaterias !== false;

  const rawQty = Number(req?.quantidade);
  const quantidade = Number.isFinite(rawQty)
    ? Math.min(Math.max(Math.floor(rawQty), 1), 30)
    : 10;

  const cycleIndex = Math.max(0, Math.floor(Number(req?.cycleIndex) || 0));
  const slugIdx = cycleIndex % DEFAULT_AUTO_MATERIA_SLUGS.length;
  const pageNum = Math.floor(cycleIndex / DEFAULT_AUTO_MATERIA_SLUGS.length) + 1;
  const rotatedMateriaSlug = materiaHint || DEFAULT_AUTO_MATERIA_SLUGS[slugIdx];

  const extractFn = deps?.extractEstudeGratis || extractFromEstudeGratisUrls;
  const collectWebFn = deps?.collectWeb || collectQuestions;

  let candidates: CollectedCandidate[] = [];
  let sources: Array<{ title: string; uri: string }> = [];
  let totalExtracted = 0;
  let duplicatesRemoved = 0;
  let sourceUsed = 'Estude Grátis';

  if (sourceMode === 'url') {
    const urls = parseMultipleUrls(customUrl);
    if (urls.every((u) => isEstudeGratisUrl(u))) {
      const eg = await extractFn(urls, {
        cargo: cargoHint,
        materia: materiaHint,
        bancas,
        maxItems: Math.min(quantidade * 2, 45),
        includeComments: true,
        page: pageNum,
        startSlugIndex: slugIdx,
      });
      sources = eg.sourceUrls.map((uri) => ({ title: 'Estude Grátis', uri }));
      const normalized = linkAndNormalizeCandidates(
        eg.items as unknown as Array<Record<string, unknown>>,
        catalog,
        eg.sourceUrls
      );
      const deduped = filterAndDeduplicateCandidates(normalized, catalog.questoes, true);
      candidates = deduped.candidates;
      totalExtracted = deduped.stats.totalExtracted;
      duplicatesRemoved = deduped.stats.totalRemoved;
      sourceUsed = 'URL (Estude Grátis)';
    } else {
      const webRes = await collectWebFn({
        mode: 'url',
        url: customUrl,
        cargo: cargoHint,
        materia: materiaHint,
        bancas,
        quantidade,
        removeDuplicates: true,
        catalog,
      });
      candidates = webRes.candidates;
      sources = webRes.sources;
      totalExtracted = webRes.stats.totalExtracted;
      duplicatesRemoved = webRes.stats.totalRemoved;
      sourceUsed = 'URL personalizada';
    }
  } else if (sourceMode === 'web_ai') {
    const webRes = await collectWebFn({
      mode: 'search',
      bancas: bancas.length ? bancas : ['FGV', 'Cebraspe', 'FCC', 'Vunesp'],
      cargo: cargoHint,
      materia: materiaHint || rotatedMateriaSlug.replace(/-/g, ' '),
      quantidade,
      removeDuplicates: true,
      catalog,
    });
    candidates = webRes.candidates;
    sources = webRes.sources;
    totalExtracted = webRes.stats.totalExtracted;
    duplicatesRemoved = webRes.stats.totalRemoved;
    sourceUsed = 'Busca Web IA';
  } else {
    // 'estudegratis' ou 'auto': usa extração determinística com rotação de matéria e página
    const targetUrls = ['https://www.estudegratis.com.br/questoes'];
    let egError: unknown = null;
    try {
      const eg = await extractFn(targetUrls, {
        cargo: cargoHint,
        materia: materiaHint || rotatedMateriaSlug,
        bancas,
        maxItems: Math.min(quantidade * 2 + 6, 45),
        includeComments: true,
        page: pageNum,
        startSlugIndex: slugIdx,
      });
      sources = eg.sourceUrls.map((uri) => ({ title: 'Estude Grátis', uri }));
      const normalized = linkAndNormalizeCandidates(
        eg.items as unknown as Array<Record<string, unknown>>,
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

    if (candidates.length === 0 && sourceMode === 'auto' && process.env.GEMINI_API_KEY?.trim()) {
      const webRes = await collectWebFn({
        mode: 'search',
        bancas: bancas.length ? bancas : ['FGV', 'Cebraspe'],
        cargo: cargoHint,
        materia: materiaHint || rotatedMateriaSlug.replace(/-/g, ' '),
        quantidade,
        removeDuplicates: true,
        catalog,
      });
      candidates = webRes.candidates;
      sources = webRes.sources;
      totalExtracted = webRes.stats.totalExtracted;
      duplicatesRemoved = webRes.stats.totalRemoved;
      sourceUsed = 'Busca Web IA (fallback)';
    } else if (candidates.length === 0 && egError && totalExtracted === 0) {
      throw egError;
    }
  }

  const remainingQuestionRoom = Math.max(0, 2000 - catalog.questoes.length);
  const targetLimit = Math.min(quantidade, remainingQuestionRoom);

  const existingCargoIds = new Set(catalog.cargos.map((c) => c.id));
  const existingMateriaIds = new Set(catalog.materias.map((m) => m.id));
  const existingQuestionIds = new Set(catalog.questoes.map((q) => q.id));

  const workingCargos = catalog.cargos.map((c) => ({ ...c }));
  const workingMaterias = catalog.materias.map((m) => ({ ...m }));

  const newCargos: Array<{ id: string; nome: string; descricao: string }> = [];
  const newMaterias: Array<{ id: string; nome: string; cargoId: string }> = [];
  const newQuestoes: AutoInsertResult['inserted']['questoes'] = [];

  const letters: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];
  let invalidSkipped = 0;

  for (const cand of candidates) {
    if (newQuestoes.length >= targetLimit) break;

    const enunciado = String(cand.enunciado || '').trim();
    const alts = Array.isArray(cand.alternativas)
      ? cand.alternativas.map((a) => String(a || '').trim()).filter(Boolean).slice(0, 5)
      : [];
    const explicacao = String(cand.explicacao || '').trim();
    const banca = String(cand.banca || '').trim();
    const prova = String(cand.prova || '').trim();
    const gabValid = letters.slice(0, alts.length).includes(cand.gabarito);

    if (
      enunciado.length < 20 ||
      alts.length < 2 ||
      !gabValid ||
      explicacao.length < 10 ||
      !banca ||
      !prova
    ) {
      invalidSkipped++;
      continue;
    }

    let cargoId = cand.matchedCargoId;
    if (!cargoId) {
      const matchedWorking = matchExistingCargo(cand.cargoSugerido, workingCargos);
      if (matchedWorking) {
        cargoId = matchedWorking.id;
      } else if (allowNewCargos && workingCargos.length < 200) {
        const nome = String(cand.cargoSugerido || '').trim().slice(0, 140) || 'Concursos Gerais';
        const descricao =
          String(cand.cargoDescricaoSugerida || '').trim().slice(0, 280) ||
          `Questões de concursos para ${nome}.`;
        cargoId = makeSafeCatalogSlug(nome, 'cargo', existingCargoIds);
        const createdCargo = { id: cargoId, nome, descricao };
        workingCargos.push(createdCargo);
        newCargos.push(createdCargo);
      } else {
        invalidSkipped++;
        continue;
      }
    }

    let materiaId = '';
    if (cand.matchedMateriaId && cand.matchedCargoId === cargoId) {
      materiaId = cand.matchedMateriaId;
    } else {
      const matchedMat = matchExistingMateria(cand.materiaSugerida, cargoId, workingMaterias);
      if (matchedMat) {
        materiaId = matchedMat.id;
      } else if (allowNewMaterias && workingMaterias.length < 1000) {
        const matNome =
          String(cand.materiaSugerida || '').trim().slice(0, 140) || 'Conhecimentos Gerais';
        materiaId = makeSafeCatalogSlug(matNome, 'mat', existingMateriaIds);
        const createdMat = { id: materiaId, nome: matNome, cargoId };
        workingMaterias.push(createdMat);
        newMaterias.push(createdMat);
      } else {
        invalidSkipped++;
        continue;
      }
    }

    const egIdMatch = String(cand.fonte || '').match(/questao-de-concurso\/(\d+)/i);
    const idSeed = egIdMatch ? `eg_${egIdMatch[1]}` : cand.tempId;
    const qId = makeAutoQuestionId(idSeed, existingQuestionIds);

    newQuestoes.push({
      id: qId,
      cargoId,
      materiaId,
      enunciado: enunciado.slice(0, 4000),
      alternativas: alts,
      gabarito: cand.gabarito,
      explicacao: explicacao.slice(0, 3000),
      banca: banca.slice(0, 120),
      prova: prova.slice(0, 240),
      ano: String(cand.ano || '').trim().slice(0, 20),
    });
  }

  return {
    inserted: {
      cargos: newCargos,
      materias: newMaterias,
      questoes: newQuestoes,
    },
    stats: {
      totalExtracted,
      duplicatesRemoved,
      invalidSkipped,
      readyToInsert: newQuestoes.length,
      newCargosCount: newCargos.length,
      newMateriasCount: newMaterias.length,
    },
    cycleInfo: {
      cycleIndex,
      nextCycleIndex: cycleIndex + 1,
      rotatedMateriaSlug,
      page: pageNum,
      sourceUsed,
    },
    sources,
  };
}

export interface GenerateGabaritoInput {
  questaoId?: string;
  enunciado: string;
  alternativas: string[];
  gabarito: string;
  banca?: string;
  prova?: string;
  ano?: string;
  materia?: string;
  cargo?: string;
  forceRegenerate?: boolean;
}

export interface GeneratedGabaritoResult {
  cacheKey: string;
  gabarito: 'A' | 'B' | 'C' | 'D' | 'E';
  explicacao: string;
  baseLegal: string;
  dica: string;
  comentariosAlternativas: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E', string>>;
  model: string;
  cached: boolean;
  generatedAt: string;
}

const GABARITO_LETTERS: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];

export function computeQuestionGabaritoCacheKey(input: {
  enunciado: string;
  alternativas: string[];
  gabarito: string;
}): string {
  const normEnunciado = normalizeText(input.enunciado);
  const alts = Array.isArray(input.alternativas) ? input.alternativas.slice(0, 5) : [];
  const normAlts = alts.map((a) => normalizeText(a)).join('||');
  const rawGab = String(input.gabarito || 'A').trim().toUpperCase().slice(0, 1);
  const maxIdx = Math.max(0, alts.length - 1);
  const idx = GABARITO_LETTERS.indexOf(rawGab as 'A' | 'B' | 'C' | 'D' | 'E');
  const gab = GABARITO_LETTERS[idx >= 0 && idx <= maxIdx ? idx : 0];
  const canonical = `${normEnunciado}::${normAlts}::${gab}`;
  const hex = createHash('sha256').update(canonical, 'utf8').digest('hex');
  return `gab_${hex.slice(0, 32)}`;
}

const GABARITO_GENERATION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    explicacao: {
      type: Type.STRING,
      description: 'Explicação clara, objetiva e fundamentada justificando o gabarito oficial (entre 60 e 1800 caracteres).',
    },
    baseLegal: {
      type: Type.STRING,
      description: 'Referência legal, constitucional, súmula, regra gramatical ou conceito-chave (máximo 220 caracteres).',
    },
    dica: {
      type: Type.STRING,
      description: 'Dica rápida e estratégica para ajudar o candidato antes de revelar a resposta (máximo 220 caracteres).',
    },
    comentariosAlternativas: {
      type: Type.OBJECT,
      properties: {
        A: { type: Type.STRING, description: 'Comentário objetivo sobre a alternativa A (máximo 280 caracteres).' },
        B: { type: Type.STRING, description: 'Comentário objetivo sobre a alternativa B (máximo 280 caracteres).' },
        C: { type: Type.STRING, description: 'Comentário objetivo sobre a alternativa C (máximo 280 caracteres).' },
        D: { type: Type.STRING, description: 'Comentário objetivo sobre a alternativa D (máximo 280 caracteres).' },
        E: { type: Type.STRING, description: 'Comentário objetivo sobre a alternativa E (máximo 280 caracteres).' },
      },
    },
  },
  required: ['explicacao', 'baseLegal', 'dica', 'comentariosAlternativas'],
};

function parseJsonObjectSafe(raw: string): Record<string, unknown> {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return {};
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(cleaned.slice(start, end + 1));
        return sliced && typeof sliced === 'object' && !Array.isArray(sliced)
          ? (sliced as Record<string, unknown>)
          : {};
      } catch {
        return {};
      }
    }
    return {};
  }
}

const gabaritoMemoryCache = new Map<string, GeneratedGabaritoResult>();

export function _resetGabaritoCacheForTests(): void {
  gabaritoMemoryCache.clear();
}

export async function generateCommentedGabarito(
  rawInput: GenerateGabaritoInput,
  deps: {
    aiClient?: GoogleGenAI;
    generateFn?: (prompt: string) => Promise<string>;
  } = {}
): Promise<GeneratedGabaritoResult> {
  const enunciado = String(rawInput?.enunciado || '').trim().slice(0, 4000);
  if (enunciado.length < 10) {
    throw Object.assign(
      new Error('Informe o enunciado completo da questão (mínimo de 10 caracteres).'),
      { status: 400 }
    );
  }
  const alternativas = Array.isArray(rawInput?.alternativas)
    ? rawInput.alternativas.map((a) => String(a || '').trim()).filter(Boolean).slice(0, 5)
    : [];
  if (alternativas.length < 2) {
    throw Object.assign(
      new Error('Informe pelo menos 2 alternativas para gerar o gabarito comentado.'),
      { status: 400 }
    );
  }

  const rawGab = String(rawInput?.gabarito || 'A').trim().toUpperCase().slice(0, 1);
  const gabIdx = GABARITO_LETTERS.indexOf(rawGab as 'A' | 'B' | 'C' | 'D' | 'E');
  if (gabIdx < 0 || gabIdx >= alternativas.length) {
    throw Object.assign(
      new Error('Informe uma letra de gabarito válida compatível com as alternativas.'),
      { status: 400 }
    );
  }
  const gabarito = GABARITO_LETTERS[gabIdx];
  const forceRegenerate = Boolean(rawInput?.forceRegenerate);
  const cacheKey = computeQuestionGabaritoCacheKey({ enunciado, alternativas, gabarito });

  if (!forceRegenerate && gabaritoMemoryCache.has(cacheKey)) {
    const hit = gabaritoMemoryCache.get(cacheKey)!;
    return {
      ...hit,
      comentariosAlternativas: { ...hit.comentariosAlternativas },
      cached: true,
    };
  }

  const banca = String(rawInput?.banca || '').trim().slice(0, 120);
  const prova = String(rawInput?.prova || '').trim().slice(0, 240);
  const ano = String(rawInput?.ano || '').trim().slice(0, 20);
  const materia = String(rawInput?.materia || '').trim().slice(0, 120);
  const cargo = String(rawInput?.cargo || '').trim().slice(0, 120);

  const altsBlock = alternativas
    .map((txt, idx) => `${GABARITO_LETTERS[idx]}) ${txt}`)
    .join('\n');

  const prompt = [
    'Elabore um gabarito comentado completo em português para a questão de concurso público abaixo.',
    'REGRAS:',
    '- Respeite estritamente o gabarito oficial informado.',
    '- Em "explicacao", justifique claramente por que a alternativa correta está certa e o raciocínio central da questão.',
    '- Em "baseLegal", cite artigo de lei, súmula, norma técnica, regra gramatical ou conceito doutrinário aplicável (máx. 220 caracteres).',
    '- Em "dica", escreva uma dica curta e útil para orientar o aluno antes de revelar a resposta, SEM entregar diretamente a letra correta (máx. 220 caracteres).',
    `- Em "comentariosAlternativas", preencha um comentário objetivo (máx. 280 caracteres) apenas para as letras presentes (${alternativas.map((_, i) => GABARITO_LETTERS[i]).join(', ')}).`,
    '',
    cargo ? `Cargo: ${cargo}` : '',
    materia ? `Matéria: ${materia}` : '',
    banca ? `Banca: ${banca}` : '',
    prova ? `Prova: ${prova}` : '',
    ano ? `Ano: ${ano}` : '',
    '',
    `ENUNCIADO:\n${enunciado}`,
    '',
    `ALTERNATIVAS:\n${altsBlock}`,
    '',
    `GABARITO OFICIAL: ${gabarito}`,
  ]
    .filter(Boolean)
    .join('\n');

  const modelName = 'gemini-4-hydrogen';
  let rawText = '';
  try {
    if (typeof deps.generateFn === 'function') {
      rawText = await deps.generateFn(prompt);
    } else {
      const ai = deps.aiClient || getAiClient();
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction:
            'Você é um professor especialista em preparação para concursos públicos brasileiros. Responda somente com JSON válido seguindo exatamente o schema solicitado.',
          responseMimeType: 'application/json',
          responseSchema: GABARITO_GENERATION_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      rawText = String(response.text ?? '').trim();
    }
  } catch (err) {
    mapGeminiError(err);
  }

  const parsed = parseJsonObjectSafe(rawText);
  let explicacao = String(parsed.explicacao || '').trim().slice(0, 3000);
  if (explicacao.length < 10) {
    explicacao = `Gabarito oficial: alternativa ${gabarito}. Revise os conceitos principais abordados no enunciado${banca ? ` (${banca})` : ''}.`;
  }
  const baseLegal = String(parsed.baseLegal || '').trim().slice(0, 240);
  const dica = String(parsed.dica || '').trim().slice(0, 240);

  const rawAltCom =
    parsed.comentariosAlternativas &&
    typeof parsed.comentariosAlternativas === 'object' &&
    !Array.isArray(parsed.comentariosAlternativas)
      ? (parsed.comentariosAlternativas as Record<string, unknown>)
      : {};

  const comentariosAlternativas: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E', string>> = {};
  for (let i = 0; i < alternativas.length; i++) {
    const letter = GABARITO_LETTERS[i];
    const comment = String(rawAltCom[letter] || '').trim().slice(0, 300);
    if (comment) {
      comentariosAlternativas[letter] = comment;
    }
  }

  const generatedAt = new Date().toISOString();
  const entry: GeneratedGabaritoResult = {
    cacheKey,
    gabarito,
    explicacao,
    baseLegal,
    dica,
    comentariosAlternativas,
    model: modelName,
    cached: false,
    generatedAt,
  };

  if (gabaritoMemoryCache.size >= 500) {
    const oldestKey = gabaritoMemoryCache.keys().next().value;
    if (oldestKey) gabaritoMemoryCache.delete(oldestKey);
  }
  gabaritoMemoryCache.set(cacheKey, {
    ...entry,
    comentariosAlternativas: { ...entry.comentariosAlternativas },
  });

  return entry;
}



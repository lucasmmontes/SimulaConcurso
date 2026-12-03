import {
  cleanPlainText,
  fetchConcursoNews,
  normalizeNewsKey,
  sanitizeExternalUrl,
  type ConcursoNewsItem,
} from './news';

export type ConcursoPhase =
  | 'previsto_autorizado'
  | 'edital_publicado'
  | 'inscricoes_abertas'
  | 'retificado_prorrogado'
  | 'provas_etapas'
  | 'gabarito_resultado';

export type ConcursoChangeType =
  | 'novo'
  | 'fase_alterada'
  | 'edital_atualizado'
  | 'nova_noticia';

export interface ConcursoNewsLink {
  title: string;
  url: string;
  source: string;
  dateLabel: string;
  categoryLabel?: string;
}

export interface ConcursoItem {
  id: string;
  orgao: string;
  title: string;
  uf: string;
  regionLabel: string;
  vagas: string;
  salario: string;
  cargosResumo: string;
  escolaridade: string;
  banca: string;
  inscricoesAte: string;
  phase: ConcursoPhase;
  phaseLabel: string;
  phaseStep: number;
  phaseDetail: string;
  editalUrl: string;
  editalLabel: string;
  newsLinks: ConcursoNewsLink[];
  source: string;
  updatedAt: string;
  statusChange: 'novo' | 'fase_alterada' | 'edital_atualizado' | 'estavel';
  changeSummary: string;
  signature: string;
}

export interface ConcursoDetectionChange {
  id: string;
  concursoId: string;
  orgao: string;
  title: string;
  type: ConcursoChangeType;
  previousPhase?: ConcursoPhase;
  previousPhaseLabel?: string;
  newPhase: ConcursoPhase;
  newPhaseLabel: string;
  message: string;
  detectedAt: string;
  editalUrl?: string;
}

export interface ConcursosResponse {
  items: ConcursoItem[];
  updatedAt: string;
  nextAutoCheckAt: string;
  autoRefreshIntervalMs: number;
  sources: string[];
  cached: boolean;
  phaseCounts: Record<ConcursoPhase, number>;
  recentChanges: ConcursoDetectionChange[];
  changesDetectedNow: number;
  error?: string;
}

const PCI_CONCURSOS_URL = 'https://www.pciconcursos.com.br/concursos/';
const AUTO_REFRESH_TTL_MS = 5 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 20 * 1000;
const DETAIL_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_ITEMS = 200;
const MAX_PARSE_ITEMS = 300;
const MAX_DETAIL_ENRICH = 12;

export const PHASE_META: Record<
  ConcursoPhase,
  { label: string; step: number }
> = {
  previsto_autorizado: { label: 'Previsto / Autorizado', step: 1 },
  edital_publicado: { label: 'Edital Publicado', step: 2 },
  inscricoes_abertas: { label: 'Inscrições Abertas', step: 3 },
  retificado_prorrogado: { label: 'Retificado / Prorrogado', step: 3 },
  provas_etapas: { label: 'Provas / Em Andamento', step: 4 },
  gabarito_resultado: { label: 'Gabarito / Resultado', step: 5 },
};

const UF_LABELS: Record<string, string> = {
  NACIONAL: 'Nacional',
  AC: 'Acre',
  AL: 'Alagoas',
  AP: 'Amapá',
  AM: 'Amazonas',
  BA: 'Bahia',
  CE: 'Ceará',
  DF: 'Distrito Federal',
  ES: 'Espírito Santo',
  GO: 'Goiás',
  MA: 'Maranhão',
  MT: 'Mato Grosso',
  MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais',
  PA: 'Pará',
  PB: 'Paraíba',
  PR: 'Paraná',
  PE: 'Pernambuco',
  PI: 'Piauí',
  RJ: 'Rio de Janeiro',
  RN: 'Rio Grande do Norte',
  RS: 'Rio Grande do Sul',
  RO: 'Rondônia',
  RR: 'Roraima',
  SC: 'Santa Catarina',
  SP: 'São Paulo',
  SE: 'Sergipe',
  TO: 'Tocantins',
};

const KNOWN_BANCAS: Array<{ pattern: RegExp; name: string }> = [
  { pattern: /\bcebraspe\b|\bcespe\b/i, name: 'Cebraspe' },
  { pattern: /\bfgv\b|fundacao getulio vargas/i, name: 'FGV' },
  { pattern: /\bfcc\b|fundacao carlos chagas/i, name: 'FCC' },
  { pattern: /\bvunesp\b/i, name: 'Vunesp' },
  { pattern: /\bibfc\b/i, name: 'IBFC' },
  { pattern: /\bidecan\b/i, name: 'IDECAN' },
  { pattern: /\bquadrix\b/i, name: 'Instituto Quadrix' },
  { pattern: /\biades\b/i, name: 'IADES' },
  { pattern: /\bfundatec\b/i, name: 'Fundatec' },
  { pattern: /\binstituto aocp\b|\baocp\b/i, name: 'Instituto AOCP' },
  { pattern: /\binstituto consulplan\b|\bconsulplan\b/i, name: 'Consulplan' },
  { pattern: /\bcesgranrio\b/i, name: 'Cesgranrio' },
  { pattern: /\binstituto avalia\b/i, name: 'Instituto Avalia' },
  { pattern: /\bselecon\b/i, name: 'Instituto Selecon' },
  { pattern: /\bfepese\b/i, name: 'FEPESE' },
  { pattern: /\bfauel\b/i, name: 'FAUEL' },
  { pattern: /\bibam\b/i, name: 'IBAM' },
  { pattern: /\bvun\b|\binstituto mais\b/i, name: 'Instituto Mais' },
  { pattern: /\binstituto access\b/i, name: 'Instituto Access' },
  { pattern: /\bobjetiva concursos\b/i, name: 'Objetiva Concursos' },
  { pattern: /\blegalle\b/i, name: 'Legalle Concursos' },
  { pattern: /\bnosr?um\b|\binstituto ind[eê]p/i, name: 'Instituto Indec' },
  { pattern: /\bfadesp\b/i, name: 'FADESP' },
  { pattern: /\bfundep\b/i, name: 'FUNDEP' },
  { pattern: /\bfunrio\b/i, name: 'Funrio' },
];

const STOPWORDS = new Set([
  'abre',
  'abertura',
  'edital',
  'concurso',
  'concursos',
  'publico',
  'publica',
  'processo',
  'seletivo',
  'simplificado',
  'com',
  'para',
  'vagas',
  'vaga',
  'salarios',
  'salario',
  'ate',
  'novo',
  'nova',
  'nacional',
  'estado',
  'prefeitura',
  'municipal',
  'camara',
  'instituto',
  'federal',
  'fundacao',
  'secretaria',
  'governo',
  'dos',
  'das',
  'nos',
  'nas',
  'por',
  'que',
  'em',
  'de',
  'do',
  'da',
]);

interface SnapshotState {
  data: ConcursosResponse;
  storedAt: number;
  signatures: Map<
    string,
    {
      phase: ConcursoPhase;
      phaseLabel: string;
      signature: string;
      orgao: string;
      title: string;
    }
  >;
  recentChanges: ConcursoDetectionChange[];
}

interface DetailEnrichment {
  banca?: string;
  editalUrl?: string;
  editalLabel?: string;
  provaData?: string;
  summary?: string;
  fetchedAt: number;
}

let snapshotState: SnapshotState | null = null;
const detailCache = new Map<string, DetailEnrichment>();

function parseBrDateMs(brDate: string): number | null {
  const m = String(brDate || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const ms = Date.UTC(yyyy, mm - 1, dd, 23, 59, 59);
  return Number.isFinite(ms) ? ms : null;
}

function extractAllBrDatesMs(text: string): number[] {
  const out: number[] = [];
  for (const m of String(text || '').matchAll(/\b\d{2}\/\d{2}\/\d{4}\b/g)) {
    const ms = parseBrDateMs(m[0]);
    if (ms !== null) out.push(ms);
  }
  return out;
}

function todayMidnightUtcMs(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0);
}

export function detectBancaFromText(text: string): string {
  const normalized = normalizeNewsKey(text);
  for (const entry of KNOWN_BANCAS) {
    if (entry.pattern.test(normalized)) return entry.name;
  }
  return '';
}

export function makeConcursoId(orgao: string, uf: string, fallbackTitle = ''): string {
  const baseSource = cleanPlainText(orgao) || cleanPlainText(fallbackTitle);
  const slug = normalizeNewsKey(baseSource)
    .split(' ')
    .filter((w) => w && !['de', 'do', 'da', 'dos', 'das', 'e', 'em'].includes(w))
    .slice(0, 7)
    .join('-');
  const ufPart = normalizeNewsKey(uf || 'nacional').replace(/\s+/g, '-') || 'nacional';
  const key = `${ufPart}-${slug || 'certame'}`.slice(0, 72);
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return `conc_${hash.toString(36)}_${key.slice(0, 36)}`;
}

export function detectConcursoPhase(input: {
  title: string;
  inscricoesAte?: string;
  summary?: string;
  now?: Date;
}): {
  phase: ConcursoPhase;
  phaseLabel: string;
  phaseStep: number;
  phaseDetail: string;
} {
  const now = input.now || new Date();
  const titleNorm = normalizeNewsKey(input.title || '');
  const inscNorm = normalizeNewsKey(input.inscricoesAte || '');
  const fullNorm = `${titleNorm} ${normalizeNewsKey(input.summary || '')} ${inscNorm}`;

  // 1. Gabarito, recursos, resultado final ou homologação
  if (
    /\b(gabarito|recursos?\b|resultado\s+(preliminar|final)|homologac\w*|classificac\w*\s+final|aprovados)\b/.test(
      fullNorm
    )
  ) {
    return {
      phase: 'gabarito_resultado',
      phaseLabel: PHASE_META.gabarito_resultado.label,
      phaseStep: PHASE_META.gabarito_resultado.step,
      phaseDetail:
        'Etapa de gabarito, recursos ou divulgação de resultados/homologação. Confira os documentos oficiais.',
    };
  }

  // 2. Retificação, prorrogação, reabertura ou suspensão
  if (
    /\b(prorrogad\w*|prorroga\w*|retificad\w*|retifica\w*|reabre|reabert\w*|suspens\w*|suspende\w*|adiad\w*|retoma\w*)\b/.test(
      `${titleNorm} ${inscNorm}`
    )
  ) {
    const prazo = cleanPlainText(input.inscricoesAte || '');
    return {
      phase: 'retificado_prorrogado',
      phaseLabel: PHASE_META.retificado_prorrogado.label,
      phaseStep: PHASE_META.retificado_prorrogado.step,
      phaseDetail: prazo
        ? `Edital com alteração/prorrogação detectada (${prazo}). Verifique o documento retificador.`
        : 'Edital sofreu retificação, reabertura ou alteração de cronograma.',
    };
  }

  // 3. Previsto, autorizado, comissão formada ou banca definida
  if (
    /\b(previst\w*|preve\b|autoriz\w*|comissao\s+(formada|organizadora)|banca\s+(definida|escolhida|contratada)|solicita\w*\s+concurso|anuncia\w*\s+novo|edital\s+iminente)\b/.test(
      fullNorm
    ) &&
    !/\bedital\s+publicado\b|\babre\s+(concurso|processo|inscric)/.test(titleNorm)
  ) {
    return {
      phase: 'previsto_autorizado',
      phaseLabel: PHASE_META.previsto_autorizado.label,
      phaseStep: PHASE_META.previsto_autorizado.step,
      phaseDetail:
        'Seleção autorizada ou em preparação (banca/comissão), aguardando a publicação oficial do edital.',
    };
  }

  // 4. Provas / convocações explícitas
  if (
    /\b(locais?\s+de\s+prova|convocac\w*\s+para\s+prova|cartao\s+de\s+confirmacao|aplicacao\s+das\s+provas|etapa\s+de\s+taf)\b/.test(
      fullNorm
    )
  ) {
    return {
      phase: 'provas_etapas',
      phaseLabel: PHASE_META.provas_etapas.label,
      phaseStep: PHASE_META.provas_etapas.step,
      phaseDetail:
        'Concurso em etapa de provas, convocações ou avaliações práticas.',
    };
  }

  // 5. Datas de inscrição no campo inscricoesAte
  const dates = extractAllBrDatesMs(input.inscricoesAte || '');
  const todayStart = todayMidnightUtcMs(now);
  if (dates.length >= 2) {
    const [startMs, endMs] = dates;
    if (todayStart < startMs - 86400000) {
      return {
        phase: 'edital_publicado',
        phaseLabel: PHASE_META.edital_publicado.label,
        phaseStep: PHASE_META.edital_publicado.step,
        phaseDetail: `Edital publicado. Período de inscrições previsto para ${cleanPlainText(
          input.inscricoesAte || ''
        )}.`,
      };
    }
    if (todayStart <= endMs) {
      return {
        phase: 'inscricoes_abertas',
        phaseLabel: PHASE_META.inscricoes_abertas.label,
        phaseStep: PHASE_META.inscricoes_abertas.step,
        phaseDetail: `Inscrições abertas no período de ${cleanPlainText(
          input.inscricoesAte || ''
        )}.`,
      };
    }
    return {
      phase: 'provas_etapas',
      phaseLabel: PHASE_META.provas_etapas.label,
      phaseStep: PHASE_META.provas_etapas.step,
      phaseDetail: `Prazo de inscrições encerrado em ${cleanPlainText(
        input.inscricoesAte || ''
      )}. Acompanhe próximas convocações e provas.`,
    };
  }

  if (dates.length === 1) {
    const deadlineMs = dates[0];
    if (todayStart <= deadlineMs) {
      return {
        phase: 'inscricoes_abertas',
        phaseLabel: PHASE_META.inscricoes_abertas.label,
        phaseStep: PHASE_META.inscricoes_abertas.step,
        phaseDetail: `Inscrições abertas até ${cleanPlainText(
          input.inscricoesAte || ''
        )}. Confira os requisitos no edital.`,
      };
    }
    return {
      phase: 'provas_etapas',
      phaseLabel: PHASE_META.provas_etapas.label,
      phaseStep: PHASE_META.provas_etapas.step,
      phaseDetail: `Inscrições encerradas (${cleanPlainText(
        input.inscricoesAte || ''
      )}). Concurso em andamento para provas e etapas.`,
    };
  }

  // 6. Texto sem data específica
  if (/\b(edital\s+publicado|divulga\s+edital|lanca\s+edital)\b/.test(fullNorm)) {
    return {
      phase: 'edital_publicado',
      phaseLabel: PHASE_META.edital_publicado.label,
      phaseStep: PHASE_META.edital_publicado.step,
      phaseDetail: 'Edital divulgado oficialmente. Verifique a data de abertura das inscrições.',
    };
  }

  return {
    phase: 'inscricoes_abertas',
    phaseLabel: PHASE_META.inscricoes_abertas.label,
    phaseStep: PHASE_META.inscricoes_abertas.step,
    phaseDetail: 'Seleção divulgada com edital ativo. Consulte o prazo completo no edital.',
  };
}

function parseCdDetails(cdHtml: string): {
  vagas: string;
  salario: string;
  cargosResumo: string;
  escolaridade: string;
} {
  const parts = String(cdHtml || '')
    .split(/<br\s*\/?>/i)
    .map((chunk) => cleanPlainText(chunk))
    .filter(Boolean);

  const line0 = parts[0] || '';
  const line1 = parts[1] || 'Vários cargos';
  const line2 = parts[2] || 'Consultar edital';

  let vagas = 'Ver edital';
  let salario = 'Conforme edital';

  const vagasMatch = line0.match(/(\d[\d.]*\s+vagas?(?:\s*\+\s*CR)?|\d+\s+vaga|cadastro\s+de?\s*reserva)/i);
  if (vagasMatch) {
    vagas = vagasMatch[1].replace(/\s+/g, ' ').trim();
  }

  const salMatch = line0.match(/(?:até\s*)?(R\$\s*[\d.,]+)/i);
  if (salMatch) {
    salario = /até/i.test(line0) ? `Até ${salMatch[1]}` : salMatch[1];
  } else if (!vagasMatch && line0) {
    vagas = line0;
  }

  return {
    vagas,
    salario,
    cargosResumo: line1,
    escolaridade: line2,
  };
}

function buildSignature(item: {
  phase: ConcursoPhase;
  inscricoesAte: string;
  vagas: string;
  salario: string;
  editalUrl: string;
  newsLinks: ConcursoNewsLink[];
}): string {
  const raw = [
    item.phase,
    item.inscricoesAte,
    item.vagas,
    item.salario,
    item.editalUrl,
    item.newsLinks.map((n) => n.url).slice(0, 5).join(','),
  ].join('|');
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 33 + raw.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

export function parsePciConcursosHtml(
  html: string,
  now = new Date()
): ConcursoItem[] {
  const raw = String(html || '');
  if (!raw) return [];

  // Map offsets of region headers <div id="UF" class="ua">
  const ufMarkers: Array<{ index: number; uf: string }> = [];
  for (const m of raw.matchAll(/<div\s+id="([A-Z]{2}|NACIONAL)"\s+class="ua"/gi)) {
    ufMarkers.push({ index: m.index ?? 0, uf: m[1].toUpperCase() });
  }

  const getUfAt = (pos: number): string => {
    let uf = 'NACIONAL';
    for (const marker of ufMarkers) {
      if (marker.index <= pos) uf = marker.uf;
      else break;
    }
    return uf;
  };

  const items: ConcursoItem[] = [];
  const seenIds = new Set<string>();
  const caRegex =
    /<div\s+class="ca">\s*<a[^>]+href="([^"]+)"(?:\s+title="([^"]*)")?[^>]*>([\s\S]*?)<\/a>[\s\S]*?<div\s+class="cc">([\s\S]*?)<\/div>\s*<div\s+class="cd">([\s\S]*?)<\/div>\s*<div\s+class="ce">([\s\S]*?)<\/div>/gi;

  for (const m of raw.matchAll(caRegex)) {
    const pos = m.index ?? 0;
    const rawUrl = m[1];
    const titleAttr = cleanPlainText(m[2] || '');
    const orgao = cleanPlainText(m[3] || '');
    const ccUf = cleanPlainText(m[4] || '').toUpperCase();
    const cdDetails = parseCdDetails(m[5] || '');
    const inscricoesAte = cleanPlainText(m[6] || '') || 'Consultar edital';

    const pageUrl = sanitizeExternalUrl(rawUrl);
    if (!pageUrl || !orgao) continue;

    const uf = /^[A-Z]{2}$/.test(ccUf) ? ccUf : getUfAt(pos);
    const title = titleAttr && titleAttr.length >= 10 ? titleAttr : `${orgao} — ${cdDetails.cargosResumo}`;
    const id = makeConcursoId(orgao, uf, title);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const phaseInfo = detectConcursoPhase({
      title,
      inscricoesAte,
      summary: `${cdDetails.vagas} ${cdDetails.cargosResumo}`,
      now,
    });

    const banca = detectBancaFromText(`${title} ${orgao}`) || 'Ver no edital';
    const editalUrl = pageUrl.includes('pciconcursos.com.br/noticias/')
      ? `${pageUrl.split('#')[0]}#links`
      : pageUrl;

    const newsLinks: ConcursoNewsLink[] = [
      {
        title,
        url: pageUrl,
        source: 'PCI Concursos',
        dateLabel: inscricoesAte,
        categoryLabel: phaseInfo.phaseLabel,
      },
    ];

    const updatedAt = now.toISOString();
    const signature = buildSignature({
      phase: phaseInfo.phase,
      inscricoesAte,
      vagas: cdDetails.vagas,
      salario: cdDetails.salario,
      editalUrl,
      newsLinks,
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
      editalLabel: 'Acessar Edital e Anexos',
      newsLinks,
      source: 'PCI Concursos',
      updatedAt,
      statusChange: 'estavel',
      changeSummary: '',
      signature,
    });

    if (items.length >= MAX_PARSE_ITEMS) break;
  }

  return items;
}

export function isPciDetailUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'www.pciconcursos.com.br' &&
      parsed.pathname.startsWith('/noticias/')
    );
  } catch {
    return false;
  }
}

export function parsePciDetailHtml(html: string, baseUrl: string): DetailEnrichment {
  const raw = String(html || '');
  const nowMs = Date.now();
  const result: DetailEnrichment = { fetchedAt: nowMs };

  const provaLinkMatch = raw.match(
    /href="https:\/\/www\.pciconcursos\.com\.br\/provas\/([^"/#?]+)"/i
  );
  if (provaLinkMatch) {
    const slug = cleanPlainText(provaLinkMatch[1]).replace(/-/g, ' ');
    const detected = detectBancaFromText(slug) || slug.replace(/\b\w/g, (c) => c.toUpperCase());
    if (detected) result.banca = detected;
  }

  // Look for direct PDF or official external edital links (outside pci captcha placeholder)
  const directLinks = [...raw.matchAll(/<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  for (const m of directLinks) {
    const candidate = sanitizeExternalUrl(m[1]);
    const label = cleanPlainText(m[2] || '').toLowerCase();
    if (!candidate) continue;
    if (
      /\.pdf(?:$|\?)/i.test(candidate) ||
      (/\bedital\b/.test(label) && !candidate.includes('pciconcursos.com.br/noticias/'))
    ) {
      result.editalUrl = candidate;
      result.editalLabel = /\.pdf/i.test(candidate) ? 'Abrir Edital (PDF)' : 'Acessar Edital Oficial';
      break;
    }
  }

  if (!result.editalUrl && isPciDetailUrl(baseUrl)) {
    const hasLinksBox = /id="links"/i.test(raw);
    result.editalUrl = hasLinksBox ? `${baseUrl.split('#')[0]}#links` : baseUrl;
    result.editalLabel = 'Acessar Edital e Anexos';
  }

  const articleText = cleanPlainText(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  );

  if (!result.banca) {
    const banca = detectBancaFromText(articleText.slice(0, 5000));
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

function extractSignificantTokens(text: string): string[] {
  return normalizeNewsKey(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function matchNewsToConcurso(news: ConcursoNewsItem, concurso: ConcursoItem): boolean {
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

function inferOrgaoFromNewsTitle(title: string): string {
  const clean = cleanPlainText(title);
  const split = clean.split(
    /\s+(?:abre|divulga|lanca|lança|publica|autoriza|prorroga|retifica|suspende|reabre|confirma|define|anuncia|homologa)\b/i
  );
  const candidate = (split[0] || '').trim();
  if (candidate.length >= 3 && candidate.length <= 70) return candidate;
  return clean.split(/[:\-–—]/)[0].trim().slice(0, 70) || 'Concurso Público';
}

function inferUfFromText(text: string): string {
  const m = String(text || '').match(/\b(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/);
  if (m && UF_LABELS[m[1]]) return m[1];
  return 'NACIONAL';
}

function extractVagasSalarioFromText(text: string): { vagas: string; salario: string } {
  const clean = cleanPlainText(text);
  const vagasMatch = clean.match(/(\d[\d.]*\s+vagas?)/i);
  const salMatch = clean.match(/(?:até\s*)?(R\$\s*[\d.,]+)/i);
  return {
    vagas: vagasMatch ? vagasMatch[1] : 'Consultar notícia/edital',
    salario: salMatch ? (/\baté\b/i.test(clean) ? `Até ${salMatch[1]}` : salMatch[1]) : 'Conforme edital',
  };
}

export function mergeNewsIntoConcursos(
  baseItems: ConcursoItem[],
  newsItems: ConcursoNewsItem[],
  now = new Date()
): ConcursoItem[] {
  const items = baseItems.map((item) => ({
    ...item,
    newsLinks: [...item.newsLinks],
  }));

  const unmatchedNews: ConcursoNewsItem[] = [];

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
          categoryLabel: news.categoryLabel,
        });
      }

      // Se a notícia mais recente indica retificação, prorrogação, gabarito ou resultado, refina a fase
      const newsPhase = detectConcursoPhase({
        title: news.title,
        summary: news.summary,
        inscricoesAte: conc.inscricoesAte,
        now,
      });
      if (
        newsPhase.phase === 'retificado_prorrogado' ||
        newsPhase.phase === 'gabarito_resultado'
      ) {
        conc.phase = newsPhase.phase;
        conc.phaseLabel = newsPhase.phaseLabel;
        conc.phaseStep = newsPhase.phaseStep;
        conc.phaseDetail = `${newsPhase.phaseDetail} (${news.title})`;
      }
      if (conc.banca === 'Ver no edital') {
        const b = detectBancaFromText(`${news.title} ${news.summary}`);
        if (b) conc.banca = b;
      }
    }

    if (!matched) unmatchedNews.push(news);
  }

  // Adiciona certames previstos/autorizados/resultados relevantes das notícias que ainda não estão no /concursos/
  const existingIds = new Set(items.map((x) => x.id));
  for (const news of unmatchedNews.slice(0, 28)) {
    const url = sanitizeExternalUrl(news.url);
    if (!url) continue;
    const normTitle = normalizeNewsKey(news.title);
    if (
      /^(concursos?\s+publicos?\s+\d|confira\b|veja\b|\d+\s+(editais|concursos)\b|selecoes\s+abertas)/.test(
        normTitle
      )
    ) {
      continue;
    }
    const phaseInfo = detectConcursoPhase({
      title: news.title,
      summary: news.summary,
      now,
    });
    if (
      ![
        'previsto_autorizado',
        'edital_publicado',
        'retificado_prorrogado',
        'gabarito_resultado',
        'inscricoes_abertas',
      ].includes(phaseInfo.phase)
    ) {
      continue;
    }

    const orgao = inferOrgaoFromNewsTitle(news.title);
    const uf = inferUfFromText(`${news.title} ${news.summary}`);
    const id = makeConcursoId(orgao, uf, news.title);
    if (existingIds.has(id)) continue;
    existingIds.add(id);

    const vs = extractVagasSalarioFromText(`${news.title} ${news.summary}`);
    const banca = detectBancaFromText(`${news.title} ${news.summary}`) || 'A definir / Ver notícia';
    const editalUrl = url.includes('pciconcursos.com.br/noticias/')
      ? `${url.split('#')[0]}#links`
      : url;

    const conc: ConcursoItem = {
      id,
      orgao,
      title: news.title,
      uf,
      regionLabel: UF_LABELS[uf] || uf,
      vagas: vs.vagas,
      salario: vs.salario,
      cargosResumo: news.summary.slice(0, 120) || 'Consulte os cargos previstos na notícia',
      escolaridade: 'Consultar edital',
      banca,
      inscricoesAte:
        phaseInfo.phase === 'previsto_autorizado'
          ? 'Aguardando edital'
          : news.dateLabel || 'Consultar notícia',
      phase: phaseInfo.phase,
      phaseLabel: phaseInfo.phaseLabel,
      phaseStep: phaseInfo.phaseStep,
      phaseDetail: phaseInfo.phaseDetail,
      editalUrl,
      editalLabel:
        phaseInfo.phase === 'previsto_autorizado'
          ? 'Acompanhar anúncio / página oficial'
          : 'Acessar Edital / Publicação',
      newsLinks: [
        {
          title: news.title,
          url,
          source: news.source,
          dateLabel: news.dateLabel,
          categoryLabel: news.categoryLabel,
        },
      ],
      source: news.source,
      updatedAt: news.publishedAt || now.toISOString(),
      statusChange: 'estavel',
      changeSummary: '',
      signature: '',
    };
    conc.signature = buildSignature(conc);
    items.push(conc);
  }

  return items.map((item) => ({
    ...item,
    newsLinks: item.newsLinks.slice(0, 6),
    signature: buildSignature(item),
  }));
}

export function detectConcursoChanges(
  previousSignatures: Map<
    string,
    {
      phase: ConcursoPhase;
      phaseLabel: string;
      signature: string;
      orgao: string;
      title: string;
    }
  > | null,
  nextItems: ConcursoItem[],
  detectedAt: string
): {
  itemsWithStatus: ConcursoItem[];
  changes: ConcursoDetectionChange[];
} {
  if (!previousSignatures || previousSignatures.size === 0) {
    return {
      itemsWithStatus: nextItems.map((it) => ({
        ...it,
        statusChange: 'estavel',
        changeSummary: '',
      })),
      changes: [],
    };
  }

  const changes: ConcursoDetectionChange[] = [];
  const itemsWithStatus = nextItems.map((it) => {
    const prev = previousSignatures.get(it.id);
    if (!prev) {
      const msg = `Novo concurso detectado em fase "${it.phaseLabel}".`;
      changes.push({
        id: `chg_${it.id}_${Date.parse(detectedAt) || Date.now()}`,
        concursoId: it.id,
        orgao: it.orgao,
        title: it.title,
        type: 'novo',
        newPhase: it.phase,
        newPhaseLabel: it.phaseLabel,
        message: msg,
        detectedAt,
        editalUrl: it.editalUrl,
      });
      return { ...it, statusChange: 'novo' as const, changeSummary: msg };
    }

    if (prev.phase !== it.phase) {
      const msg = `Mudança de fase: ${prev.phaseLabel} → ${it.phaseLabel}.`;
      changes.push({
        id: `chg_${it.id}_${Date.parse(detectedAt) || Date.now()}`,
        concursoId: it.id,
        orgao: it.orgao,
        title: it.title,
        type: 'fase_alterada',
        previousPhase: prev.phase,
        previousPhaseLabel: prev.phaseLabel,
        newPhase: it.phase,
        newPhaseLabel: it.phaseLabel,
        message: msg,
        detectedAt,
        editalUrl: it.editalUrl,
      });
      return { ...it, statusChange: 'fase_alterada' as const, changeSummary: msg };
    }

    if (prev.signature !== it.signature) {
      const msg = 'Edital, prazo ou notícias relacionadas atualizadas.';
      changes.push({
        id: `chg_${it.id}_${Date.parse(detectedAt) || Date.now()}`,
        concursoId: it.id,
        orgao: it.orgao,
        title: it.title,
        type: 'edital_atualizado',
        newPhase: it.phase,
        newPhaseLabel: it.phaseLabel,
        message: msg,
        detectedAt,
        editalUrl: it.editalUrl,
      });
      return { ...it, statusChange: 'edital_atualizado' as const, changeSummary: msg };
    }

    return { ...it, statusChange: 'estavel' as const, changeSummary: '' };
  });

  return { itemsWithStatus, changes };
}

function countByPhase(items: ConcursoItem[]): Record<ConcursoPhase, number> {
  const counts: Record<ConcursoPhase, number> = {
    previsto_autorizado: 0,
    edital_publicado: 0,
    inscricoes_abertas: 0,
    retificado_prorrogado: 0,
    provas_etapas: 0,
    gabarito_resultado: 0,
  };
  for (const item of items) {
    counts[item.phase] = (counts[item.phase] || 0) + 1;
  }
  return counts;
}

async function fetchHtmlWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  timeoutMs = 8000
): Promise<string> {
  const resp = await fetchFn(url, {
    headers: {
      'User-Agent': 'SimulaConcurso/1.0 (+https://simulaconcurso.vercel.app)',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao consultar ${url}`);
  }
  return resp.text();
}

async function enrichConcursosFromDetails(
  items: ConcursoItem[],
  fetchFn: typeof fetch
): Promise<ConcursoItem[]> {
  const nowMs = Date.now();
  const candidates = items
    .filter((it) => it.newsLinks[0] && isPciDetailUrl(it.newsLinks[0].url))
    .slice(0, MAX_DETAIL_ENRICH);

  const toFetch: Array<{ item: ConcursoItem; url: string }> = [];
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

function applyEnrichment(item: ConcursoItem, info: DetailEnrichment): void {
  if (info.banca && (item.banca === 'Ver no edital' || item.banca === 'A definir / Ver notícia')) {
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

export async function fetchConcursosAbertos(options?: {
  forceRefresh?: boolean;
  fetchFn?: typeof fetch;
  now?: Date;
  skipDetailEnrich?: boolean;
}): Promise<ConcursosResponse> {
  const now = options?.now || new Date();
  const nowMs = now.getTime();
  const forceRefresh = Boolean(options?.forceRefresh);

  if (
    snapshotState &&
    (!forceRefresh || nowMs - snapshotState.storedAt < REFRESH_COOLDOWN_MS) &&
    nowMs - snapshotState.storedAt < AUTO_REFRESH_TTL_MS
  ) {
    return {
      ...snapshotState.data,
      cached: true,
    };
  }

  const fetchFn = options?.fetchFn || fetch;

  const [pciConcursosRes, newsRes] = await Promise.allSettled([
    fetchHtmlWithTimeout(fetchFn, PCI_CONCURSOS_URL, 9000),
    fetchConcursoNews({ forceRefresh, fetchFn }),
  ]);

  let baseItems: ConcursoItem[] = [];
  if (pciConcursosRes.status === 'fulfilled') {
    baseItems = parsePciConcursosHtml(pciConcursosRes.value, now);
  }

  if (baseItems.length > 0 && !options?.skipDetailEnrich) {
    await enrichConcursosFromDetails(baseItems, fetchFn);
  }

  const newsItems =
    newsRes.status === 'fulfilled' && Array.isArray(newsRes.value.items)
      ? newsRes.value.items
      : [];

  const sortedAll = mergeNewsIntoConcursos(baseItems, newsItems, now).sort((a, b) => {
    const rank = (p: ConcursoPhase): number => {
      if (p === 'retificado_prorrogado') return 1;
      if (p === 'inscricoes_abertas') return 2;
      if (p === 'edital_publicado') return 3;
      if (p === 'previsto_autorizado') return 4;
      if (p === 'provas_etapas') return 5;
      return 6;
    };
    const diff = rank(a.phase) - rank(b.phase);
    if (diff !== 0) return diff;
    return (a.uf === 'NACIONAL' ? 0 : 1) - (b.uf === 'NACIONAL' ? 0 : 1);
  });

  // Garante representação de todas as fases sem deixar uma única fase preencher todo o limite
  const nonOpen = sortedAll.filter((x) => x.phase !== 'inscricoes_abertas');
  const openOnly = sortedAll.filter((x) => x.phase === 'inscricoes_abertas');
  const openCap = Math.max(80, MAX_ITEMS - nonOpen.length);
  const mergedItems = [...openOnly.slice(0, openCap), ...nonOpen]
    .sort((a, b) => {
      const rank = (p: ConcursoPhase): number => {
        if (p === 'inscricoes_abertas') return 1;
        if (p === 'retificado_prorrogado') return 2;
        if (p === 'edital_publicado') return 3;
        if (p === 'previsto_autorizado') return 4;
        if (p === 'provas_etapas') return 5;
        return 6;
      };
      const diff = rank(a.phase) - rank(b.phase);
      if (diff !== 0) return diff;
      return (a.uf === 'NACIONAL' ? 0 : 1) - (b.uf === 'NACIONAL' ? 0 : 1);
    })
    .slice(0, MAX_ITEMS);

  const updatedAt = now.toISOString();
  const { itemsWithStatus, changes } = detectConcursoChanges(
    snapshotState ? snapshotState.signatures : null,
    mergedItems,
    updatedAt
  );

  const prevChanges = snapshotState ? snapshotState.recentChanges : [];
  const recentChanges = [...changes, ...prevChanges].slice(0, 30);

  const sourcesSet = new Set<string>();
  for (const item of itemsWithStatus) {
    if (item.source) sourcesSet.add(item.source);
    for (const nl of item.newsLinks) {
      if (nl.source) sourcesSet.add(nl.source);
    }
  }

  const response: ConcursosResponse = {
    items: itemsWithStatus,
    updatedAt,
    nextAutoCheckAt: new Date(nowMs + AUTO_REFRESH_TTL_MS).toISOString(),
    autoRefreshIntervalMs: AUTO_REFRESH_TTL_MS,
    sources: [...sourcesSet],
    cached: false,
    phaseCounts: countByPhase(itemsWithStatus),
    recentChanges,
    changesDetectedNow: changes.length,
    ...(itemsWithStatus.length === 0
      ? {
          error:
            'Não foi possível consultar a lista de concursos abertos agora. Tente atualizar novamente em instantes.',
        }
      : {}),
  };

  if (itemsWithStatus.length > 0) {
    const nextSignatures = new Map<
      string,
      {
        phase: ConcursoPhase;
        phaseLabel: string;
        signature: string;
        orgao: string;
        title: string;
      }
    >();
    for (const item of itemsWithStatus) {
      nextSignatures.set(item.id, {
        phase: item.phase,
        phaseLabel: item.phaseLabel,
        signature: item.signature,
        orgao: item.orgao,
        title: item.title,
      });
    }
    snapshotState = {
      data: response,
      storedAt: nowMs,
      signatures: nextSignatures,
      recentChanges,
    };
  }

  return response;
}

let watcherTimer: ReturnType<typeof setInterval> | null = null;

export function startConcursosAutoDetector(): void {
  if (watcherTimer) return;
  // Warm up snapshot once on boot, then refresh periodically in background
  void fetchConcursosAbertos({ forceRefresh: false }).catch(() => {});
  watcherTimer = setInterval(() => {
    void fetchConcursosAbertos({ forceRefresh: true }).catch(() => {});
  }, AUTO_REFRESH_TTL_MS);
  if (typeof watcherTimer.unref === 'function') {
    watcherTimer.unref();
  }
}

export function _resetConcursosCacheForTests(): void {
  snapshotState = null;
  detailCache.clear();
}

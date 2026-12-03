export type NewsCategory =
  | 'edital_aberto'
  | 'autorizado_previsto'
  | 'prorrogado_retificado'
  | 'concursos_gerais';

export interface ConcursoNewsItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  publishedAt: string;
  dateLabel: string;
  category: NewsCategory;
  categoryLabel: string;
}

export interface ConcursoNewsResponse {
  items: ConcursoNewsItem[];
  updatedAt: string;
  sources: string[];
  cached: boolean;
  error?: string;
}

const PCI_NOTICIAS_URL = 'https://www.pciconcursos.com.br/noticias/';
const BING_RSS_URL =
  'https://www.bing.com/news/search?q=concurso+p%C3%BAblico+edital&format=rss&mkt=pt-BR';

const CACHE_TTL_MS = 10 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 30 * 1000;

let memoryCache: {
  data: ConcursoNewsResponse;
  storedAt: number;
} | null = null;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  ordm: 'º',
  ordf: 'ª',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  eacute: 'é',
  ecirc: 'ê',
  iacute: 'í',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  uacute: 'ú',
  uuml: 'ü',
  ccedil: 'ç',
  Aacute: 'Á',
  Agrave: 'À',
  Acirc: 'Â',
  Atilde: 'Ã',
  Eacute: 'É',
  Ecirc: 'Ê',
  Iacute: 'Í',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Uacute: 'Ú',
  Ccedil: 'Ç',
};

export function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name] ?? full);
}

export function cleanPlainText(input: string): string {
  const decoded = decodeHtmlEntities(input);
  return decoded
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeExternalUrl(rawUrl: string): string {
  const trimmed = decodeHtmlEntities(String(rawUrl || '')).trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (
      parsed.hostname.endsWith('bing.com') &&
      parsed.pathname.includes('apiclick.aspx')
    ) {
      const inner = parsed.searchParams.get('url');
      if (inner) {
        const innerParsed = new URL(inner);
        if (innerParsed.protocol === 'http:' || innerParsed.protocol === 'https:') {
          return innerParsed.toString();
        }
      }
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function normalizeNewsKey(title: string): string {
  return cleanPlainText(title)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyNews(title: string, summary = ''): {
  category: NewsCategory;
  categoryLabel: string;
} {
  const text = normalizeNewsKey(`${title} ${summary}`);
  if (
    /\b(prorroga\w*|retifica\w*|suspens\w*|reabre|reabertura|retoma\w*|adia\w*)\b/.test(
      text
    )
  ) {
    return {
      category: 'prorrogado_retificado',
      categoryLabel: 'Prorrogado / Retificado',
    };
  }
  if (
    /\b(previst\w*|autorizad\w*|comissao formada|banca definida|banca escolhida|solicita\w*|anuncia\w* novo)\b/.test(
      text
    )
  ) {
    return {
      category: 'autorizado_previsto',
      categoryLabel: 'Previsto / Autorizado',
    };
  }
  if (
    /\b(edital|abert\w*|inscric\w*|vaga|vagas|processo seletivo|abre concurso|selecao|salarios? de ate)\b/.test(
      text
    )
  ) {
    return {
      category: 'edital_aberto',
      categoryLabel: 'Edital aberto',
    };
  }
  return {
    category: 'concursos_gerais',
    categoryLabel: 'Concursos e Seleções',
  };
}

function parseBrDateToIso(brDate: string): string {
  const m = brDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return new Date().toISOString();
  const [, dd, mm, yyyy] = m;
  const iso = `${yyyy}-${mm}-${dd}T12:00:00.000Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

function formatDatePtBr(dateInput: string | Date): string {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'Recente';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Sao_Paulo',
  }).format(d);
}

function makeItemId(url: string, title: string): string {
  const slug = normalizeNewsKey(title).slice(0, 48).replace(/\s+/g, '-');
  let hash = 0;
  const src = `${url}|${title}`;
  for (let i = 0; i < src.length; i++) {
    hash = (hash * 31 + src.charCodeAt(i)) >>> 0;
  }
  return `news_${hash.toString(36)}_${slug || 'item'}`;
}

export function parsePciNoticiasHtml(html: string): ConcursoNewsItem[] {
  const items: ConcursoNewsItem[] = [];
  const sections = String(html || '').split(/<h2[^>]*class="principal"[^>]*>/i);
  if (sections.length <= 1) return items;

  const fallbackTodayLabel = formatDatePtBr(new Date());

  for (let i = 1; i < sections.length; i++) {
    const chunk = sections[i];
    const headingEnd = chunk.indexOf('</h2>');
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
      if (!url || !url.includes('pciconcursos.com.br/noticias/')) continue;

      const fullText = cleanPlainText(anchorMatch[2]);
      if (fullText.length < 16) continue;

      const dateLabel = isDateHeading ? heading : fallbackTodayLabel;
      const publishedAt = isDateHeading
        ? parseBrDateToIso(heading)
        : new Date().toISOString();
      const { category, categoryLabel } = classifyNews(fullText);

      items.push({
        id: makeItemId(url, fullText),
        title: fullText,
        summary: isDestaques
          ? 'Destaque nacional com inscrições ou edital em evidência no portal PCI Concursos.'
          : `Publicado em ${dateLabel} no portal PCI Concursos.`,
        url,
        source: 'PCI Concursos',
        publishedAt,
        dateLabel,
        category,
        categoryLabel,
      });

      if (items.length >= 30) return items;
    }
  }
  return items;
}

export function parseBingRssXml(xml: string): ConcursoNewsItem[] {
  const items: ConcursoNewsItem[] = [];
  const matches = String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const m of matches) {
    const block = m[1];
    const title = cleanPlainText(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
    const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
    const url = sanitizeExternalUrl(rawLink);
    if (!title || title.length < 16 || !url) continue;

    const desc = cleanPlainText(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || ''
    );
    const source =
      cleanPlainText(
        block.match(/<News:Source>([\s\S]*?)<\/News:Source>/i)?.[1] || ''
      ) || 'Portal de Notícias';
    const rawPubDate = cleanPlainText(
      block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || ''
    );
    const parsedTime = rawPubDate ? Date.parse(rawPubDate) : NaN;
    const publishedAt = Number.isFinite(parsedTime)
      ? new Date(parsedTime).toISOString()
      : new Date().toISOString();
    const dateLabel = Number.isFinite(parsedTime)
      ? formatDatePtBr(new Date(parsedTime))
      : formatDatePtBr(new Date());

    const { category, categoryLabel } = classifyNews(title, desc);
    items.push({
      id: makeItemId(url, title),
      title,
      summary: desc || `Notícia publicada por ${source} em ${dateLabel}.`,
      url,
      source,
      publishedAt,
      dateLabel,
      category,
      categoryLabel,
    });

    if (items.length >= 24) break;
  }
  return items;
}

export function mergeAndDeduplicateNews(lists: ConcursoNewsItem[][]): ConcursoNewsItem[] {
  const seen = new Map<string, ConcursoNewsItem>();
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
  return Array.from(seen.values())
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, 36);
}

async function fetchTextWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  timeoutMs = 8000
): Promise<string> {
  const resp = await fetchFn(url, {
    headers: {
      'User-Agent':
        'SimulaConcurso/1.0 (+https://simulaconcurso.vercel.app)',
      Accept: 'text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao consultar ${url}`);
  }
  return resp.text();
}

export async function fetchConcursoNews(options?: {
  forceRefresh?: boolean;
  fetchFn?: typeof fetch;
}): Promise<ConcursoNewsResponse> {
  const now = Date.now();
  const forceRefresh = Boolean(options?.forceRefresh);
  if (
    memoryCache &&
    (!forceRefresh || now - memoryCache.storedAt < REFRESH_COOLDOWN_MS) &&
    now - memoryCache.storedAt < CACHE_TTL_MS
  ) {
    return {
      ...memoryCache.data,
      cached: true,
    };
  }

  const fetchFn = options?.fetchFn || fetch;
  const [bingRes, pciRes] = await Promise.allSettled([
    fetchTextWithTimeout(fetchFn, BING_RSS_URL),
    fetchTextWithTimeout(fetchFn, PCI_NOTICIAS_URL),
  ]);

  const bingItems =
    bingRes.status === 'fulfilled' ? parseBingRssXml(bingRes.value) : [];
  const pciItems =
    pciRes.status === 'fulfilled' ? parsePciNoticiasHtml(pciRes.value) : [];

  const merged = mergeAndDeduplicateNews([bingItems, pciItems]);
  const sources = [...new Set(merged.map((x) => x.source))];

  const response: ConcursoNewsResponse = {
    items: merged,
    updatedAt: new Date().toISOString(),
    sources,
    cached: false,
    ...(merged.length === 0
      ? {
          error:
            'Não foi possível carregar as notícias de concursos no momento. Tente atualizar novamente em instantes.',
        }
      : {}),
  };

  if (merged.length > 0) {
    memoryCache = {
      data: response,
      storedAt: now,
    };
  }

  return response;
}

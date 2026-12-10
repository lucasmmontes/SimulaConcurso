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

export type NewsSourceParserType = 'auto' | 'html_links' | 'rss';
export type NewsSourceDefaultCategory = 'auto' | NewsCategory;

export interface NewsSourceConfig {
  id?: string;
  name: string;
  url: string;
  parserType?: NewsSourceParserType;
  defaultCategory?: NewsSourceDefaultCategory;
  maxItems?: number;
  active?: boolean;
}

export interface ExtractedSourceResult {
  sourceId: string;
  sourceName: string;
  url: string;
  parserUsed: 'rss' | 'html_links';
  items: ConcursoNewsItem[];
  error?: string;
  checkedAt: string;
}

const NEWS_CATEGORY_LABELS: Record<NewsCategory, string> = {
  edital_aberto: 'Edital aberto',
  autorizado_previsto: 'Previsto / Autorizado',
  prorrogado_retificado: 'Prorrogado / Retificado',
  concursos_gerais: 'Concursos e Seleções',
};

function isPrivateOrLocalIp(ip: string): boolean {
  const clean = String(ip || '').trim().toLowerCase();
  if (!clean) return true;
  if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  const v4 = clean.startsWith('::ffff:') ? clean.slice(7) : clean;
  const parts = v4.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isSafePublicNewsUrl(rawUrl: string): string {
  const sanitized = sanitizeExternalUrl(rawUrl);
  if (!sanitized) return '';
  try {
    const parsed = new URL(sanitized);
    if (parsed.username || parsed.password) return '';
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.arpa')
    ) {
      return '';
    }
    if (isPrivateOrLocalIp(host.replace(/^\[|\]$/g, ''))) {
      return '';
    }
    return parsed.toString().slice(0, 1000);
  } catch {
    return '';
  }
}

async function assertHostnamePublic(urlStr: string): Promise<void> {
  const parsed = new URL(urlStr);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isPrivateOrLocalIp(host)) {
    throw new Error('Endereço de rede privada ou local não permitido.');
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
    return;
  }
  const dns = await import('node:dns/promises');
  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  for (const entry of resolved) {
    if (isPrivateOrLocalIp(entry.address)) {
      throw new Error('O domínio aponta para um endereço de rede privada não permitido.');
    }
  }
}

function applyDefaultCategory(
  title: string,
  summary: string,
  defaultCategory?: NewsSourceDefaultCategory
): { category: NewsCategory; categoryLabel: string } {
  const detected = classifyNews(title, summary);
  if (
    detected.category === 'concursos_gerais' &&
    defaultCategory &&
    defaultCategory !== 'auto' &&
    NEWS_CATEGORY_LABELS[defaultCategory]
  ) {
    return {
      category: defaultCategory,
      categoryLabel: NEWS_CATEGORY_LABELS[defaultCategory],
    };
  }
  return detected;
}

export function parseRssOrAtomFeed(
  xml: string,
  sourceConfig: NewsSourceConfig
): ConcursoNewsItem[] {
  const items: ConcursoNewsItem[] = [];
  const sourceName =
    cleanPlainText(sourceConfig.name || '').slice(0, 120) || 'Portal de Notícias';
  const maxItems = Math.min(Math.max(Number(sourceConfig.maxItems) || 12, 1), 40);
  const defaultCategory = sourceConfig.defaultCategory || 'auto';

  const rssBlocks = [...String(xml || '').matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  const atomBlocks =
    rssBlocks.length === 0
      ? [...String(xml || '').matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)]
      : [];
  const blocks = rssBlocks.length > 0 ? rssBlocks : atomBlocks;

  for (const m of blocks) {
    const block = m[1];
    const title = cleanPlainText(
      block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ''
    ).slice(0, 220);
    let rawLink =
      block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] ||
      block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i)?.[1] ||
      '';
    if (!rawLink.trim()) {
      rawLink =
        block.match(/<guid\b[^>]*isPermaLink=["']?true["']?[^>]*>([\s\S]*?)<\/guid>/i)?.[1] ||
        '';
    }
    const resolvedLink = rawLink.trim()
      ? (() => {
          try {
            return new URL(decodeHtmlEntities(rawLink.trim()), sourceConfig.url).toString();
          } catch {
            return rawLink.trim();
          }
        })()
      : '';
    const url = sanitizeExternalUrl(resolvedLink);
    if (!title || title.length < 14 || !url) continue;

    const desc = cleanPlainText(
      block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i)?.[1] ||
        block.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ||
        block.match(/<content(?::encoded)?\b[^>]*>([\s\S]*?)<\/content(?::encoded)?>/i)?.[1] ||
        ''
    ).slice(0, 500);

    const itemSource =
      cleanPlainText(
        block.match(/<News:Source\b[^>]*>([\s\S]*?)<\/News:Source>/i)?.[1] || ''
      ).slice(0, 120) || sourceName;

    const rawPubDate = cleanPlainText(
      block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ||
        block.match(/<published\b[^>]*>([\s\S]*?)<\/published>/i)?.[1] ||
        block.match(/<updated\b[^>]*>([\s\S]*?)<\/updated>/i)?.[1] ||
        ''
    );
    const parsedTime = rawPubDate ? Date.parse(rawPubDate) : NaN;
    const publishedAt = Number.isFinite(parsedTime)
      ? new Date(parsedTime).toISOString()
      : new Date().toISOString();
    const dateLabel = Number.isFinite(parsedTime)
      ? formatDatePtBr(new Date(parsedTime))
      : formatDatePtBr(new Date());

    const { category, categoryLabel } = applyDefaultCategory(
      title,
      desc,
      defaultCategory
    );

    items.push({
      id: makeItemId(url, title),
      title,
      summary: desc || `Notícia extraída de ${itemSource} em ${dateLabel}.`,
      url,
      source: itemSource,
      publishedAt,
      dateLabel,
      category,
      categoryLabel,
    });
    if (items.length >= maxItems) break;
  }

  return items;
}

const IGNORED_NEWS_LINK_TEXT =
  /^(leia mais|saiba mais|clique aqui|ver mais|ver todos|acessar|entrar|cadastrar|cadastre-se|politica de privacidade|termos de uso|fale conosco|quem somos|anuncie|compartilhar|anterior|proximo)$/i;
const IGNORED_NEWS_URL_PATH =
  /\/(login|signin|signup|register|cadastro|contato|privacidade|termos|sobre|anuncie|tag|categoria|author|autor|feed|rss|wp-content|assets)\b|\.(jpg|jpeg|png|gif|webp|svg|css|js|ico|woff2?)($|\?)/i;

export function parseGenericHtmlNewsLinks(
  html: string,
  sourceConfig: NewsSourceConfig
): ConcursoNewsItem[] {
  const sourceName =
    cleanPlainText(sourceConfig.name || '').slice(0, 120) || 'Portal de Notícias';
  const maxItems = Math.min(Math.max(Number(sourceConfig.maxItems) || 12, 1), 40);
  const defaultCategory = sourceConfig.defaultCategory || 'auto';

  let baseHostname = '';
  try {
    baseHostname = new URL(sourceConfig.url).hostname.toLowerCase();
  } catch {
    return [];
  }

  if (baseHostname.includes('pciconcursos.com.br')) {
    const pciItems = parsePciNoticiasHtml(html);
    if (pciItems.length > 0) {
      return pciItems.slice(0, maxItems).map((it) => {
        const { category, categoryLabel } = applyDefaultCategory(
          it.title,
          it.summary,
          defaultCategory
        );
        return {
          ...it,
          source: sourceName || it.source,
          category,
          categoryLabel,
        };
      });
    }
  }

  const stripped = String(html || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ');

  const items: ConcursoNewsItem[] = [];
  const seenKeys = new Set<string>();
  const seenUrls = new Set<string>();
  const baseUrlClean = sourceConfig.url.replace(/#.*$/, '').replace(/\/$/, '');

  const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(stripped)) !== null) {
    const attrs = match[1] || '';
    const innerHtml = match[2] || '';
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
    if (!rawHref || rawHref.startsWith('#') || /^(javascript|mailto|tel):/i.test(rawHref)) {
      continue;
    }

    let resolvedUrl = '';
    try {
      resolvedUrl = new URL(decodeHtmlEntities(rawHref), sourceConfig.url).toString();
    } catch {
      continue;
    }
    const safeUrlStr = sanitizeExternalUrl(resolvedUrl);
    if (!safeUrlStr) continue;

    const cleanTargetUrl = safeUrlStr.replace(/#.*$/, '').replace(/\/$/, '');
    if (cleanTargetUrl === baseUrlClean) continue;
    if (IGNORED_NEWS_URL_PATH.test(cleanTargetUrl)) continue;
    if (seenUrls.has(cleanTargetUrl)) continue;

    let title = cleanPlainText(innerHtml);
    if (title.length < 18) {
      const titleAttr = attrs.match(/\b(?:title|aria-label)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const attrText = cleanPlainText(titleAttr?.[1] || titleAttr?.[2] || '');
      if (attrText.length > title.length) title = attrText;
    }
    title = title.slice(0, 220);
    if (title.length < 18) continue;

    const titleNorm = normalizeNewsKey(title);
    if (!titleNorm || IGNORED_NEWS_LINK_TEXT.test(titleNorm) || seenKeys.has(titleNorm)) {
      continue;
    }

    const ctxStart = Math.max(0, match.index - 120);
    const ctxEnd = Math.min(stripped.length, match.index + match[0].length + 240);
    const nearbyText = cleanPlainText(stripped.slice(ctxStart, ctxEnd));
    const brDateMatch = nearbyText.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
    const isoDateMatch = nearbyText.match(/\b(\d{4}-\d{2}-\d{2})\b/);

    let publishedAt = new Date().toISOString();
    let dateLabel = formatDatePtBr(new Date());
    if (brDateMatch) {
      publishedAt = parseBrDateToIso(brDateMatch[1]);
      dateLabel = brDateMatch[1];
    } else if (isoDateMatch) {
      const ms = Date.parse(`${isoDateMatch[1]}T12:00:00.000Z`);
      if (Number.isFinite(ms)) {
        publishedAt = new Date(ms).toISOString();
        dateLabel = formatDatePtBr(new Date(ms));
      }
    }

    const summary = `Notícia extraída de ${sourceName} (${dateLabel}).`;
    const { category, categoryLabel } = applyDefaultCategory(
      title,
      nearbyText,
      defaultCategory
    );

    seenKeys.add(titleNorm);
    seenUrls.add(cleanTargetUrl);
    items.push({
      id: makeItemId(safeUrlStr, title),
      title,
      summary,
      url: safeUrlStr,
      source: sourceName,
      publishedAt,
      dateLabel,
      category,
      categoryLabel,
    });

    if (items.length >= maxItems) break;
  }

  return items;
}

export async function extractNewsFromSource(
  sourceConfig: NewsSourceConfig,
  options?: { fetchFn?: typeof fetch; skipDnsCheck?: boolean }
): Promise<ExtractedSourceResult> {
  const checkedAt = new Date().toISOString();
  const safeUrl = isSafePublicNewsUrl(sourceConfig?.url || '');
  const sourceName =
    cleanPlainText(sourceConfig?.name || '').slice(0, 120) || 'Fonte externa';
  const sourceId = String(sourceConfig?.id || 'custom_source').slice(0, 128);

  if (!safeUrl) {
    return {
      sourceId,
      sourceName,
      url: String(sourceConfig?.url || ''),
      parserUsed: 'html_links',
      items: [],
      error: 'URL inválida ou não permitida (use apenas http:// ou https:// público).',
      checkedAt,
    };
  }

  try {
    if (!options?.skipDnsCheck) {
      await assertHostnamePublic(safeUrl);
    }
    const fetchFn = options?.fetchFn || fetch;
    const body = await fetchTextWithTimeout(fetchFn, safeUrl, 9000);
    const parserPref = sourceConfig?.parserType || 'auto';
    const looksLikeFeed = /<(rss|feed|rdf:RDF)\b/i.test(body.slice(0, 2000));
    const useRss = parserPref === 'rss' || (parserPref === 'auto' && looksLikeFeed);

    const items = useRss
      ? parseRssOrAtomFeed(body, { ...sourceConfig, url: safeUrl, name: sourceName })
      : parseGenericHtmlNewsLinks(body, { ...sourceConfig, url: safeUrl, name: sourceName });

    return {
      sourceId,
      sourceName,
      url: safeUrl,
      parserUsed: useRss ? 'rss' : 'html_links',
      items,
      ...(items.length === 0
        ? {
            error:
              'A página respondeu, mas nenhum link de notícia compatível foi encontrado.',
          }
        : {}),
      checkedAt,
    };
  } catch (err) {
    return {
      sourceId,
      sourceName,
      url: safeUrl,
      parserUsed: sourceConfig?.parserType === 'rss' ? 'rss' : 'html_links',
      items: [],
      error: err instanceof Error ? err.message : 'Falha ao acessar a página informada.',
      checkedAt,
    };
  }
}

export async function extractNewsFromSources(
  sources: NewsSourceConfig[],
  options?: { fetchFn?: typeof fetch; skipDnsCheck?: boolean }
): Promise<{
  items: ConcursoNewsItem[];
  sourceResults: ExtractedSourceResult[];
  sources: string[];
  updatedAt: string;
}> {
  const activeSources = (Array.isArray(sources) ? sources : [])
    .filter((s) => s && s.active !== false && isSafePublicNewsUrl(s.url))
    .slice(0, 12);

  if (activeSources.length === 0) {
    return {
      items: [],
      sourceResults: [],
      sources: [],
      updatedAt: new Date().toISOString(),
    };
  }

  const settled = await Promise.all(
    activeSources.map((src) => extractNewsFromSource(src, options))
  );
  const merged = mergeAndDeduplicateNews(settled.map((r) => r.items));
  const sourceNames = [...new Set(merged.map((x) => x.source))];

  return {
    items: merged,
    sourceResults: settled,
    sources: sourceNames,
    updatedAt: new Date().toISOString(),
  };
}


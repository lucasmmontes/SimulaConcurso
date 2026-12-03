import { validatePublicHttpUrl } from './collector';

export interface EstudeGratisExtractedItem {
  externalId: string;
  enunciado: string;
  alternativas: string[];
  gabarito: 'A' | 'B' | 'C' | 'D' | 'E';
  explicacao: string;
  banca: string;
  prova: string;
  ano: string;
  orgao: string;
  fonte: string;
  materiaEstudeGratis: string;
  assunto: string;
  cargoSugerido: string;
  cargoDescricaoSugerida: string;
  materiaSugerida: string;
}

const ALLOWED_HOSTS = new Set(['estudegratis.com.br', 'www.estudegratis.com.br']);

export function isEstudeGratisUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return ['http:', 'https:'].includes(parsed.protocol) && ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function validateEstudeGratisUrl(rawUrl: string): string {
  const safe = validatePublicHttpUrl(rawUrl);
  const parsed = new URL(safe);
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw Object.assign(new Error('URL fora do domínio permitido (estudegratis.com.br).'), { status: 400 });
  }
  parsed.protocol = 'https:';
  return parsed.toString();
}

function decodeHtmlEntities(text: string): string {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&ordm;/gi, 'º')
    .replace(/&ordf;/gi, 'ª')
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 65535 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 65535 ? String.fromCharCode(code) : ' ';
    });
}

function cleanHtmlFragment(fragment: string, preserveBreaks = false): string {
  let s = String(fragment || '');
  if (preserveBreaks) {
    s = s
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<(?:p|div|li|tr)\b[^>]*>/gi, '');
  }
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeHtmlEntities(s);
  if (preserveBreaks) {
    return s
      .replace(/[ \t\r]+/g, ' ')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return s.replace(/\s+/g, ' ').trim();
}

function normalizeCmp(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeBancaName(rawBanca: string): string {
  const b = cleanHtmlFragment(rawBanca).slice(0, 120);
  if (!b) return 'Banca não informada';
  const low = normalizeCmp(b);
  if (low.includes('cebraspe') || low.includes('cespe')) return 'Cebraspe';
  if (low.includes('getulio vargas') || low === 'fgv') return 'FGV';
  if (low.includes('carlos chagas') || low === 'fcc') return 'FCC';
  if (low.includes('vunesp')) return 'Vunesp';
  if (low.includes('cesgranrio')) return 'Cesgranrio';
  if (low.includes('instituto aocp') || low === 'aocp') return 'Instituto AOCP';
  if (low.includes('ibfc')) return 'IBFC';
  if (low.includes('iades')) return 'IADES';
  if (low.includes('quadrix')) return 'Quadrix';
  if (low.includes('idecan')) return 'IDECAN';
  if (low.includes('consulpam')) return 'CONSULPAM';
  return b;
}

const CARGO_DESCRIPTIONS: Record<string, string> = {
  'Analista Administrativo': 'Cargo de nível superior para área administrativa, gestão e apoio.',
  'Técnico de Enfermagem': 'Cargo de nível médio na área da saúde e enfermagem.',
  'Professor de Ensino Fundamental': 'Cargo de magistério para educação básica.',
  'PMERJ — Soldado': 'Simulado completo para Soldado Policial Militar Classe C (estilo FGV) com enunciados, alternativas e comentários integrados.',
  'Agente de Polícia / Investigador': 'Carreiras policiais civis, federais e segurança pública.',
  'Técnico e Analista Judiciário': 'Tribunais estaduais, federais, do trabalho, eleitorais e Ministério Público.',
  'Auditor Fiscal / Contador Público': 'Carreiras fiscais, tributárias, contabilidade pública e controle externo.',
  'Assistente e Técnico Administrativo': 'Cargos administrativos de nível médio em órgãos, autarquias e prefeituras.',
  'Analista de Tecnologia da Informação (TI)': 'Cargos públicos na área de desenvolvimento, redes, dados e segurança da informação.',
  'Engenheiro Civil / Analista de Obras': 'Cargos de engenharia civil, infraestrutura, saneamento e fiscalização de obras.',
};

function standardizeMateriaName(rawMateria: string): string {
  const n = normalizeCmp(rawMateria);
  if (n === 'lingua portuguesa' || n === 'portugues') return 'Língua Portuguesa';
  if (n.includes('raciocinio logico')) return 'Raciocínio Lógico';
  if (n === 'matematica') return 'Matemática';
  if (n.includes('informatica basica')) return 'Informática';
  if (n.includes('vigilancia sanitaria') || n.includes('servico unico de saude')) return 'Saúde Pública e Legislação do SUS';
  if (n === 'enfermagem') return 'Enfermagem e Primeiros Socorros';
  if (n === 'pedagogia') return 'Pedagogia e Legislação Educacional';
  if (n.includes('administracao financeira e orcamentaria')) return 'Administração Financeira e Orçamentária (AFO)';
  if (n === 'administracao' || n === 'administracao geral' || n === 'administracao de recursos materiais') {
    return 'Administração Geral e de Materiais';
  }
  if (n === 'contabilidade geral' || n === 'contabilidade publica' || n === 'contabilidade') {
    return 'Contabilidade Geral e Pública';
  }
  return rawMateria.trim().slice(0, 120) || 'Conhecimentos Gerais';
}

export function inferCargoAndMateria(input: {
  materiaRaw: string;
  prova: string;
  orgao: string;
  assunto: string;
  hintCargo?: string;
  hintMateria?: string;
}): { cargoSugerido: string; cargoDescricaoSugerida: string; materiaSugerida: string } {
  const materiaStd = input.hintMateria?.trim()
    ? input.hintMateria.trim()
    : standardizeMateriaName(input.materiaRaw);

  if (input.hintCargo && input.hintCargo.trim()) {
    const cargoHint = input.hintCargo.trim();
    return {
      cargoSugerido: cargoHint,
      cargoDescricaoSugerida:
        CARGO_DESCRIPTIONS[cargoHint] || `Questões de concursos para o cargo de ${cargoHint}.`,
      materiaSugerida: materiaStd,
    };
  }

  const context = normalizeCmp(`${input.prova} ${input.orgao}`);
  const matNorm = normalizeCmp(materiaStd);

  let cargo = '';
  if (context.includes('pmerj') || (context.includes('policia militar') && context.includes('rio de janeiro'))) {
    cargo = 'PMERJ — Soldado';
  } else if (/\b(enfermeir|tecnico em enfermagem|tecnico de enfermagem|auxiliar de enfermagem|saude|hospital|coren|hemocentro)\b/.test(context)) {
    cargo = 'Técnico de Enfermagem';
  } else if (/\b(professor|pedagog|docente|magisterio|educacao)\b/.test(context)) {
    cargo = 'Professor de Ensino Fundamental';
  } else if (/\b(policia|delegado|escrivao|investigador|agente penitenciario|penal|guarda municipal|prf|bombeiro|perito)\b/.test(context)) {
    cargo = 'Agente de Polícia / Investigador';
  } else if (/\b(engenheiro civil|engenharia civil|analista de obras|arquiteto)\b/.test(context)) {
    cargo = 'Engenheiro Civil / Analista de Obras';
  } else if (/\b(tecnologia da informacao|analista de sistemas|analista de ti|tecnico de informatica|programador|desenvolvedor)\b/.test(context)) {
    cargo = 'Analista de Tecnologia da Informação (TI)';
  } else if (/\b(auditor|contador|contabilidade|sefaz|receita|tribut|tesouro|controladoria|tce|tcu|fazenda)\b/.test(context)) {
    cargo = 'Auditor Fiscal / Contador Público';
  } else if (/\b(tribunal|judiciario|oficial de justica|defensoria|ministerio publico|procurador|trt|tre|trf|tj |stj|stf|oab)\b/.test(context)) {
    cargo = 'Técnico e Analista Judiciário';
  } else if (/\b(assistente administrativo|tecnico administrativo|agente administrativo|auxiliar administrativo|escriturario)\b/.test(context)) {
    cargo = 'Assistente e Técnico Administrativo';
  } else if (/\b(analista administrativo|administrador)\b/.test(context)) {
    cargo = 'Analista Administrativo';
  }

  if (!cargo) {
    if (matNorm.includes('enfermagem') || matNorm.includes('saude publica') || matNorm.includes('sus')) {
      cargo = 'Técnico de Enfermagem';
    } else if (matNorm.includes('pedagogia') || matNorm.includes('educacao')) {
      cargo = 'Professor de Ensino Fundamental';
    } else if (matNorm.includes('engenharia civil') || matNorm.includes('engenharia ambiental')) {
      cargo = 'Engenheiro Civil / Analista de Obras';
    } else if (
      matNorm.includes('engenharia de software') ||
      matNorm.includes('banco de dados') ||
      matNorm.includes('seguranca da informacao') ||
      matNorm.includes('redes de computadores') ||
      matNorm.includes('sistemas de informacao')
    ) {
      cargo = 'Analista de Tecnologia da Informação (TI)';
    } else if (
      matNorm.includes('contabilidade') ||
      matNorm.includes('tributario') ||
      matNorm.includes('afo') ||
      matNorm.includes('orcamentaria') ||
      matNorm.includes('economia')
    ) {
      cargo = 'Auditor Fiscal / Contador Público';
    } else if (
      matNorm.includes('direito penal') ||
      matNorm.includes('processual penal') ||
      matNorm.includes('direitos humanos')
    ) {
      cargo = 'Agente de Polícia / Investigador';
    } else if (
      matNorm.includes('direito constitucional') ||
      matNorm.includes('direito civil') ||
      matNorm.includes('processual civil') ||
      matNorm.includes('direito do trabalho')
    ) {
      cargo = 'Técnico e Analista Judiciário';
    } else if (
      matNorm.includes('arquivologia') ||
      matNorm.includes('administracao geral') ||
      matNorm.includes('etica') ||
      matNorm.includes('raciocinio logico')
    ) {
      cargo = 'Assistente e Técnico Administrativo';
    } else {
      cargo = 'Analista Administrativo';
    }
  }

  let finalMateria = materiaStd;
  if (cargo === 'Analista Administrativo' && matNorm === 'raciocinio logico') {
    finalMateria = 'Matemática e Raciocínio Lógico';
  }

  return {
    cargoSugerido: cargo,
    cargoDescricaoSugerida:
      CARGO_DESCRIPTIONS[cargo] || `Questões de concursos para o cargo de ${cargo}.`,
    materiaSugerida: finalMateria,
  };
}

async function fetchEstudeGratisText(url: string, timeoutMs = 9000): Promise<{ finalUrl: string; text: string }> {
  let current = validateEstudeGratisUrl(url);
  for (let hop = 0; hop < 4; hop++) {
    const safe = validateEstudeGratisUrl(current);
    const resp = await fetch(safe, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/json,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) return { finalUrl: safe, text: '' };
      const next = new URL(loc, safe).toString();
      if (!isEstudeGratisUrl(next)) return { finalUrl: safe, text: '' };
      current = next;
      continue;
    }

    if (!resp.ok) {
      try {
        await resp.body?.cancel();
      } catch {
        // ignore
      }
      return { finalUrl: safe, text: '' };
    }

    const text = (await resp.text()).slice(0, 900000);
    return { finalUrl: safe, text };
  }
  return { finalUrl: current, text: '' };
}

export function parseEstudeGratisListingHtml(html: string): {
  questionUrls: string[];
  materias: Array<{ slug: string; nome: string }>;
} {
  const questionUrls: string[] = [];
  const seenUrls = new Set<string>();
  const linkRegex = /href=["'](https?:\/\/(?:www\.)?estudegratis\.com\.br\/questao-de-concurso\/\d+)["']/gi;
  for (const m of html.matchAll(linkRegex)) {
    const clean = m[1].replace(/^http:/i, 'https:');
    if (!seenUrls.has(clean)) {
      seenUrls.add(clean);
      questionUrls.push(clean);
    }
  }

  const matSelect = html.match(/<select[^>]*name=["']materia["'][^>]*>[\s\S]*?<\/select>/i)?.[0] || '';
  const materias: Array<{ slug: string; nome: string }> = [];
  const seenSlugs = new Set<string>();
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

export function parseEstudeGratisQuestionHtml(
  html: string,
  sourceUrl: string,
  hints: { cargo?: string; materia?: string } = {}
): Omit<EstudeGratisExtractedItem, 'explicacao'> & { baseExplicacao: string } | null {
  const idMatch =
    sourceUrl.match(/questao-de-concurso\/(\d+)/i) || html.match(/data-questao-id=["'](\d+)["']/i);
  const externalId = idMatch ? idMatch[1] : '';
  if (!externalId) return null;

  const mainStart = html.indexOf('<main');
  const mainEnd = html.indexOf('</main>');
  const mainHtml = mainStart >= 0 ? html.slice(mainStart, mainEnd > mainStart ? mainEnd : undefined) : html;

  // Extrai bloco de enunciado até antes das alternativas / certo-errado sem vazar para comentários ou anúncios
  const enunBoundaryMatch = mainHtml.match(
    /<div\s+class=["']questao-enunciado["'][^>]*itemprop=["']text["'][^>]*>([\s\S]*?)(?:<!--\s*Alternativas|<div\s+class=["']questao-(?:alternativas|certo-errado)["'])/i
  );
  const enunSection = enunBoundaryMatch?.[1] || '';
  const innerRoleText = enunSection.match(
    /<div\s+class=["']questao-enunciado["'][^>]*role=["']text["'][^>]*>([\s\S]*?)<\/div>/i
  );
  const rawEnunHtml = (
    innerRoleText?.[1] ||
    enunSection
      .replace(/<h1[^>]*class=["'][^"']*visually-hidden[^"']*["'][^>]*>[\s\S]*?<\/h1>/gi, '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  ).trim();
  if (!rawEnunHtml || /<img\b|<svg\b|<canvas\b|<table\b/i.test(rawEnunHtml)) {
    return null;
  }

  const enunciado = cleanHtmlFragment(rawEnunHtml, true)
    .replace(/\u00a0/g, ' ')
    .slice(0, 3500);
  if (
    enunciado.length < 20 ||
    /adsbygoogle|btnResponder|Fa[çc]a login para participar/i.test(enunciado) ||
    /\b(anulada|quest[aã]o anulada)\b/i.test(enunciado) ||
    /\b(a figura (?:a seguir|abaixo|acima)|a imagem (?:a seguir|abaixo|acima)|a charge (?:a seguir|abaixo|acima)|o gr[aá]fico (?:a seguir|abaixo|acima)|a tabela (?:a seguir|abaixo|acima)|o mapa (?:a seguir|abaixo|acima))\b/i.test(
      enunciado
    )
  ) {
    return null;
  }

  const gabMatch = html.match(/(?:const|let|var)\s+gabarito\s*=\s*["']([A-Ea-eCcEe])["']/);
  const rawGabarito = (gabMatch?.[1] || '').toUpperCase();
  if (!rawGabarito) return null;

  const isCertoErradoBlock = /<div\s+class=["']questao-certo-errado["']/i.test(mainHtml);
  let alternativas: string[] = [];
  let gabarito: 'A' | 'B' | 'C' | 'D' | 'E' = 'A';

  if (isCertoErradoBlock) {
    alternativas = ['Certo', 'Errado'];
    if (rawGabarito === 'C' || rawGabarito === 'A') gabarito = 'A';
    else if (rawGabarito === 'E' || rawGabarito === 'B') gabarito = 'B';
    else return null;
  } else {
    const altsBlockMatch = mainHtml.match(
      /<div\s+class=["']questao-alternativas["'][\s\S]*?<\/div>\s*(?:<!--|<div\s+class=["']questao-submit)/i
    );
    const altsBlock = altsBlockMatch?.[0] || mainHtml;
    const altMatches = [
      ...altsBlock.matchAll(/<span\s+class=["']alternativa-texto["'][^>]*>([\s\S]*?)<\/span>/gi),
    ];
    if (altMatches.length < 2) return null;
    for (const m of altMatches.slice(0, 5)) {
      if (/<img\b|<svg\b/i.test(m[1])) return null;
      const altText = cleanHtmlFragment(m[1]).replace(/^[A-Ea-e][).:\-]\s*/, '').trim();
      if (!altText) return null;
      alternativas.push(altText.slice(0, 800));
    }
    const letters: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];
    const idx = letters.indexOf(rawGabarito as 'A' | 'B' | 'C' | 'D' | 'E');
    if (idx < 0 || idx >= alternativas.length) return null;
    gabarito = letters[idx];
  }

  const anoMatch = mainHtml.match(/title=["']Ano[^"']*["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/span>/i);
  const bancaMatch = mainHtml.match(/title=["']Banca organizadora["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/span>/i);
  const orgaoMatch = mainHtml.match(/title=["'](?:Ó|&Oacute;)rg(?:ã|&atilde;)o["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/span>/i);
  const materiaMatch = mainHtml.match(/class=["']tag tag-materia["'][^>]*>[\s\S]*?<\/i>([\s\S]*?)<\/a>/i);
  const assuntoMatch = mainHtml.match(/class=["']tag tag-assunto["'][^>]*>([\s\S]*?)<\/a>/i);
  const provaMatch = mainHtml.match(/class=["']questao-prova["'][\s\S]*?<strong>([\s\S]*?)<\/strong>/i);

  const banca = normalizeBancaName(bancaMatch?.[1] || '');
  const orgao = cleanHtmlFragment(orgaoMatch?.[1] || '').slice(0, 140);
  const materiaEstudeGratis = cleanHtmlFragment(materiaMatch?.[1] || '') || 'Conhecimentos Gerais';
  const assunto = cleanHtmlFragment(assuntoMatch?.[1] || '').slice(0, 140);
  let prova = cleanHtmlFragment(provaMatch?.[1] || '').slice(0, 220);
  let ano = cleanHtmlFragment(anoMatch?.[1] || '').replace(/[^0-9]/g, '').slice(0, 4);
  if (!ano) {
    ano = (prova.match(/\b(199\d|20[0-3]\d)\b/) || [])[1] || '';
  }
  if (!prova) {
    prova = [orgao || `Prova oficial ${banca}`, ano ? `(${ano})` : ''].filter(Boolean).join(' ');
  }

  const classified = inferCargoAndMateria({
    materiaRaw: materiaEstudeGratis,
    prova,
    orgao,
    assunto,
    hintCargo: hints.cargo,
    hintMateria: hints.materia,
  });

  const altLabel = isCertoErradoBlock
    ? `${gabarito} (${gabarito === 'A' ? 'Certo' : 'Errado'})`
    : gabarito;
  const baseExplicacao = [
    `Gabarito oficial: alternativa ${altLabel}.`,
    `Banca: ${banca}${ano ? ` (${ano})` : ''}.`,
    orgao ? `Órgão: ${orgao}.` : '',
    assunto ? `Assunto: ${assunto}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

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
    ...classified,
  };
}

async function fetchBestCommentExplanation(questionId: string): Promise<string> {
  try {
    const url = `https://www.estudegratis.com.br/api/comentarios.php?questao_id=${encodeURIComponent(questionId)}`;
    const { text } = await fetchEstudeGratisText(url, 4500);
    if (!text) return '';
    const json = JSON.parse(text) as {
      success?: boolean;
      comentarios?: Array<{ comentario_conteudo?: string; comentario_votos?: number }>;
    };
    const comments = Array.isArray(json.comentarios) ? json.comentarios : [];
    const cleaned = comments
      .map((c) => ({
        votos: Number(c.comentario_votos) || 0,
        texto: cleanHtmlFragment(String(c.comentario_conteudo || ''), true),
      }))
      .filter(
        (c) =>
          c.texto.length >= 35 &&
          c.texto.length <= 1200 &&
          !/youtube|instagram|cupom|canal|inscreva/i.test(c.texto)
      )
      .sort((a, b) => b.votos - a.votos);
    return cleaned[0]?.texto || '';
  } catch {
    return '';
  }
}

export async function fetchEstudeGratisQuestion(
  questionUrl: string,
  options: { cargo?: string; materia?: string; includeComments?: boolean } = {}
): Promise<EstudeGratisExtractedItem | null> {
  const { finalUrl, text } = await fetchEstudeGratisText(questionUrl, 7500);
  if (!text) return null;
  const parsed = parseEstudeGratisQuestionHtml(text, finalUrl, {
    cargo: options.cargo,
    materia: options.materia,
  });
  if (!parsed) return null;

  let explicacao = parsed.baseExplicacao;
  if (options.includeComments !== false) {
    const comment = await fetchBestCommentExplanation(parsed.externalId);
    if (comment) {
      explicacao = `${comment.slice(0, 900)}${comment.length > 900 ? '...' : ''}\n\n(${parsed.baseExplicacao})`;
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
    materiaSugerida: parsed.materiaSugerida,
  };
}

const DEFAULT_HUB_SLUGS = [
  'portugues',
  'direito-constitucional',
  'direito-administrativo',
  'raciocinio-logico',
  'informatica',
  'administracao-publica',
  'direito-penal',
  'contabilidade-geral',
  'enfermagem',
  'pedagogia',
  'direito-civil',
  'direito-processual-civil',
  'direito-tributario',
  'engenharia-civil',
  'seguranca-da-informacao',
  'etica-no-servico-publico',
];

export { DEFAULT_HUB_SLUGS as DEFAULT_AUTO_MATERIA_SLUGS };

function matchMateriaSlug(
  requestedMateria: string,
  available: Array<{ slug: string; nome: string }>
): string[] {
  const norm = normalizeCmp(requestedMateria);
  if (!norm) return [];
  const exact = available.filter((m) => normalizeCmp(m.nome) === norm || m.slug === norm.replace(/\s+/g, '-'));
  if (exact.length) return exact.map((m) => m.slug);

  const partial = available.filter((m) => {
    const mn = normalizeCmp(m.nome);
    return mn.includes(norm) || norm.includes(mn);
  });
  return partial.slice(0, 3).map((m) => m.slug);
}

function mapBancaSlug(banca: string): string {
  const n = normalizeCmp(banca);
  if (n.includes('fgv')) return 'fgv';
  if (n.includes('cebraspe') || n.includes('cespe')) return 'cespe-cebraspe';
  if (n.includes('fcc')) return 'fcc';
  if (n.includes('vunesp')) return 'vunesp';
  if (n.includes('aocp')) return 'instituto-aocp';
  if (n.includes('ibfc')) return 'ibfc';
  if (n.includes('cesgranrio')) return 'cesgranrio';
  if (n.includes('iades')) return 'iades';
  if (n.includes('quadrix')) return 'quadrix';
  if (n.includes('idecan')) return 'idecan';
  return '';
}

export async function extractFromEstudeGratisUrls(
  urls: string[],
  options: {
    cargo?: string;
    materia?: string;
    bancas?: string[];
    maxItems?: number;
    includeComments?: boolean;
    page?: number;
    startSlugIndex?: number;
  } = {}
): Promise<{ items: EstudeGratisExtractedItem[]; sourceUrls: string[]; usedSlug?: string; usedPage?: number }> {
  const maxItems = Math.min(Math.max(Number(options.maxItems) || 35, 1), 80);
  const pageNum = Math.min(Math.max(Math.floor(Number(options.page) || 1), 1), 50);
  const discoveredQuestionUrls: string[] = [];
  const seenQuestions = new Set<string>();
  const sourceUrls: string[] = [];
  let usedSlug = '';

  const pushQuestionUrl = (u: string): void => {
    const clean = u.replace(/^http:/i, 'https:');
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
    const path = parsed.pathname.replace(/\/+$/, '');

    if (/^\/questao-de-concurso\/\d+$/i.test(path)) {
      pushQuestionUrl(safeUrl);
      continue;
    }

    const { text } = await fetchEstudeGratisText(safeUrl, 8500);
    if (!text) continue;
    const listing = parseEstudeGratisListingHtml(text);
    listing.questionUrls.forEach(pushQuestionUrl);

    const isRootHub =
      path === '' || path === '/questoes' || path === '/questoes-de-concurso';
    if (isRootHub || listing.questionUrls.length === 0) {
      let slugs = options.materia ? matchMateriaSlug(options.materia, listing.materias) : [];
      if (!slugs.length) {
        const startIdx = Math.abs(Math.floor(Number(options.startSlugIndex) || 0)) % DEFAULT_HUB_SLUGS.length;
        slugs = [
          ...DEFAULT_HUB_SLUGS.slice(startIdx),
          ...DEFAULT_HUB_SLUGS.slice(0, startIdx),
        ];
      }
      usedSlug = slugs[0] || '';
      const bancaSlug = options.bancas?.length ? mapBancaSlug(options.bancas[0]) : '';
      const pagQuery = pageNum > 1 ? `?pag=${pageNum}` : '';
      const targetListingUrls = slugs.slice(0, 4).map((slug) =>
        bancaSlug
          ? `https://www.estudegratis.com.br/questoes-de-concurso/materia/${slug}/banca/${bancaSlug}${pagQuery}`
          : `https://www.estudegratis.com.br/questoes-de-concurso/materia/${slug}${pagQuery}`
      );
      const subPages = await Promise.allSettled(
        targetListingUrls.map((u) => fetchEstudeGratisText(u, 7500))
      );
      for (const sp of subPages) {
        if (sp.status === 'fulfilled' && sp.value.text) {
          sourceUrls.push(sp.value.finalUrl);
          const subListing = parseEstudeGratisListingHtml(sp.value.text);
          subListing.questionUrls.forEach(pushQuestionUrl);
        }
      }
    }
  }

  const targetUrls = discoveredQuestionUrls.slice(0, maxItems);
  const items: EstudeGratisExtractedItem[] = [];
  const batchSize = 6;
  for (let i = 0; i < targetUrls.length; i += batchSize) {
    const batch = targetUrls.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map((qUrl) =>
        fetchEstudeGratisQuestion(qUrl, {
          cargo: options.cargo,
          materia: options.materia,
          includeComments: options.includeComments,
        })
      )
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        items.push(r.value);
      }
    }
  }

  return {
    items,
    sourceUrls: [...new Set(sourceUrls)].slice(0, 20),
    usedSlug,
    usedPage: pageNum,
  };
}

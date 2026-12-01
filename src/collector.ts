import { GoogleGenAI, Type } from '@google/genai';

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
  quantidade?: number;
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
        description: 'Lista com 2 a 5 alternativas (sem prefixo A), B), etc.). Para Certo/Errado use ["Certo", "Errado"].',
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
        description: 'Nome completo da prova/concurso onde a questão foi aplicada (ex: "PMERJ — Soldado Policial Militar (2024)" ou "TRT 2ª Região — Analista Judiciário"). Obrigatório.',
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

function isDuplicateQuestion(enunciado: string, existing: CatalogQuestaoInput[]): boolean {
  const norm = normalizeText(enunciado);
  if (!norm) return false;
  const prefix = norm.slice(0, 90);
  const tokens = norm.split(' ').filter((w) => w.length >= 4);
  return existing.some((q) => {
    const qNorm = normalizeText(q.enunciado);
    if (!qNorm) return false;
    if (qNorm === norm || (prefix.length >= 30 && qNorm.includes(prefix))) {
      return true;
    }
    if (tokens.length >= 6) {
      const qTokens = new Set(qNorm.split(' ').filter((w) => w.length >= 4));
      const overlap = tokens.filter((t) => qTokens.has(t)).length / tokens.length;
      if (overlap >= 0.85) return true;
    }
    return false;
  });
}

function linkAndNormalizeCandidates(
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
          .map((a) => String(a || '').replace(/^[A-Ea-e]\)\s*/, '').trim())
          .filter((a) => Boolean(a) && !/alternativa [a-e] no caderno/i.test(a))
          .slice(0, 5)
      : [];
    if (rawAlts.length < 2) continue;

    const rawGab = String(item.gabarito || 'A').trim().toUpperCase().slice(0, 1);
    const maxLetterIdx = rawAlts.length - 1;
    const gabIdx = letters.indexOf(rawGab as 'A' | 'B' | 'C' | 'D' | 'E');
    const gabarito = letters[gabIdx >= 0 && gabIdx <= maxLetterIdx ? gabIdx : 0];

    const banca = String(item.banca || '').trim().slice(0, 120) || 'Banca não informada';
    const prova = String(item.prova || '').trim().slice(0, 240) || 'Prova oficial não especificada';
    const ano = String(item.ano || '').trim().slice(0, 20);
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
      matchedCargoId: matchedCargo ? matchedCargo.id : '',
      matchedMateriaId: matchedMateria ? matchedMateria.id : '',
      isNewCargo: !matchedCargo,
      isNewMateria: !matchedMateria,
      possibleDuplicate: isDuplicateQuestion(enunciado, catalog.questoes),
    });
  }

  return out;
}

async function normalizeToStructuredJson(
  ai: GoogleGenAI,
  sourceMaterial: string,
  catalog: CatalogSnapshot,
  hints: { bancas?: string[]; cargo?: string; materia?: string; ano?: string; quantidade: number; sourceUrls?: string[] }
): Promise<Array<Record<string, unknown>>> {
  const catalogContext = buildCatalogContext(catalog);
  const prompt = [
    'Converta o material de questões de concursos abaixo em um array JSON estrito.',
    'REGRAS OBRIGATÓRIAS:',
    '1. Extraia no máximo ' + hints.quantidade + ' questões completas e reais presentes no material.',
    '2. TODA questão DEVE citar explicitamente a "banca" (ex: FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio) e a "prova" (concurso, órgão e nome/tipo da prova em que a questão estava presente, ex: "TRT 2ª Região — Analista Judiciário").',
    '3. Nunca invente uma prova ou banca falsa; use exatamente a banca e prova indicadas no material.',
    '4. Para questões estilo Cebraspe Certo/Errado, use alternativas ["Certo", "Errado"] e gabarito "A" (Certo) ou "B" (Errado).',
    '5. Transcreva SEMPRE o enunciado e todas as alternativas por completo no JSON; NUNCA responda "consulte o PDF" ou "alternativa no caderno".',
    '6. Em cargoSugerido e materiaSugerida, reutilize exatamente o nome de um cargo/matéria existente abaixo quando corresponder; caso contrário, proponha um nome claro e padronizado.',
    hints.bancas?.length ? `Bancas desejadas: ${hints.bancas.join(', ')}` : '',
    hints.cargo ? `Cargo alvo sugerido: ${hints.cargo}` : '',
    hints.materia ? `Matéria alvo sugerida: ${hints.materia}` : '',
    hints.ano ? `Ano de referência: ${hints.ano}` : '',
    hints.sourceUrls?.length ? `Fontes web encontradas:\n${hints.sourceUrls.slice(0, 8).join('\n')}` : '',
    '',
    catalogContext,
    '',
    'MATERIAL EXTRAÍDO:',
    sourceMaterial.slice(0, 60000),
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'Você é um especialista em organização de bancos de questões de concursos públicos brasileiros. Responda somente com JSON válido seguindo o schema.',
      responseMimeType: 'application/json',
      responseSchema: EXTRACTION_SCHEMA,
    },
  });

  const text = (response.text ?? '[]').trim();
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [];
}

function mapGeminiError(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY')) {
    throw Object.assign(new Error(msg), { status: 503 });
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    throw Object.assign(
      new Error('Chave da API Gemini inválida ou sem permissão. Verifique GEMINI_API_KEY em Settings > Secrets.'),
      { status: 503 }
    );
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    throw Object.assign(
      new Error('Limite de requisições da API Gemini atingido no momento. Tente novamente em instantes.'),
      { status: 429 }
    );
  }
  const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 502;
  throw Object.assign(new Error(`Falha ao coletar questões: ${msg}`), { status });
}

export async function collectQuestions(req: CollectRequest): Promise<{
  candidates: CollectedCandidate[];
  sources: Array<{ title: string; uri: string }>;
}> {
  const mode = req.mode;
  if (!['search', 'url', 'text_pdf'].includes(mode)) {
    throw Object.assign(new Error('Modo de coleta inválido.'), { status: 400 });
  }
  const catalog: CatalogSnapshot = {
    cargos: Array.isArray(req.catalog?.cargos) ? req.catalog.cargos.slice(0, 200) : [],
    materias: Array.isArray(req.catalog?.materias) ? req.catalog.materias.slice(0, 1000) : [],
    questoes: Array.isArray(req.catalog?.questoes) ? req.catalog.questoes.slice(0, 2000) : [],
  };
  const quantidade = Math.max(1, Math.min(15, Math.round(Number(req.quantidade) || 5)));
  const ai = getAiClient();

  try {
    if (mode === 'search') {
      const bancas = Array.isArray(req.bancas)
        ? req.bancas.map((b) => String(b).trim()).filter(Boolean).slice(0, 8)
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

      const searchPrompt = [
        `Pesquise na web ${quantidade} questões reais de concursos públicos brasileiros já aplicadas em provas oficiais.`,
        bancas.length ? `Bancas organizadoras prioritárias: ${bancas.join(', ')}.` : 'Bancas brasileiras variadas (FGV, Cebraspe, FCC, Vunesp, Instituto AOCP, IBFC, Cesgranrio).',
        cargo ? `Cargo / área relacionada: ${cargo}.` : '',
        materia ? `Matéria / disciplina: ${materia}.` : '',
        ano ? `Ano preferencial: ${ano}.` : '',
        tema ? `Assunto específico: ${tema}.` : '',
        '',
        'Para CADA questão encontrada, transcreva obrigatoriamente:',
        '- Banca organizadora',
        '- Nome completo da prova / concurso / órgão e ano em que ela foi aplicada',
        '- Cargo e matéria da prova',
        '- Enunciado completo',
        '- Todas as alternativas (ou Certo/Errado no padrão Cebraspe)',
        '- Gabarito oficial e breve explicação',
        '- URL da fonte encontrada',
      ]
        .filter(Boolean)
        .join('\n');

      const searchResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: searchPrompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const chunks =
        searchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources = chunks
        .map((c) => c.web)
        .filter((w): w is { uri: string; title?: string } => Boolean(w?.uri))
        .map((w) => ({
          uri: sanitizeHttpUrl(w.uri),
          title: String(w.title || w.uri).slice(0, 140),
        }))
        .filter((s) => Boolean(s.uri));

      const rawText = (searchResponse.text ?? '').trim();
      if (!rawText) {
        throw Object.assign(new Error('Nenhuma questão encontrada para os critérios informados.'), { status: 404 });
      }

      const structured = await normalizeToStructuredJson(ai, rawText, catalog, {
        bancas,
        cargo,
        materia,
        ano,
        quantidade,
        sourceUrls: sources.map((s) => s.uri),
      });

      const candidates = linkAndNormalizeCandidates(
        structured,
        catalog,
        sources.map((s) => s.uri)
      );
      return { candidates, sources };
    }

    if (mode === 'url') {
      const safeUrl = validatePublicHttpUrl(req.url || '');
      const cargo = String(req.cargo || '').trim().slice(0, 120);
      const materia = String(req.materia || '').trim().slice(0, 120);

      const urlPrompt = [
        `Acesse e leia o conteúdo da página ${safeUrl}.`,
        `Extraia até ${quantidade} questões de concurso público presentes nesta página.`,
        cargo ? `Cargo de referência (caso a página não cite): ${cargo}.` : '',
        materia ? `Matéria de referência (caso a página não cite): ${materia}.` : '',
        'Transcreva banca, nome completo da prova/concurso, ano, enunciado completo, alternativas, gabarito oficial e explicação.',
      ]
        .filter(Boolean)
        .join('\n');

      const urlResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: urlPrompt,
        config: {
          tools: [{ urlContext: {} }],
        },
      });

      const extractedText = (urlResponse.text ?? '').trim();
      if (!extractedText) {
        throw Object.assign(new Error('Não foi possível extrair questões desta URL.'), { status: 422 });
      }

      const structured = await normalizeToStructuredJson(ai, extractedText, catalog, {
        cargo,
        materia,
        quantidade,
        sourceUrls: [safeUrl],
      });

      const candidates = linkAndNormalizeCandidates(structured, catalog, [safeUrl]);
      return {
        candidates,
        sources: [{ title: safeUrl, uri: safeUrl }],
      };
    }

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
    const extractionPrompt = [
      `Extraia até ${quantidade} questões de concurso público do conteúdo fornecido.`,
      'REGRAS OBRIGATÓRIAS:',
      '1. Toda questão DEVE conter banca e prova (nome do concurso/órgão/caderno onde estava presente).',
      '2. Se o PDF ou texto contiver cabeçalho da prova (banca, órgão, cargo, ano), utilize essas informações em todas as questões extraídas.',
      '3. Se o gabarito estiver ao final do documento/texto ou implícito, associe-o corretamente e gere uma explicação didática objetiva.',
      '4. Relacione cada questão ao cargo e matéria mais adequados (reutilizando nomes existentes abaixo quando compatível).',
      bancas.length ? `Banca informada pelo admin: ${bancas.join(', ')}.` : '',
      cargo ? `Cargo informado pelo admin: ${cargo}.` : '',
      materia ? `Matéria informada pelo admin: ${materia}.` : '',
      ano ? `Ano informado pelo admin: ${ano}.` : '',
      '',
      catalogContext,
      rawText ? `\nTEXTO COLADO PELO ADMIN:\n${rawText.slice(0, 60000)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (pdfBase64) {
      const cleanedBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: cleanedBase64,
        },
      });
    }
    parts.push({ text: extractionPrompt });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        systemInstruction:
          'Você é um extrator rigoroso de questões de provas de concurso público. Responda apenas com JSON válido seguindo o schema.',
        responseMimeType: 'application/json',
        responseSchema: EXTRACTION_SCHEMA,
      },
    });

    const jsonText = (response.text ?? '[]').trim();
    const parsed = JSON.parse(jsonText);
    const structured = Array.isArray(parsed) ? parsed : [];
    const candidates = linkAndNormalizeCandidates(structured, catalog, []);
    return { candidates, sources: [] };
  } catch (err) {
    if (err && typeof (err as { status?: number }).status === 'number' && (err as { status: number }).status < 500) {
      throw err;
    }
    mapGeminiError(err);
  }
}

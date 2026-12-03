#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  fetchEstudeGratisQuestion,
  parseEstudeGratisListingHtml,
  filterAndDeduplicateCandidates,
} = require('../server/collector.cjs');

const SEED_PATH = path.join(__dirname, '..', 'seed.json');

const NEW_CARGOS = [
  {
    id: 'cargo_agente_policia',
    nome: 'Agente de Polícia / Investigador',
    descricao: 'Carreiras policiais civis, federais e segurança pública.',
  },
  {
    id: 'cargo_tecnico_judiciario',
    nome: 'Técnico e Analista Judiciário',
    descricao: 'Tribunais estaduais, federais, do trabalho, eleitorais e Ministério Público.',
  },
  {
    id: 'cargo_auditor_fiscal',
    nome: 'Auditor Fiscal / Contador Público',
    descricao: 'Carreiras fiscais, tributárias, contabilidade pública e controle externo.',
  },
  {
    id: 'cargo_assistente_adm',
    nome: 'Assistente e Técnico Administrativo',
    descricao: 'Cargos administrativos de nível médio em órgãos, autarquias e prefeituras.',
  },
  {
    id: 'cargo_analista_ti',
    nome: 'Analista de Tecnologia da Informação (TI)',
    descricao: 'Cargos públicos na área de desenvolvimento, redes, dados e segurança da informação.',
  },
  {
    id: 'cargo_engenheiro_civil',
    nome: 'Engenheiro Civil / Analista de Obras',
    descricao: 'Cargos de engenharia civil, infraestrutura, saneamento e fiscalização de obras.',
  },
];

const EXTRA_MATERIAS = [
  // Analista Administrativo (novas matérias)
  { id: 'mat_admpub_analista', nome: 'Administração Pública', cargoId: 'cargo_analista' },
  { id: 'mat_info_analista', nome: 'Informática', cargoId: 'cargo_analista' },

  // Técnico de Enfermagem (nova matéria)
  { id: 'mat_saude_tecnico', nome: 'Saúde Pública e Legislação do SUS', cargoId: 'cargo_tecnico' },

  // Professor de Ensino Fundamental (nova matéria)
  { id: 'mat_edu_prof', nome: 'Educação e Didática', cargoId: 'cargo_professor' },

  // Agente de Polícia / Investigador
  { id: 'mat_pol_port', nome: 'Língua Portuguesa', cargoId: 'cargo_agente_policia' },
  { id: 'mat_pol_const', nome: 'Direito Constitucional', cargoId: 'cargo_agente_policia' },
  { id: 'mat_pol_penal', nome: 'Direito Penal', cargoId: 'cargo_agente_policia' },
  { id: 'mat_pol_procpenal', nome: 'Direito Processual Penal', cargoId: 'cargo_agente_policia' },
  { id: 'mat_pol_info', nome: 'Informática', cargoId: 'cargo_agente_policia' },

  // Técnico e Analista Judiciário
  { id: 'mat_jud_port', nome: 'Língua Portuguesa', cargoId: 'cargo_tecnico_judiciario' },
  { id: 'mat_jud_const', nome: 'Direito Constitucional', cargoId: 'cargo_tecnico_judiciario' },
  { id: 'mat_jud_adm', nome: 'Direito Administrativo', cargoId: 'cargo_tecnico_judiciario' },
  { id: 'mat_jud_civil', nome: 'Direito Civil', cargoId: 'cargo_tecnico_judiciario' },
  { id: 'mat_jud_proccivil', nome: 'Direito Processual Civil', cargoId: 'cargo_tecnico_judiciario' },
  { id: 'mat_jud_trab', nome: 'Direito do Trabalho', cargoId: 'cargo_tecnico_judiciario' },

  // Auditor Fiscal / Contador Público
  { id: 'mat_fisc_contab', nome: 'Contabilidade Geral e Pública', cargoId: 'cargo_auditor_fiscal' },
  { id: 'mat_fisc_trib', nome: 'Direito Tributário', cargoId: 'cargo_auditor_fiscal' },
  { id: 'mat_fisc_afo', nome: 'Administração Financeira e Orçamentária (AFO)', cargoId: 'cargo_auditor_fiscal' },
  { id: 'mat_fisc_econ', nome: 'Economia e Finanças Públicas', cargoId: 'cargo_auditor_fiscal' },
  { id: 'mat_fisc_adm', nome: 'Direito Administrativo', cargoId: 'cargo_auditor_fiscal' },

  // Assistente e Técnico Administrativo
  { id: 'mat_assist_port', nome: 'Língua Portuguesa', cargoId: 'cargo_assistente_adm' },
  { id: 'mat_assist_admgeral', nome: 'Administração Geral e de Materiais', cargoId: 'cargo_assistente_adm' },
  { id: 'mat_assist_arq', nome: 'Arquivologia', cargoId: 'cargo_assistente_adm' },
  { id: 'mat_assist_etica', nome: 'Ética na Administração Pública', cargoId: 'cargo_assistente_adm' },
  { id: 'mat_assist_rlm', nome: 'Raciocínio Lógico', cargoId: 'cargo_assistente_adm' },

  // Analista de TI
  { id: 'mat_ti_engsoft', nome: 'Engenharia de Software', cargoId: 'cargo_analista_ti' },
  { id: 'mat_ti_bd', nome: 'Banco de Dados', cargoId: 'cargo_analista_ti' },
  { id: 'mat_ti_seg', nome: 'Segurança da Informação', cargoId: 'cargo_analista_ti' },
  { id: 'mat_ti_redes', nome: 'Redes de Computadores', cargoId: 'cargo_analista_ti' },
  { id: 'mat_ti_sis', nome: 'Sistemas de Informação', cargoId: 'cargo_analista_ti' },

  // Engenheiro Civil / Analista de Obras
  { id: 'mat_eng_civil', nome: 'Engenharia Civil', cargoId: 'cargo_engenheiro_civil' },
  { id: 'mat_eng_amb', nome: 'Engenharia Ambiental e Sanitária', cargoId: 'cargo_engenheiro_civil' },
  { id: 'mat_eng_adm', nome: 'Direito Administrativo e Licitações', cargoId: 'cargo_engenheiro_civil' },
];

// Alvos estruturados para distribuir questões reais por cargo e matéria
const CRAWL_TARGETS = [
  // Analista Administrativo
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/portugues/banca/fgv', cargoId: 'cargo_analista', materiaId: 'mat_port_analista', take: 8 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/raciocinio-logico/banca/fgv', cargoId: 'cargo_analista', materiaId: 'mat_mat_analista', take: 8 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-administrativo/banca/fgv', cargoId: 'cargo_analista', materiaId: 'mat_diradm_analista', take: 8 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/administracao-publica', cargoId: 'cargo_analista', materiaId: 'mat_admpub_analista', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/informatica/banca/vunesp', cargoId: 'cargo_analista', materiaId: 'mat_info_analista', take: 8 },

  // Técnico de Enfermagem
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/enfermagem', cargoId: 'cargo_tecnico', materiaId: 'mat_enf_tecnico', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/enfermagem/banca/ibfc', cargoId: 'cargo_tecnico', materiaId: 'mat_enf_tecnico', take: 8 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/vigilancia-sanitaria-politica-de-saude-servico-unico-de-saude-sus', cargoId: 'cargo_tecnico', materiaId: 'mat_saude_tecnico', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/portugues/banca/ibfc', cargoId: 'cargo_tecnico', materiaId: 'mat_port_tecnico', take: 8 },

  // Professor de Ensino Fundamental
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/pedagogia', cargoId: 'cargo_professor', materiaId: 'mat_ped_prof', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/pedagogia/banca/vunesp', cargoId: 'cargo_professor', materiaId: 'mat_ped_prof', take: 8 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/educacao', cargoId: 'cargo_professor', materiaId: 'mat_edu_prof', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/portugues/banca/vunesp', cargoId: 'cargo_professor', materiaId: 'mat_port_prof', take: 8 },

  // Agente de Polícia / Investigador
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/portugues/banca/cespe-cebraspe', cargoId: 'cargo_agente_policia', materiaId: 'mat_pol_port', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-constitucional/banca/cespe-cebraspe', cargoId: 'cargo_agente_policia', materiaId: 'mat_pol_const', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-penal', cargoId: 'cargo_agente_policia', materiaId: 'mat_pol_penal', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-processual-penal', cargoId: 'cargo_agente_policia', materiaId: 'mat_pol_procpenal', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/informatica/banca/cespe-cebraspe', cargoId: 'cargo_agente_policia', materiaId: 'mat_pol_info', take: 10 },

  // Técnico e Analista Judiciário
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/portugues/banca/fcc', cargoId: 'cargo_tecnico_judiciario', materiaId: 'mat_jud_port', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-constitucional/banca/fcc', cargoId: 'cargo_tecnico_judiciario', materiaId: 'mat_jud_const', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-administrativo/banca/fcc', cargoId: 'cargo_tecnico_judiciario', materiaId: 'mat_jud_adm', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-civil', cargoId: 'cargo_tecnico_judiciario', materiaId: 'mat_jud_civil', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-processual-civil', cargoId: 'cargo_tecnico_judiciario', materiaId: 'mat_jud_proccivil', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-do-trabalho', cargoId: 'cargo_tecnico_judiciario', materiaId: 'mat_jud_trab', take: 10 },

  // Auditor Fiscal / Contador Público
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/contabilidade-geral', cargoId: 'cargo_auditor_fiscal', materiaId: 'mat_fisc_contab', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/contabilidade-publica', cargoId: 'cargo_auditor_fiscal', materiaId: 'mat_fisc_contab', take: 8 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-tributario', cargoId: 'cargo_auditor_fiscal', materiaId: 'mat_fisc_trib', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/administracao-financeira-e-orcamentaria-afo', cargoId: 'cargo_auditor_fiscal', materiaId: 'mat_fisc_afo', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/economia', cargoId: 'cargo_auditor_fiscal', materiaId: 'mat_fisc_econ', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-administrativo/banca/cesgranrio', cargoId: 'cargo_auditor_fiscal', materiaId: 'mat_fisc_adm', take: 8 },

  // Assistente e Técnico Administrativo
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/portugues/banca/instituto-aocp', cargoId: 'cargo_assistente_adm', materiaId: 'mat_assist_port', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/administracao-geral', cargoId: 'cargo_assistente_adm', materiaId: 'mat_assist_admgeral', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/arquivologia', cargoId: 'cargo_assistente_adm', materiaId: 'mat_assist_arq', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/etica-na-administracao-publica', cargoId: 'cargo_assistente_adm', materiaId: 'mat_assist_etica', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/raciocinio-logico', cargoId: 'cargo_assistente_adm', materiaId: 'mat_assist_rlm', take: 10 },

  // Analista de TI
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/engenharia-de-software', cargoId: 'cargo_analista_ti', materiaId: 'mat_ti_engsoft', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/banco-de-dados', cargoId: 'cargo_analista_ti', materiaId: 'mat_ti_bd', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/seguranca-da-informacao', cargoId: 'cargo_analista_ti', materiaId: 'mat_ti_seg', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/redes-de-computadores', cargoId: 'cargo_analista_ti', materiaId: 'mat_ti_redes', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/sistemas-de-informacao', cargoId: 'cargo_analista_ti', materiaId: 'mat_ti_sis', take: 10 },

  // Engenheiro Civil / Analista de Obras
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/engenharia-civil', cargoId: 'cargo_engenheiro_civil', materiaId: 'mat_eng_civil', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/engenharia-ambiental', cargoId: 'cargo_engenheiro_civil', materiaId: 'mat_eng_amb', take: 10 },
  { url: 'https://www.estudegratis.com.br/questoes-de-concurso/materia/direito-administrativo/banca/quadrix', cargoId: 'cargo_engenheiro_civil', materiaId: 'mat_eng_adm', take: 8 },
];

async function fetchText(url) {
  const resp = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) return '';
  return await resp.text();
}

async function main() {
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));

  // 1. Mantém cargos atuais e remove apenas questões anteriores de eg_ caso re-execute
  const existingBaseQuestoes = (seed.questoes || []).filter(
    (q) => !String(q.id || '').startsWith('eg_')
  );

  const cargoMap = new Map((seed.cargos || []).map((c) => [c.id, c]));
  for (const nc of NEW_CARGOS) {
    if (!cargoMap.has(nc.id)) {
      cargoMap.set(nc.id, nc);
    }
  }

  const materiaMap = new Map((seed.materias || []).map((m) => [m.id, m]));
  for (const nm of EXTRA_MATERIAS) {
    if (!materiaMap.has(nm.id)) {
      materiaMap.set(nm.id, nm);
    }
  }

  const seenExternalIds = new Set();
  const pendingJobs = [];

  console.log(`Coletando listagens de ${CRAWL_TARGETS.length} filtros em estudegratis.com.br...`);

  for (let i = 0; i < CRAWL_TARGETS.length; i += 6) {
    const batch = CRAWL_TARGETS.slice(i, i + 6);
    const htmls = await Promise.all(batch.map((t) => fetchText(t.url).catch(() => '')));
    for (let j = 0; j < batch.length; j++) {
      const target = batch[j];
      const html = htmls[j];
      if (!html) continue;
      const listing = parseEstudeGratisListingHtml(html);
      let picked = 0;
      for (const qUrl of listing.questionUrls) {
        if (picked >= target.take) break;
        const m = qUrl.match(/questao-de-concurso\/(\d+)/);
        const extId = m ? m[1] : '';
        if (!extId || seenExternalIds.has(extId)) continue;
        seenExternalIds.add(extId);
        pendingJobs.push({
          qUrl,
          extId,
          cargoId: target.cargoId,
          materiaId: target.materiaId,
        });
        picked++;
      }
    }
  }

  console.log(`Encontradas ${pendingJobs.length} questões distintas para extrair. Baixando detalhes e comentários...`);

  const rawExtracted = [];
  for (let i = 0; i < pendingJobs.length; i += 8) {
    const batch = pendingJobs.slice(i, i + 8);
    const results = await Promise.allSettled(
      batch.map(async (job) => {
        const cargoObj = cargoMap.get(job.cargoId);
        const materiaObj = materiaMap.get(job.materiaId);
        const item = await fetchEstudeGratisQuestion(job.qUrl, {
          cargo: cargoObj?.nome,
          materia: materiaObj?.nome,
          includeComments: true,
        });
        if (!item) return null;
        return {
          ...item,
          targetCargoId: job.cargoId,
          targetMateriaId: job.materiaId,
        };
      })
    );
    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        rawExtracted.push(r.value);
      }
    }
    process.stdout.write(`\rProgresso: ${Math.min(i + batch.length, pendingJobs.length)}/${pendingJobs.length} | Extraídas: ${rawExtracted.length}`);
  }
  console.log('');

  // Deduplicação contra questões existentes e entre si usando o filtro oficial da plataforma
  const candidatesInput = rawExtracted.map((item, idx) => ({
    tempId: `eg_${item.externalId}_${idx}`,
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
    matchedCargoId: item.targetCargoId,
    matchedMateriaId: item.targetMateriaId,
    isNewCargo: false,
    isNewMateria: false,
    possibleDuplicate: false,
    _externalId: item.externalId,
  }));

  const { candidates, stats } = filterAndDeduplicateCandidates(
    candidatesInput,
    existingBaseQuestoes,
    true
  );

  const newQuestoes = candidates.map((c) => {
    const extId = c._externalId || c.tempId.replace(/^eg_(\d+)_.*/, '$1');
    return {
      id: `eg_${extId}`,
      cargoId: c.matchedCargoId,
      materiaId: c.matchedMateriaId,
      banca: c.banca,
      ano: c.ano || '2024',
      enunciado: c.enunciado,
      alternativas: c.alternativas,
      gabarito: c.gabarito,
      explicacao: c.explicacao,
      prova: c.prova,
      fonte: c.fonte,
    };
  });

  const finalSeed = {
    cargos: [...cargoMap.values()],
    materias: [...materiaMap.values()],
    questoes: [...existingBaseQuestoes, ...newQuestoes],
  };

  // Garante limite confortável abaixo do teto de 750 KB do catálogo
  let jsonStr = JSON.stringify(finalSeed, null, 2);
  if (Buffer.byteLength(jsonStr, 'utf8') > 700000) {
    jsonStr = JSON.stringify(finalSeed);
  }

  fs.writeFileSync(SEED_PATH, jsonStr + '\n', 'utf8');
  const bytes = Buffer.byteLength(jsonStr, 'utf8');

  console.log('--- RESUMO DA EXTRAÇÃO ---');
  console.log('Cargos totais:', finalSeed.cargos.length);
  console.log('Matérias totais:', finalSeed.materias.length);
  console.log('Questões base:', existingBaseQuestoes.length);
  console.log('Novas questões extraídas:', newQuestoes.length);
  console.log('Duplicadas removidas:', stats.totalRemoved);
  console.log('Total final de questões:', finalSeed.questoes.length);
  console.log('Tamanho do seed.json:', Math.round(bytes / 1024), 'KB');

  for (const c of finalSeed.cargos) {
    const count = finalSeed.questoes.filter((q) => q.cargoId === c.id).length;
    console.log(`  - ${c.nome}: ${count} questões`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

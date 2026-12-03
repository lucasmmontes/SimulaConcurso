const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

function buildPublicSummary() {
  const seedPath = path.join(ROOT, 'seed.json');
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const cargos = Array.isArray(seed.cargos) ? seed.cargos : [];
  const materias = Array.isArray(seed.materias) ? seed.materias : [];
  const questoes = Array.isArray(seed.questoes) ? seed.questoes : [];

  const countsByCargo = {};
  const countsByMateria = {};
  let estudeGratisCount = 0;

  for (const q of questoes) {
    if (q && q.cargoId) countsByCargo[q.cargoId] = (countsByCargo[q.cargoId] || 0) + 1;
    if (q && q.materiaId) countsByMateria[q.materiaId] = (countsByMateria[q.materiaId] || 0) + 1;
    if (q && String(q.id || '').startsWith('eg_')) estudeGratisCount++;
  }

  const summary = {
    cargos,
    materias,
    questoesCount: questoes.length,
    estudeGratisCount,
    countsByCargo,
    countsByMateria,
  };

  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(PUBLIC_DIR, 'public-summary.json'),
    JSON.stringify(summary),
    'utf8'
  );
}

async function ensureNewsFallback() {
  const outPath = path.join(PUBLIC_DIR, 'news-fallback.json');
  const forceRefresh = process.argv.includes('--refresh-news');
  if (fs.existsSync(outPath) && !forceRefresh) {
    return;
  }

  const newsBundlePath = path.join(ROOT, 'server', 'news.cjs');
  if (fs.existsSync(newsBundlePath)) {
    try {
      const { fetchConcursoNews } = require(newsBundlePath);
      const data = await Promise.race([
        fetchConcursoNews({ forceRefresh: true }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3500)),
      ]);
      if (data && Array.isArray(data.items) && data.items.length > 0) {
        fs.writeFileSync(
          outPath,
          JSON.stringify({
            items: data.items,
            sources: Array.isArray(data.sources) ? data.sources : [],
            updatedAt: data.updatedAt || new Date().toISOString(),
          }),
          'utf8'
        );
        return;
      }
    } catch {
      // Ignora erro de rede no momento do build e garante fallback mínimo válido
    }
  }

  if (!fs.existsSync(outPath)) {
    fs.writeFileSync(
      outPath,
      JSON.stringify({
        items: [],
        sources: [],
        updatedAt: new Date().toISOString(),
      }),
      'utf8'
    );
  }
}

async function ensureConcursosFallback() {
  const outPath = path.join(PUBLIC_DIR, 'concursos-fallback.json');
  const forceRefresh = process.argv.includes('--refresh-news');
  if (fs.existsSync(outPath) && !forceRefresh) {
    return;
  }

  const concursosBundlePath = path.join(ROOT, 'server', 'concursos.cjs');
  if (fs.existsSync(concursosBundlePath)) {
    try {
      const { fetchConcursosAbertos } = require(concursosBundlePath);
      const data = await Promise.race([
        fetchConcursosAbertos({ forceRefresh: true, skipDetailEnrich: true }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5500)),
      ]);
      if (data && Array.isArray(data.items) && data.items.length > 0) {
        fs.writeFileSync(
          outPath,
          JSON.stringify({
            items: data.items,
            sources: Array.isArray(data.sources) ? data.sources : [],
            phaseCounts: data.phaseCounts || {},
            recentChanges: Array.isArray(data.recentChanges) ? data.recentChanges : [],
            changesDetectedNow: Number(data.changesDetectedNow) || 0,
            autoRefreshIntervalMs: Number(data.autoRefreshIntervalMs) || 300000,
            updatedAt: data.updatedAt || new Date().toISOString(),
          }),
          'utf8'
        );
        return;
      }
    } catch {
      // Ignora erro de rede no momento do build e garante fallback mínimo válido
    }
  }

  if (!fs.existsSync(outPath)) {
    fs.writeFileSync(
      outPath,
      JSON.stringify({
        items: [],
        sources: [],
        phaseCounts: {},
        recentChanges: [],
        changesDetectedNow: 0,
        autoRefreshIntervalMs: 300000,
        updatedAt: new Date().toISOString(),
      }),
      'utf8'
    );
  }
}

async function main() {
  buildPublicSummary();
  await ensureNewsFallback();
  await ensureConcursosFallback();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

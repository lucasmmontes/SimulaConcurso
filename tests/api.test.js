const test=require('node:test'),assert=require('node:assert/strict'),request=require('supertest');
const {createApp}=require('../app');const {createDemo}=require('./demo');
function setup(){const demo=createDemo();return {demo,app:createApp({services:()=>demo})};}
test('contas isoladas e resultado é calculado pelo servidor',async()=>{
  const {app}=setup(),a=request.agent(app),b=request.agent(app);
  assert.equal((await a.get('/api/results')).status,401);
  assert.equal((await a.get('/api/catalog')).status,401);
  assert.equal((await a.post('/api/catalog/reset').send({version:1})).status,403);
  assert.equal((await a.post('/api/register').send({email:'a@exemplo.com',password:'senha-forte-123'})).status,200);
  assert.equal((await b.post('/api/register').send({email:'b@exemplo.com',password:'senha-forte-123'})).status,200);
  const cat=(await a.get('/api/catalog')).body.catalog;
  const all=cat.questoes.filter(q=>q.cargoId==='cargo_pmerj_soldado_2024');assert.equal(all.length,48);
  let q=all[0];const result=await a.post('/api/results').send({modo:'treino',tempoTotal:20,answers:[{id:q.id,resposta:q.gabarito}]});assert.equal(result.status,201);assert.equal(result.body.result.pct,100);
  assert.equal((await a.get('/api/results')).body.results.length,1);assert.equal((await b.get('/api/results')).body.results.length,0);
  assert.equal((await a.post('/api/results').send({modo:'treino',tempoTotal:0,answers:[{id:'invalido',resposta:'A'}]})).status,400);
  assert.equal((await a.put('/api/catalog').send({catalog:cat,version:1})).status,403);
  await a.post('/api/logout').send({});assert.equal((await a.get('/api/results')).status,401);assert.equal((await a.get('/api/catalog')).status,401);
});
test('admin autenticado e versões em conflito',async()=>{
 const base=createDemo();const admin={...base,user:async()=>({id:'admin',role:'admin'})};const app=createApp({services:()=>admin});const client=request.agent(app);client.jar.setCookie('simula_firebase=admin; Path=/');const cat=(await client.get('/api/catalog')).body.catalog;
 assert.equal((await client.put('/api/catalog').send({catalog:cat,version:1})).status,200);
 assert.equal((await client.put('/api/catalog').send({catalog:cat,version:1})).status,409);
 assert.equal((await client.put('/api/catalog').send({catalog:{...cat,cargos:[{id:"a'b"}]},version:2})).status,400);
 assert.equal((await client.post('/api/catalog/reset').send({version:2})).status,200);
 assert.equal((await client.post('/api/catalog/reset').send({version:2})).status,409);
 assert.equal((await request(app).post('/api/logout').set('Origin','https://outro.exemplo').send({})).status,403);
});
test('frontend disponível mas sem credenciais o erro é explícito',async()=>{
 const app=createApp();assert.equal((await request(app).get('/')).status,200);
 assert.equal((await request(app).get('/api/catalog')).status,401);
 assert.equal((await request(app).get('/api/catalog').set('Cookie','simula_firebase=bad')).status,503);
 assert.equal((await request(app).post('/api/logout').set('Content-Type','text/plain').send('{}')).status,415);
});
test('coletor exige administrador e retorna questões com banca e prova',async()=>{
 const demo=createDemo();
 const appNoAuth=createApp({services:()=>demo});
 assert.equal((await request(appNoAuth).post('/api/collector/collect').send({mode:'search',cargo:'Analista'})).status,403);

 const studentClient=request.agent(appNoAuth);
 await studentClient.post('/api/register').send({email:'aluno@exemplo.com',password:'senha-forte-123'});
 assert.equal((await studentClient.post('/api/collector/collect').send({mode:'search',cargo:'Analista'})).status,403);

 const admin={...demo,user:async()=>({id:'admin',role:'admin'})};
 const mockCollector=async body=>({
   candidates:[{
     tempId:'cand_1',
     enunciado:'Questão exemplo de teste sobre atos administrativos.',
     alternativas:['Autoexecutoriedade','Prescrição','Decadência','Anistia'],
     gabarito:'A',
     explicacao:'Autoexecutoriedade permite execução direta pela Administração.',
     banca:'FGV',
     prova:'TRT 12ª Região — Analista Judiciário',
     ano:'2024',
     fonte:'https://concurso.exemplo.br/prova',
     cargoSugerido:body.cargo||'Analista Judiciário',
     cargoDescricaoSugerida:'Cargo de nível superior',
     materiaSugerida:'Direito Administrativo',
     matchedCargoId:'',
     matchedMateriaId:'',
     isNewCargo:true,
     isNewMateria:true,
     possibleDuplicate:false
   }],
   sources:[{title:'Fonte',uri:'https://concurso.exemplo.br/prova'}]
 });
 const appAdmin=createApp({services:()=>admin,collector:mockCollector});
 const adminClient=request.agent(appAdmin);
 adminClient.jar.setCookie('simula_firebase=admin; Path=/');
 const okRes=await adminClient.post('/api/collector/collect').send({mode:'search',bancas:['FGV'],cargo:'Analista Judiciário'});
 assert.equal(okRes.status,200);
 assert.equal(okRes.body.candidates.length,1);
 assert.equal(okRes.body.candidates[0].banca,'FGV');
 assert.equal(okRes.body.candidates[0].prova,'TRT 12ª Região — Analista Judiciário');
});
test('healthcheck e verificação de origem atrás do proxy da Vercel',async()=>{
 const demo=createDemo();
 const app=createApp({services:()=>demo});
 const health=await request(app).get('/api/health');
 assert.equal(health.status,200);
 assert.equal(health.body.ok,true);
 assert.equal(typeof health.body.firebaseConfigured,'boolean');
 assert.equal(typeof health.body.collectorConfigured,'boolean');

 const okProxy=await request(app)
   .post('/api/logout')
   .set('Host','internal-lambda.vercel.internal')
   .set('X-Forwarded-Host','simulaconcurso.vercel.app')
   .set('Origin','https://simulaconcurso.vercel.app')
   .send({});
 assert.equal(okProxy.status,200);

 const badProxy=await request(app)
   .post('/api/logout')
   .set('X-Forwarded-Host','simulaconcurso.vercel.app')
   .set('Origin','https://outro-site.vercel.app')
   .send({});
 assert.equal(badProxy.status,403);
});
test('coletor aceita quantidade ilimitada e remove questões duplicadas automaticamente',async()=>{
 const demo=createDemo();
 const admin={...demo,user:async()=>({id:'admin',role:'admin'})};
 const mockMany=Array.from({length:22},(_,i)=>({
   tempId:`cand_${i+1}`,
   enunciado:`Questão inédita número ${i+1} sobre Direito Constitucional aplicada em concurso público.`,
   alternativas:['Alternativa A','Alternativa B','Alternativa C','Alternativa D'],
   gabarito:'A',
   explicacao:'Explicação objetiva.',
   banca:'FGV',
   prova:`Concurso Público ${i+1}`,
   ano:'2024',
   fonte:'https://concurso.exemplo.br/prova',
   cargoSugerido:'Analista',
   cargoDescricaoSugerida:'Cargo de nível superior',
   materiaSugerida:'Direito Constitucional',
   matchedCargoId:'',
   matchedMateriaId:'',
   isNewCargo:true,
   isNewMateria:true,
   possibleDuplicate:false
 }));
 const appAdmin=createApp({
   services:()=>admin,
   collector:async body=>{
     assert.equal(body.quantidade,null);
     return {candidates:mockMany,sources:[],stats:{totalExtracted:22,withinBatchRemoved:0,catalogRemoved:0,totalRemoved:0}};
   }
 });
 const client=request.agent(appAdmin);
 client.jar.setCookie('simula_firebase=admin; Path=/');
 const res=await client.post('/api/collector/collect').send({mode:'search',bancas:['FGV'],materia:'Direito Constitucional',quantidade:null,removeDuplicates:true,catalog:{cargos:[],materias:[],questoes:[]}});
 assert.equal(res.status,200);
 assert.equal(res.body.candidates.length,22);

 const {linkAndNormalizeCandidates,filterAndDeduplicateCandidates}=require('../server/collector.cjs');
 const existingCatalog={
   cargos:[],
   materias:[],
   questoes:[{
     id:'q_exist_1',
     enunciado:'De acordo com a Constituição Federal, a soberania é um fundamento da República Federativa do Brasil.',
     alternativas:['Certo','Errado']
   }]
 };
 const rawExtracted=[
   {
     enunciado:'Questão 12 - De acordo com a Constituição Federal, a soberania é um fundamento da República Federativa do Brasil.',
     alternativas:['Certo','Errado'],
     gabarito:'A',
     explicacao:'Art. 1º, I da CF/88.',
     banca:'Cebraspe',
     prova:'PF — Agente',
     ano:'2024',
     cargoSugerido:'Agente',
     materiaSugerida:'Direito Constitucional'
   },
   {
     enunciado:'Sobre atos administrativos, a autoexecutoriedade permite à Administração executar suas decisões diretamente.',
     alternativas:['Correto','Incorreto'],
     gabarito:'A',
     explicacao:'Atributo da autoexecutoriedade.',
     banca:'FGV',
     prova:'TRT — Analista',
     ano:'2024',
     cargoSugerido:'Analista',
     materiaSugerida:'Direito Administrativo'
   },
   {
     enunciado:'05) Sobre atos administrativos, a autoexecutoriedade permite à Administração executar suas decisões diretamente.',
     alternativas:['Correto','Incorreto'],
     gabarito:'A',
     explicacao:'Explicação mais completa com detalhes doutrinários sobre o atributo.',
     banca:'FGV',
     prova:'TRT — Analista',
     ano:'2024',
     fonte:'https://concurso.exemplo.br/trt',
     cargoSugerido:'Analista',
     materiaSugerida:'Direito Administrativo'
   }
 ];
 const normalized=linkAndNormalizeCandidates(rawExtracted,existingCatalog,[]);
 const {candidates,stats}=filterAndDeduplicateCandidates(normalized,existingCatalog.questoes,true);
 assert.equal(candidates.length,1);
 assert.equal(stats.withinBatchRemoved,1);
 assert.equal(stats.catalogRemoved,1);
 assert.equal(stats.totalRemoved,2);
 assert.equal(candidates[0].fonte,'https://concurso.exemplo.br/trt');
});
test('notícias públicas de concursos retornam itens higienizados e deduplicados',async()=>{
 const demo=createDemo();
 const mockNews=[
   {
     id:'n1',
     title:'Polícia Federal autoriza novo concurso com 1.000 vagas',
     summary:'Certame previsto para o próximo semestre.',
     url:'https://www.pciconcursos.com.br/noticias/pf-novo-concurso',
     source:'PCI Concursos',
     publishedAt:'2026-12-01T12:00:00.000Z',
     dateLabel:'01/12/2026',
     category:'autorizado_previsto',
     categoryLabel:'Previsto / Autorizado'
   }
 ];
 const app=createApp({services:()=>demo,newsFetcher:async()=>({items:mockNews,updatedAt:'2026-12-01T12:00:00.000Z',sources:['PCI Concursos'],cached:false})});
 const res=await request(app).get('/api/news');
 assert.equal(res.status,200);
 assert.equal(res.body.items.length,1);
 assert.equal(res.body.items[0].source,'PCI Concursos');

 const {parsePciNoticiasHtml,parseBingRssXml,mergeAndDeduplicateNews,sanitizeExternalUrl}=require('../server/news.cjs');
 assert.equal(sanitizeExternalUrl('javascript:alert(1)'),'');
 assert.equal(sanitizeExternalUrl('https://www.bing.com/apiclick.aspx?url=https%3A%2F%2Fexemplo.gov.br%2Fedital'),'https://exemplo.gov.br/edital');

 const pciSample=`<h2 class="principal">01/12/2026</h2><ul class="noticias link-d"><li><a href="https://www.pciconcursos.com.br/noticias/trt-abre-edital">TRT abre concurso p&#250;blico com 120 vagas</a></li><li><a href="javascript:alert(1)">Link malicioso ignorado</a></li></ul>`;
 const pciItems=parsePciNoticiasHtml(pciSample);
 assert.equal(pciItems.length,1);
 assert.equal(pciItems[0].title,'TRT abre concurso público com 120 vagas');
 assert.equal(pciItems[0].category,'edital_aberto');

 const bingSample=`<rss><channel><item><title>TRT abre concurso público com 120 vagas</title><link>https://acheconcursos.com.br/trt</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><News:Source>Ache Concursos</News:Source><description>Edital publicado hoje com vagas imediatas e cadastro reserva.</description></item></channel></rss>`;
 const bingItems=parseBingRssXml(bingSample);
 assert.equal(bingItems.length,1);

 const merged=mergeAndDeduplicateNews([pciItems,bingItems]);
 assert.equal(merged.length,1);
 assert.equal(merged[0].source,'Ache Concursos');
});
test('resumo público não expõe questões e /api/seed exige usuário autenticado',async()=>{
 const {app}=setup();
 const summaryRes=await request(app).get('/api/public-summary');
 assert.equal(summaryRes.status,200);
 assert.ok(Array.isArray(summaryRes.body.cargos)&&summaryRes.body.cargos.length>0);
 assert.ok(Array.isArray(summaryRes.body.materias)&&summaryRes.body.materias.length>0);
 assert.ok(Number(summaryRes.body.questoesCount)>0);
 assert.equal(summaryRes.body.questoes,undefined);

 const guestSeed=await request(app).get('/api/seed');
 assert.equal(guestSeed.status,401);

 const studentClient=request.agent(app);
 await studentClient.post('/api/register').send({email:'simulado@exemplo.com',password:'senha-forte-123'});
 const authSeed=await studentClient.get('/api/seed');
 assert.equal(authSeed.status,200);
 assert.ok(Array.isArray(authSeed.body.questoes)&&authSeed.body.questoes.length>0);
});
test('extrator do Estude Grátis valida domínio e estrutura questões, matérias e novos cargos',async()=>{
 const {
   isEstudeGratisUrl,
   parseEstudeGratisListingHtml,
   parseEstudeGratisQuestionHtml,
 }=require('../server/collector.cjs');

 assert.equal(isEstudeGratisUrl('https://www.estudegratis.com.br/questoes'),true);
 assert.equal(isEstudeGratisUrl('https://estudegratis.com.br/questao-de-concurso/827584'),true);
 assert.equal(isEstudeGratisUrl('http://127.0.0.1/questoes'),false);
 assert.equal(isEstudeGratisUrl('https://outrosite.com/questoes'),false);

 const listingSample='<select name="materia"><option value="direito-penal">Direito Penal</option></select><a href="https://www.estudegratis.com.br/questao-de-concurso/999001">Q1</a>';
 const listing=parseEstudeGratisListingHtml(listingSample);
 assert.deepEqual(listing.questionUrls,['https://www.estudegratis.com.br/questao-de-concurso/999001']);
 assert.equal(listing.materias[0].slug,'direito-penal');

 const ceHtml=`<main>
   <span class="meta-item" title="Ano da prova"><i></i> 2023 </span>
   <span class="meta-item highlight" title="Banca organizadora"><i></i> CESPE / CEBRASPE </span>
   <span class="meta-item" title="Órgão"><i></i> Polícia Civil </span>
   <a class="tag tag-materia"><i></i> Direito Penal</a>
   <a class="tag tag-assunto">Tipicidade</a>
   <div class="questao-prova"><strong>Concurso Polícia Civil - Agente de Polícia</strong></div>
   <div class="questao-enunciado" itemprop="text"><h1 class="visually-hidden">Julgue...</h1>Julgue o item seguinte acerca da tipicidade penal.</div>
   <div class="questao-certo-errado" data-questao-id="999001"><button data-valor="C">Certo</button><button data-valor="E">Errado</button></div>
   <script>const gabarito = 'E';</script>
 </main>`;
 const parsed=parseEstudeGratisQuestionHtml(ceHtml,'https://www.estudegratis.com.br/questao-de-concurso/999001');
 assert.ok(parsed);
 assert.deepEqual(parsed.alternativas,['Certo','Errado']);
 assert.equal(parsed.gabarito,'B');
 assert.equal(parsed.banca,'Cebraspe');
 assert.equal(parsed.ano,'2023');
 assert.equal(parsed.cargoSugerido,'Agente de Polícia / Investigador');
 assert.equal(parsed.materiaSugerida,'Direito Penal');

 const seed=require('../seed.json');
 assert.ok(seed.cargos.length>=10);
 assert.ok(seed.materias.length>=40);
 assert.ok(seed.questoes.length>=350);
 assert.ok(seed.questoes.some(q=>String(q.id).startsWith('eg_')));
});
test('painel administrativo inclui seção de notícias integrada ao Firestore e feed público',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
 assert.ok(html.includes('data-tab="noticias"'));
 assert.ok(html.includes('id="admin-noticias"'));
 assert.ok(html.includes('id="noticiaModal"'));
 assert.ok(html.includes('mergePublicNewsItems'));
 assert.ok(html.includes('loadPublicNews'));

 const rules=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
 assert.ok(rules.includes('match /noticias/{noticiaId}'));
 assert.ok(rules.includes('isValidNoticia'));

 const blueprint=JSON.parse(fs.readFileSync(path.join(__dirname,'..','firebase-blueprint.json'),'utf8'));
 assert.ok(blueprint.entities.Noticia);
 assert.ok(blueprint.firestore['/noticias/{noticiaId}']);
});
test('botão Minha conta / sair oferece acesso ao perfil e configurações básicas',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
 assert.ok(html.includes('id="accountMenu"'));
 assert.ok(html.includes('id="accMenuAdminBtn"'));
 assert.equal(html.includes('id="adminHeaderBtn"'),false);
 assert.ok(html.includes("openProfileModal('perfil')"));
 assert.ok(html.includes("openProfileModal('config')"));
 assert.ok(html.includes('id="profileModal"'));
 assert.ok(html.includes('saveProfileSettings'));
 assert.ok(html.includes('changeProfilePassword'));

 const rules=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
 assert.ok(rules.includes('targetCargoId'));
 assert.ok(rules.includes('preferredMode'));
 assert.ok(rules.includes('dailyGoal'));

 const blueprint=JSON.parse(fs.readFileSync(path.join(__dirname,'..','firebase-blueprint.json'),'utf8'));
 assert.ok(blueprint.entities.UserProfile.properties.targetCargoId);
 assert.ok(blueprint.entities.UserProfile.properties.preferredMode);
 assert.ok(blueprint.entities.UserProfile.properties.dailyGoal);
 assert.ok(blueprint.entities.UserProfile.properties.bio);
});
test('api/index.js, public-summary.json e fallback de notícias funcionam sem expor questões',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const vercelApp=require('../api/index.js');
 const summaryRes=await request(vercelApp).get('/api/public-summary');
 assert.equal(summaryRes.status,200);
 assert.ok(summaryRes.headers['cross-origin-opener-policy']==='same-origin-allow-popups');
 assert.equal(summaryRes.body.questoes,undefined);

 const staticSummary=JSON.parse(fs.readFileSync(path.join(__dirname,'..','public','public-summary.json'),'utf8'));
 assert.ok(Array.isArray(staticSummary.cargos)&&staticSummary.cargos.length>0);
 assert.ok(Number(staticSummary.questoesCount)>0);
 assert.equal(staticSummary.questoes,undefined);

 const newsFallback=JSON.parse(fs.readFileSync(path.join(__dirname,'..','public','news-fallback.json'),'utf8'));
 assert.ok(Array.isArray(newsFallback.items));
});
test('concursos abertos: parsing de fases, links de edital/notícias, detecção automática e rota /api/concursos',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const demo=createDemo();

 const {
   parsePciConcursosHtml,
   detectConcursoPhase,
   mergeNewsIntoConcursos,
   detectConcursoChanges,
   fetchConcursosAbertos,
   _resetConcursosCacheForTests,
 }=require('../server/concursos.cjs');

 const fixedNow=new Date('2026-12-03T12:00:00.000Z');
 assert.equal(detectConcursoPhase({title:'Polícia Federal autoriza novo concurso',now:fixedNow}).phase,'previsto_autorizado');
 assert.equal(detectConcursoPhase({title:'TRF abre concurso',inscricoesAte:'14/12/2026 a 04/02/2027',now:fixedNow}).phase,'edital_publicado');
 assert.equal(detectConcursoPhase({title:'Ministério da Saúde abre seleção',inscricoesAte:'14/12/2026',now:fixedNow}).phase,'inscricoes_abertas');
 assert.equal(detectConcursoPhase({title:'IBGE prorroga inscrições',inscricoesAte:'Prorrogado até 15/12/2026',now:fixedNow}).phase,'retificado_prorrogado');
 assert.equal(detectConcursoPhase({title:'Prefeitura encerra inscrições',inscricoesAte:'20/11/2026',now:fixedNow}).phase,'provas_etapas');
 assert.equal(detectConcursoPhase({title:'Cebraspe divulga gabarito preliminar do TJ',now:fixedNow}).phase,'gabarito_resultado');

 const samplePciHtml=`
   <div id="NACIONAL" class="ua"><div class="uf">NACIONAL</div></div>
   <div class="ca"><a href="https://www.pciconcursos.com.br/noticias/ministerio-da-saude-abre-300-vagas" title="Ministério da Saúde abre concurso FGV com 300 vagas">Ministério da Saúde</a><div class="cc">&nbsp;</div><div class="cd">300 vagas até R$ 10.354,29<br><span>Analista Técnico<br><span>Superior</span></span></div><div class="ce"><span>14/12/2026</span></div></div>
   <div id="SP" class="ua"><div class="uf">SÃO PAULO</div></div>
   <div class="ca"><a href="javascript:alert(1)">Link malicioso</a><div class="cc">SP</div><div class="cd">10 vagas<br><span>Cargo<br><span>Médio</span></span></div><div class="ce"><span>15/12/2026</span></div></div>
 `;
 const parsed=parsePciConcursosHtml(samplePciHtml,fixedNow);
 assert.equal(parsed.length,1);
 assert.equal(parsed[0].orgao,'Ministério da Saúde');
 assert.equal(parsed[0].uf,'NACIONAL');
 assert.equal(parsed[0].banca,'FGV');
 assert.equal(parsed[0].phase,'inscricoes_abertas');
 assert.equal(parsed[0].editalUrl,'https://www.pciconcursos.com.br/noticias/ministerio-da-saude-abre-300-vagas#links');
 assert.equal(parsed[0].newsLinks.length,1);

 const merged=mergeNewsIntoConcursos(parsed,[{
   id:'n_ret',
   title:'Ministério da Saúde retifica edital e altera cronograma',
   summary:'Documento retificador publicado no Diário Oficial.',
   url:'https://acheconcursos.com.br/saude-retificacao',
   source:'Ache Concursos',
   publishedAt:'2026-12-03T10:00:00.000Z',
   dateLabel:'03/12/2026',
   category:'prorrogado_retificado',
   categoryLabel:'Prorrogado / Retificado',
 }],fixedNow);
 assert.equal(merged[0].phase,'retificado_prorrogado');
 assert.equal(merged[0].newsLinks.length,2);

 const prevSigMap=new Map([[parsed[0].id,{phase:parsed[0].phase,phaseLabel:parsed[0].phaseLabel,signature:parsed[0].signature,orgao:parsed[0].orgao,title:parsed[0].title}]]);
 const diff=detectConcursoChanges(prevSigMap,merged,'2026-12-03T12:05:00.000Z');
 assert.equal(diff.changes.length,1);
 assert.equal(diff.changes[0].type,'fase_alterada');
 assert.equal(diff.itemsWithStatus[0].statusChange,'fase_alterada');

 _resetConcursosCacheForTests();
 let callStage=1;
 const mockFetch=async(url)=>{
   if(String(url).includes('/concursos/')){
     const deadline=callStage===1?'14/12/2026':'Prorrogado até 22/12/2026';
     return new Response(`<div id="NACIONAL" class="ua"><div class="uf">NACIONAL</div></div><div class="ca"><a href="https://www.pciconcursos.com.br/noticias/ministerio-teste" title="Ministério Teste abre edital">Ministério Teste</a><div class="cc">&nbsp;</div><div class="cd">50 vagas até R$ 8.000,00<br><span>Analista<br><span>Superior</span></span></div><div class="ce"><span>${deadline}</span></div></div>`,{status:200});
   }
   return new Response('',{status:200});
 };
 const firstRun=await fetchConcursosAbertos({fetchFn:mockFetch,now:new Date('2026-12-03T12:00:00.000Z'),skipDetailEnrich:true});
 assert.equal(firstRun.items.length,1);
 assert.equal(firstRun.items[0].phase,'inscricoes_abertas');
 callStage=2;
 const secondRun=await fetchConcursosAbertos({forceRefresh:true,fetchFn:mockFetch,now:new Date('2026-12-03T12:01:00.000Z'),skipDetailEnrich:true});
 assert.equal(secondRun.changesDetectedNow,1);
 assert.equal(secondRun.items[0].phase,'retificado_prorrogado');
 assert.equal(secondRun.items[0].statusChange,'fase_alterada');

 const app=createApp({
   services:()=>demo,
   concursosFetcher:async()=>secondRun,
 });
 const apiRes=await request(app).get('/api/concursos');
 assert.equal(apiRes.status,200);
 assert.equal(apiRes.body.items.length,1);
 assert.equal(apiRes.body.changesDetectedNow,1);

 const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
 assert.ok(html.includes('data-sec="concursos"'));
 assert.ok(html.includes('id="sec-concursos"'));
 assert.ok(html.includes('id="concursosDetectorBar" class="detector-bar hidden"'));
 assert.ok(html.includes('syncConcursosAdminVisibility'));
 assert.ok(html.includes('loadConcursosAbertos'));
 assert.ok(html.includes('setupConcursosAutoPolling'));
});
test('mecanismo de inserção automática exige admin, filtra duplicadas, cria cargos/matérias e rotaciona ciclos',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const demo=createDemo();

 assert.equal((await request(createApp({services:()=>demo})).post('/api/collector/auto-insert').send({source:'estudegratis'})).status,403);
 const studentClient=request.agent(createApp({services:()=>demo}));
 await studentClient.post('/api/register').send({email:'student-auto@exemplo.com',password:'senha-forte-123'});
 assert.equal((await studentClient.post('/api/collector/auto-insert').send({source:'estudegratis'})).status,403);

 const {runAutoInsertQuestions}=require('../server/collector.cjs');
 const mockExtract=async(_urls,opts)=>({
   items:[
     {
       enunciado:'Questão 01 - A Constituição Federal assegura o direito de petição aos Poderes Públicos independentemente do pagamento de taxas.',
       alternativas:['Certo','Errado'],
       gabarito:'A',
       explicacao:'Art. 5º, XXXIV, alínea "a", da Constituição Federal de 1988.',
       banca:'Cebraspe',
       prova:'Polícia Federal — Escrivão de Polícia',
       ano:'2024',
       cargoSugerido:'Escrivão de Polícia Federal',
       cargoDescricaoSugerida:'Cargo policial de nível superior.',
       materiaSugerida:'Direito Constitucional',
       fonte:'https://www.estudegratis.com.br/questao-de-concurso/777101',
     },
     {
       enunciado:'De acordo com a Constituição Federal, a soberania é um fundamento da República Federativa do Brasil.',
       alternativas:['Certo','Errado'],
       gabarito:'A',
       explicacao:'Duplicada que já existe no catálogo.',
       banca:'Cebraspe',
       prova:'PF — Agente',
       ano:'2024',
       cargoSugerido:'Agente',
       materiaSugerida:'Direito Constitucional',
       fonte:'https://www.estudegratis.com.br/questao-de-concurso/777102',
     },
     {
       enunciado:'Curta demais',
       alternativas:['A'],
       gabarito:'A',
       explicacao:'Inválida',
       banca:'FGV',
       prova:'Teste',
       ano:'2024',
       cargoSugerido:'Analista',
       materiaSugerida:'Português',
       fonte:'https://www.estudegratis.com.br/questao-de-concurso/777103',
     }
   ],
   sourceUrls:[`https://www.estudegratis.com.br/questoes-de-concurso/materia/${opts.materia}?pag=${opts.page}`],
   discoveredMaterias:[],
 });

 const resultCycle0=await runAutoInsertQuestions({
   source:'estudegratis',
   quantidade:10,
   allowNewCargos:true,
   allowNewMaterias:true,
   cycleIndex:17,
   catalog:{
     cargos:[{id:'cargo_geral',nome:'Analista Geral',descricao:'Cargo base'}],
     materias:[{id:'mat_geral',nome:'Língua Portuguesa',cargoId:'cargo_geral'}],
     questoes:[{
       id:'q_exist_1',
       enunciado:'De acordo com a Constituição Federal, a soberania é um fundamento da República Federativa do Brasil.',
       alternativas:['Certo','Errado'],
     }],
   },
 },{extractEstudeGratis:mockExtract});

 assert.equal(resultCycle0.inserted.cargos.length,1);
 assert.equal(resultCycle0.inserted.cargos[0].nome,'Escrivão de Polícia Federal');
 assert.equal(resultCycle0.inserted.materias.length,1);
 assert.equal(resultCycle0.inserted.materias[0].nome,'Direito Constitucional');
 assert.equal(resultCycle0.inserted.questoes.length,1);
 assert.equal(resultCycle0.inserted.questoes[0].fonte,undefined);
 assert.ok(resultCycle0.inserted.questoes[0].explicacao.includes('Art. 5º'));
 assert.equal(resultCycle0.stats.duplicatesRemoved,1);
 assert.equal(resultCycle0.cycleInfo.page,2);
 assert.equal(resultCycle0.cycleInfo.nextCycleIndex,18);

 const deniedNewCargo=await runAutoInsertQuestions({
   source:'estudegratis',
   quantidade:10,
   allowNewCargos:false,
   allowNewMaterias:true,
   cycleIndex:0,
   catalog:{cargos:[],materias:[],questoes:[]},
 },{extractEstudeGratis:mockExtract});
 assert.equal(deniedNewCargo.inserted.cargos.length,0);
 assert.equal(deniedNewCargo.inserted.questoes.length,0);

 const admin={...demo,user:async()=>({id:'admin',role:'admin'})};
 const appAdmin=createApp({
   services:()=>admin,
   autoInserter:async()=>resultCycle0,
 });
 const adminClient=request.agent(appAdmin);
 adminClient.jar.setCookie('simula_firebase=admin; Path=/');
 const res=await adminClient.post('/api/collector/auto-insert').send({source:'estudegratis',quantidade:10});
 assert.equal(res.status,200);
 assert.equal(res.body.inserted.questoes.length,1);

 const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
 assert.ok(html.includes('data-tab="auto_import"'));
 assert.ok(html.includes('id="admin-auto-insert"'));
 assert.ok(html.includes('runAutoInsertCycle'));
 assert.ok(html.includes('toggleAutoInsertScheduler'));
 assert.ok(html.includes('stopAutoInsertScheduler'));
});
test('concursos favoritos e fontes de extração de notícias: SSRF, parsing, rotas admin e contratos UI/Firestore',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const demo=createDemo();

 const {
   isSafePublicNewsUrl,
   parseGenericHtmlNewsLinks,
   parseRssOrAtomFeed,
   extractNewsFromSource,
   extractNewsFromSources,
 }=require('../server/news.cjs');

 assert.equal(isSafePublicNewsUrl('http://127.0.0.1/admin'),'');
 assert.equal(isSafePublicNewsUrl('http://169.254.169.254/latest/meta-data'),'');
 assert.equal(isSafePublicNewsUrl('http://localhost:3000/api/health'),'');
 assert.equal(isSafePublicNewsUrl('javascript:alert(1)'),'');
 assert.equal(isSafePublicNewsUrl('https://portal.exemplo.gov.br/noticias'),'https://portal.exemplo.gov.br/noticias');

 const htmlSample=`
   <main>
     <article>
       <span>03/12/2026</span>
       <a href="/concursos/edital-policia-civil-500-vagas">Polícia Civil publica edital com 500 vagas para Investigador</a>
     </article>
     <article>
       <a href="/login">Entrar</a>
     </article>
   </main>
 `;
 const htmlItems=parseGenericHtmlNewsLinks(htmlSample,{
   id:'src_html',
   name:'Portal Exemplo',
   url:'https://portal.exemplo.gov.br/noticias',
   defaultCategory:'autorizado_previsto',
   maxItems:10,
 });
 assert.equal(htmlItems.length,1);
 assert.equal(htmlItems[0].url,'https://portal.exemplo.gov.br/concursos/edital-policia-civil-500-vagas');
 assert.equal(htmlItems[0].source,'Portal Exemplo');
 assert.equal(htmlItems[0].category,'edital_aberto');

 const rssSample=`
   <rss version="2.0"><channel>
     <item>
       <title>Receita Federal autoriza novo concurso nacional</title>
       <link>https://fazenda.exemplo.gov.br/receita-concurso</link>
       <pubDate>Thu, 03 Dec 2026 11:00:00 GMT</pubDate>
       <description>Seleção prevista para Auditor e Analista.</description>
     </item>
   </channel></rss>
 `;
 const rssItems=parseRssOrAtomFeed(rssSample,{
   id:'src_rss',
   name:'Feed Fazenda',
   url:'https://fazenda.exemplo.gov.br/rss.xml',
   maxItems:10,
 });
 assert.equal(rssItems.length,1);
 assert.equal(rssItems[0].source,'Feed Fazenda');
 assert.equal(rssItems[0].category,'autorizado_previsto');

 const extractedSingle=await extractNewsFromSource(
   {id:'src_1',name:'Portal Teste',url:'https://portal.exemplo.gov.br/noticias',parserType:'auto',maxItems:5},
   {
     skipDnsCheck:true,
     fetchFn:async()=>new Response(htmlSample,{status:200}),
   }
 );
 assert.equal(extractedSingle.parserUsed,'html_links');
 assert.equal(extractedSingle.items.length,1);

 const extractedBatch=await extractNewsFromSources(
   [
     {id:'src_1',name:'Portal Teste',url:'https://portal.exemplo.gov.br/noticias',active:true},
     {id:'src_2',name:'Pausada',url:'https://fazenda.exemplo.gov.br/rss.xml',active:false},
   ],
   {
     skipDnsCheck:true,
     fetchFn:async()=>new Response(htmlSample,{status:200}),
   }
 );
 assert.equal(extractedBatch.sourceResults.length,1);
 assert.equal(extractedBatch.items.length,1);

 assert.equal((await request(createApp({services:()=>demo})).post('/api/news/extract-source').send({source:{url:'https://portal.exemplo.gov.br/noticias'}})).status,403);
 const studentClient=request.agent(createApp({services:()=>demo}));
 await studentClient.post('/api/register').send({email:'fav-student@exemplo.com',password:'senha-forte-123'});
 assert.equal((await studentClient.post('/api/news/extract-source').send({source:{url:'https://portal.exemplo.gov.br/noticias'}})).status,403);

 const admin={...demo,user:async()=>({id:'admin',role:'admin'})};
 const appAdmin=createApp({
   services:()=>admin,
   newsSourceExtractor:async(src)=>({
     sourceId:src.id||'custom',
     sourceName:src.name||'Portal Admin',
     url:src.url,
     parserUsed:'html_links',
     items:htmlItems,
     checkedAt:'2026-12-03T12:00:00.000Z',
   }),
   newsFetcher:async()=>({
     items:[{
       id:'base_1',
       title:'Tribunal Regional Eleitoral abre concurso unificado nacional',
       summary:'Edital divulgado com vagas em todo o país.',
       url:'https://tre.exemplo.gov.br/edital',
       source:'Portal Base',
       publishedAt:'2026-12-02T12:00:00.000Z',
       dateLabel:'02/12/2026',
       category:'edital_aberto',
       categoryLabel:'Edital aberto',
     }],
     updatedAt:'2026-12-02T12:00:00.000Z',
     sources:['Portal Base'],
     cached:false,
   }),
   newsSourcesExtractor:async()=>({
     items:htmlItems,
     sourceResults:[{sourceId:'src_html',sourceName:'Portal Exemplo',url:'https://portal.exemplo.gov.br/noticias',parserUsed:'html_links',items:htmlItems,checkedAt:'2026-12-03T12:00:00.000Z'}],
     sources:['Portal Exemplo'],
     updatedAt:'2026-12-03T12:00:00.000Z',
   }),
 });

 const adminClient=request.agent(appAdmin);
 adminClient.jar.setCookie('simula_firebase=admin; Path=/');
 assert.equal((await adminClient.post('/api/news/extract-source').send({source:{url:'http://127.0.0.1/interno'}})).status,400);

 const okExtract=await adminClient.post('/api/news/extract-source').send({source:{id:'src_1',name:'Portal Exemplo',url:'https://portal.exemplo.gov.br/noticias'}});
 assert.equal(okExtract.status,200);
 assert.equal(okExtract.body.items.length,1);

 const mergedRes=await request(appAdmin).post('/api/news/sources').send({sources:[{id:'src_html',name:'Portal Exemplo',url:'https://portal.exemplo.gov.br/noticias',active:true}]});
 assert.equal(mergedRes.status,200);
 assert.equal(mergedRes.body.items.length,2);
 assert.ok(mergedRes.body.sources.includes('Portal Exemplo'));
 assert.ok(mergedRes.body.sources.includes('Portal Base'));

 const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
 assert.ok(html.includes('toggleFavoriteConcurso'));
 assert.ok(html.includes('openFavoriteConcursosView'));
 assert.ok(html.includes('id="concursosViewTabs"'));
 assert.ok(html.includes('id="favNoteModal"'));
 assert.ok(html.includes('data-tab="fontes_noticias"'));
 assert.ok(html.includes('id="admin-fontes-noticias"'));
 assert.ok(html.includes('id="fonteNoticiaModal"'));
 assert.ok(html.includes('testExtractNewsSource'));
 assert.ok(html.includes('toggleFonteNoticiaAtiva'));
 assert.ok(html.includes('moveFonteNoticiaPriority'));

 const rules=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
 assert.ok(rules.includes('match /favoritos/{concursoId}'));
 assert.ok(rules.includes('isValidConcursoFavorito'));
 assert.ok(rules.includes('match /fontes_noticias/{sourceId}'));
 assert.ok(rules.includes('isValidFonteNoticias'));

 const blueprint=JSON.parse(fs.readFileSync(path.join(__dirname,'..','firebase-blueprint.json'),'utf8'));
 assert.ok(blueprint.entities.ConcursoFavorito);
 assert.ok(blueprint.firestore['/usuarios/{userId}/favoritos/{concursoId}']);
 assert.ok(blueprint.entities.FonteNoticias);
 assert.ok(blueprint.firestore['/fontes_noticias/{sourceId}']);
});
test('gabarito comentado, comentários de usuários e relato de erros nas questões com moderação admin',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const vm=require('node:vm');

 const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
 // Gabarito comentado options & rich admin fields
 assert.ok(html.includes('id="simGabaritoOpt"'));
 assert.ok(html.includes('id="qBaseLegal"'));
 assert.ok(html.includes('id="qDica"'));
 assert.ok(html.includes('id="qAltCommentA"'));
 assert.ok(html.includes('renderGabaritoComentadoHtml'));
 assert.ok(html.includes('toggleQuestionDica'));

 // Comentários dos usuários nas questões
 assert.ok(html.includes('id="qCommentsPanel"'));
 assert.ok(html.includes('toggleQuestionCommentsPanel'));
 assert.ok(html.includes('submitCurrentQuestionComment'));
 assert.ok(html.includes('id="editCommentModal"'));
 assert.ok(html.includes('id="questionDiscussionModal"'));
 assert.ok(html.includes('openQuestionDiscussionModal'));
 assert.ok(html.includes('moderateCommentItem'));
 assert.ok(html.includes('deleteCommentItem'));

 // Relato de erros + moderação administrativa
 assert.ok(html.includes('id="reportErrorModal"'));
 assert.ok(html.includes('openReportErrorModal'));
 assert.ok(html.includes('submitQuestionErrorForm'));
 assert.ok(html.includes('data-tab="erros_questoes"'));
 assert.ok(html.includes('id="admin-erros-questoes"'));
 assert.ok(html.includes('id="admErrCountBadge"'));
 assert.ok(html.includes('loadAdminQuestionErrorsList'));
 assert.ok(html.includes('updateAdminErrorStatus'));

 // Valida sintaxe do script inline do frontend
 const scriptMatches=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert.ok(scriptMatches.length>0);
 assert.doesNotThrow(()=>new vm.Script(scriptMatches[scriptMatches.length-1][1],{filename:'index-inline.js'}));

 // Ponte Firebase
 const tsClient=fs.readFileSync(path.join(__dirname,'..','src','firebase-client.ts'),'utf8');
 assert.ok(tsClient.includes('loadQuestionComments'));
 assert.ok(tsClient.includes('saveQuestionComment'));
 assert.ok(tsClient.includes('moderateQuestionComment'));
 assert.ok(tsClient.includes('deleteQuestionComment'));
 assert.ok(tsClient.includes('submitQuestionErrorReport'));
 assert.ok(tsClient.includes('loadMyQuestionErrorReports'));
 assert.ok(tsClient.includes('loadAdminQuestionErrorReports'));
 assert.ok(tsClient.includes('updateAdminQuestionErrorReport'));

 // Regras de segurança e blueprint do Firestore
 const rules=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
 assert.ok(rules.includes('match /questoes_comentarios/{comentarioId}'));
 assert.ok(rules.includes('isValidQuestaoComentario'));
 assert.ok(rules.includes('match /questoes_erros/{reportId}'));
 assert.ok(rules.includes('isValidQuestaoErro'));

 const blueprint=JSON.parse(fs.readFileSync(path.join(__dirname,'..','firebase-blueprint.json'),'utf8'));
 assert.ok(blueprint.entities.QuestaoComentario);
 assert.ok(blueprint.firestore['/questoes_comentarios/{comentarioId}']);
 assert.ok(blueprint.entities.QuestaoErro);
 assert.ok(blueprint.firestore['/questoes_erros/{reportId}']);
});
test('geração de gabarito comentado com Gemini exige admin e reutiliza cache sem consumir tokens novamente',async()=>{
 const fs=require('node:fs');
 const path=require('node:path');
 const vm=require('node:vm');
 const demo=createDemo();

 // 1. Guarda de autenticação na rota /api/admin/generate-gabarito (convidado e aluno -> 403)
 assert.equal((await request(createApp({services:()=>demo})).post('/api/admin/generate-gabarito').send({
   enunciado:'De acordo com a CF/88, são poderes da União o Legislativo, o Executivo e o Judiciário.',
   alternativas:['Certo','Errado'],
   gabarito:'A',
 })).status,403);

 const studentClient=request.agent(createApp({services:()=>demo}));
 await studentClient.post('/api/register').send({email:'aluno-gem@exemplo.com',password:'senha-forte-123'});
 assert.equal((await studentClient.post('/api/admin/generate-gabarito').send({
   enunciado:'De acordo com a CF/88, são poderes da União o Legislativo, o Executivo e o Judiciário.',
   alternativas:['Certo','Errado'],
   gabarito:'A',
 })).status,403);

 // 2. Chave determinística + cache no servidor evitando chamadas repetidas ao Gemini
 const {
   computeQuestionGabaritoCacheKey,
   generateCommentedGabarito,
   _resetGabaritoCacheForTests,
 }=require('../server/collector.cjs');

 const key1=computeQuestionGabaritoCacheKey({
   enunciado:'De acordo com a Constituição Federal, são Poderes da União.',
   alternativas:['Certo','Errado'],
   gabarito:'A',
 });
 const key2=computeQuestionGabaritoCacheKey({
   enunciado:'  de acordo com a constituicao federal sao poderes da uniao  ',
   alternativas:['certo','errado'],
   gabarito:'a',
 });
 const keyOtherGab=computeQuestionGabaritoCacheKey({
   enunciado:'De acordo com a Constituição Federal, são Poderes da União.',
   alternativas:['Certo','Errado'],
   gabarito:'B',
 });
 assert.equal(key1,key2);
 assert.notEqual(key1,keyOtherGab);
 assert.match(key1,/^gab_[a-f0-9]{32}$/);

 _resetGabaritoCacheForTests();
 let aiCalls=0;
 const mockGenerateFn=async()=>{
   aiCalls++;
   return JSON.stringify({
     explicacao:`Explicação detalhada #${aiCalls} fundamentando a separação harmônica e independente dos Poderes.`,
     baseLegal:'Art. 2º da Constituição Federal de 1988.',
     dica:'Lembre-se dos três Poderes independentes e harmônicos previstos no início da CF/88.',
     comentariosAlternativas:{
       A:'Correta: reproduz exatamente o art. 2º da CF/88.',
       B:'Incorreta: o enunciado está em total conformidade com o texto constitucional.',
     },
   });
 };

 const samplePayload={
   enunciado:'São Poderes da União, independentes e harmônicos entre si, o Legislativo, o Executivo e o Judiciário.',
   alternativas:['Certo','Errado'],
   gabarito:'A',
   banca:'Cebraspe',
   prova:'PF — Agente',
   ano:'2024',
 };

 const firstGen=await generateCommentedGabarito(samplePayload,{generateFn:mockGenerateFn});
 assert.equal(aiCalls,1);
 assert.equal(firstGen.cached,false);
 assert.equal(firstGen.model,'gemini-4-hydrogen');
 assert.ok(firstGen.explicacao.includes('#1'));
 assert.equal(firstGen.comentariosAlternativas.A,'Correta: reproduz exatamente o art. 2º da CF/88.');

 // Segunda chamada para a mesma questão deve retornar do cache sem invocar Gemini
 const secondGen=await generateCommentedGabarito(samplePayload,{generateFn:mockGenerateFn});
 assert.equal(aiCalls,1);
 assert.equal(secondGen.cached,true);
 assert.equal(secondGen.cacheKey,firstGen.cacheKey);
 assert.ok(secondGen.explicacao.includes('#1'));

 // Com forceRegenerate: true, gera novamente e atualiza o cache
 const forcedGen=await generateCommentedGabarito({...samplePayload,forceRegenerate:true},{generateFn:mockGenerateFn});
 assert.equal(aiCalls,2);
 assert.equal(forcedGen.cached,false);
 assert.ok(forcedGen.explicacao.includes('#2'));

 // Rota HTTP para admin autenticado
 const admin={...demo,user:async()=>({id:'admin',role:'admin'})};
 const appAdmin=createApp({
   services:()=>admin,
   gabaritoGenerator:body=>generateCommentedGabarito(body,{generateFn:mockGenerateFn}),
 });
 const adminClient=request.agent(appAdmin);
 adminClient.jar.setCookie('simula_firebase=admin; Path=/');
 const httpRes=await adminClient.post('/api/admin/generate-gabarito').send(samplePayload);
 assert.equal(httpRes.status,200);
 assert.equal(httpRes.body.cached,true);
 assert.equal(aiCalls,2);

 // 3. Contratos de UI, ponte Firebase, Regras e Blueprint
 const html=fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8');
 assert.ok(html.includes('id="admGeminiBatchBtn"'));
 assert.ok(html.includes('id="admGeminiBatchStatus"'));
 assert.ok(html.includes('id="qGeminiGenBtn"'));
 assert.ok(html.includes('id="qGeminiForce"'));
 assert.ok(html.includes('id="qGeminiCacheStatus"'));
 assert.ok(html.includes('generateQuestaoGabaritoModal'));
 assert.ok(html.includes('quickGenerateGabaritoForQuestao'));
 assert.ok(html.includes('runAdminGeminiGabaritoBatch'));
 assert.ok(html.includes('generateOrFetchCachedGabaritoForQuestion'));

 const scriptMatches=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert.ok(scriptMatches.length>0);
 assert.doesNotThrow(()=>new vm.Script(scriptMatches[scriptMatches.length-1][1],{filename:'index-inline-gemini.js'}));

 const tsClient=fs.readFileSync(path.join(__dirname,'..','src','firebase-client.ts'),'utf8');
 assert.ok(tsClient.includes('computeGabaritoCacheKey'));
 assert.ok(tsClient.includes('getGabaritoGeminiCache'));
 assert.ok(tsClient.includes('saveGabaritoGeminiCache'));

 const rules=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
 assert.ok(rules.includes('match /gabarito_gemini_cache/{cacheKey}'));
 assert.ok(rules.includes('isValidGabaritoGeminiCache'));

 const blueprint=JSON.parse(fs.readFileSync(path.join(__dirname,'..','firebase-blueprint.json'),'utf8'));
 assert.ok(blueprint.entities.GabaritoGeminiCache);
 assert.ok(blueprint.firestore['/gabarito_gemini_cache/{cacheKey}']);
});




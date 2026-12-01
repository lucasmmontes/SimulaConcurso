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


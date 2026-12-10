const express=require('express');
const path=require('path');
const {firebaseServices}=require('./services');
const DEFAULT_COOKIE_AGE=5*86400*1000;
function createApp(options={}) {
  const app=express();
  app.disable('x-powered-by');
  app.set('trust proxy',1);
  const provider=options.services || (()=>firebaseServices());
  app.use((req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Cache-Control','no-store');res.set('Cross-Origin-Opener-Policy','same-origin-allow-popups');next();});
  app.use((req,res,next)=>{
    if(['POST','PUT','DELETE'].includes(req.method)){
      if(!req.is('application/json'))return res.status(415).json({error:'Formato JSON obrigatório.'});
      if(req.get('sec-fetch-site')==='cross-site')return res.status(403).json({error:'Origem não permitida.'});
      if(req.get('origin')){try{const originHost=new URL(req.get('origin')).host;const expectedHost=(req.get('x-forwarded-host')||req.get('host')||'').split(',')[0].trim();if(!expectedHost||originHost!==expectedHost)return res.status(403).json({error:'Origem não permitida.'});}catch(_){return res.status(403).json({error:'Origem não permitida.'});}}
    }next();
  });
  app.use(express.json({limit:'10mb'}));
  app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
  app.use(express.static(path.join(__dirname,'public')));
  app.get('/api/health',(req,res)=>{
    let projectId='';
    try{projectId=require('./firebase-applet-config.json').projectId||'';}catch(_){}
    res.json({ok:true,runtime:process.env.VERCEL?'vercel':'node',firebaseConfigured:Boolean(projectId||process.env.FIREBASE_PROJECT_ID),collectorConfigured:Boolean(process.env.GEMINI_API_KEY&&process.env.GEMINI_API_KEY.trim())});
  });
  app.get('/api/public-summary',(req,res)=>{
    const seed=require('./seed.json');
    const cargos=Array.isArray(seed.cargos)?seed.cargos:[];
    const materias=Array.isArray(seed.materias)?seed.materias:[];
    const questoes=Array.isArray(seed.questoes)?seed.questoes:[];
    const countsByCargo={},countsByMateria={};
    let estudeGratisCount=0;
    for(const q of questoes){
      if(q&&q.cargoId) countsByCargo[q.cargoId]=(countsByCargo[q.cargoId]||0)+1;
      if(q&&q.materiaId) countsByMateria[q.materiaId]=(countsByMateria[q.materiaId]||0)+1;
      if(q&&String(q.id||'').startsWith('eg_')) estudeGratisCount++;
    }
    res.json({cargos,materias,questoesCount:questoes.length,estudeGratisCount,countsByCargo,countsByMateria});
  });
  const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
  app.get('/api/news',wrap(async(req,res)=>{
    const getNews=options.newsFetcher||require('./server/news.cjs').fetchConcursoNews;
    const forceRefresh=req.query.refresh==='1'||req.query.refresh==='true';
    const data=await getNews({forceRefresh});
    res.json(data);
  }));
  app.post('/api/news/sources',wrap(async(req,res)=>{
    const newsMod=require('./server/news.cjs');
    const getNews=options.newsFetcher||newsMod.fetchConcursoNews;
    const extractSources=options.newsSourcesExtractor||newsMod.extractNewsFromSources;
    const forceRefresh=Boolean(req.body&&req.body.forceRefresh);
    const rawSources=Array.isArray(req.body&&req.body.sources)?req.body.sources.slice(0,10):[];
    const [baseRes, customRes]=await Promise.all([
      getNews({forceRefresh}),
      extractSources(rawSources),
    ]);
    const mergedItems=newsMod.mergeAndDeduplicateNews([
      Array.isArray(customRes&&customRes.items)?customRes.items:[],
      Array.isArray(baseRes&&baseRes.items)?baseRes.items:[],
    ]);
    const combinedSources=[...new Set([
      ...(Array.isArray(customRes&&customRes.sources)?customRes.sources:[]),
      ...(Array.isArray(baseRes&&baseRes.sources)?baseRes.sources:[]),
    ])];
    res.json({
      items:mergedItems,
      sources:combinedSources,
      sourceResults:Array.isArray(customRes&&customRes.sourceResults)?customRes.sourceResults:[],
      updatedAt:new Date().toISOString(),
      cached:Boolean(baseRes&&baseRes.cached)&&rawSources.length===0,
      ...(mergedItems.length===0&&baseRes&&baseRes.error?{error:baseRes.error}:{}),
    });
  }));
  app.post('/api/news/extract-source',wrap(async(req,res)=>{
    const user=await verifyCollectorAdmin(req);
    if(!user||user.role!=='admin')return res.status(403).json({error:'Acesso restrito ao administrador.'});
    const newsMod=require('./server/news.cjs');
    const extractOne=options.newsSourceExtractor||newsMod.extractNewsFromSource;
    const src=req.body&&req.body.source;
    if(!src||typeof src!=='object'||!newsMod.isSafePublicNewsUrl(src.url||'')){
      return res.status(400).json({error:'Informe uma URL pública válida (http:// ou https://) para extrair notícias.'});
    }
    const result=await extractOne(src);
    res.json(result);
  }));
  app.get('/api/concursos',wrap(async(req,res)=>{
    const getConcursos=options.concursosFetcher||require('./server/concursos.cjs').fetchConcursosAbertos;
    const forceRefresh=req.query.refresh==='1'||req.query.refresh==='true';
    const data=await getConcursos({forceRefresh});
    res.json(data);
  }));
  const getCookieOptions=req=>{
    const isHttps=req.secure||req.get('x-forwarded-proto')==='https'||process.env.COOKIE_SECURE==='1'||Boolean(process.env.VERCEL);
    return {httpOnly:true,sameSite:isHttps?'none':'lax',secure:isHttps,maxAge:DEFAULT_COOKIE_AGE,path:'/'};
  };
  function getCookie(req){const item=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('simula_firebase='));if(!item)return '';try{return decodeURIComponent(item.slice('simula_firebase='.length));}catch(_){return '';}}
  const getUser=async req=>{const cookie=getCookie(req);return cookie?provider().user(cookie):null;};
  const verifyAuthenticatedUser=async req=>{
    const authHeader=req.get('authorization')||'';
    if(authHeader.startsWith('Bearer ')){
      const token=authHeader.slice(7).trim();
      if(!token)return null;
      let projectId=process.env.FIREBASE_PROJECT_ID||'';
      if(!projectId){
        try{projectId=require('./firebase-applet-config.json').projectId||'';}catch(_){}
      }
      if(!projectId)return null;
      const {initializeApp,getApps}=require('firebase-admin/app');
      const {getAuth}=require('firebase-admin/auth');
      const verifier=getApps().find(a=>a.name==='tokenVerifier')||initializeApp({projectId},'tokenVerifier');
      try{
        const decoded=await getAuth(verifier).verifyIdToken(token);
        if(decoded.email_verified!==true)return null;
        const email=typeof decoded.email==='string'?decoded.email.toLowerCase():'';
        const allowedAdmins=(process.env.ADMIN_EMAILS||'lucascgr8@gmail.com').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
        return {id:decoded.uid,email,role:allowedAdmins.includes(email)?'admin':'student'};
      }catch(_){return null;}
    }
    return getUser(req);
  };
  app.get('/api/seed',wrap(async(req,res)=>{
    const user=await verifyAuthenticatedUser(req);
    if(!user)return res.status(401).json({error:'Entre na sua conta para acessar as questões do simulado.'});
    res.json(require('./seed.json'));
  }));
  const authHandler=register=>wrap(async(req,res)=>{
    const email=typeof req.body.email==='string'?req.body.email.trim().toLowerCase():'';
    const password=req.body.password;
    if(email.length>254 || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email))return res.status(400).json({error:'Informe um e-mail válido.'});
    if(typeof password!=='string'||password.length<10||password.length>128)return res.status(400).json({error:'A senha deve ter entre 10 e 128 caracteres.'});
    const result=await provider().signIn(email,password,register);res.cookie('simula_firebase',result.cookie,getCookieOptions(req));res.json({user:result.user});
  });
  app.post('/api/register',authHandler(true));app.post('/api/login',authHandler(false));
  app.post('/api/logout',(req,res)=>{const opts=getCookieOptions(req);res.clearCookie('simula_firebase',{path:'/',sameSite:opts.sameSite,secure:opts.secure,httpOnly:true});res.json({ok:true});});
  app.get('/api/me',wrap(async(req,res)=>res.json({user:await getUser(req),demo:Boolean(options.demo)||(process.env.DEMO_MODE==='1'&&!process.env.VERCEL)})));
  app.get('/api/catalog',wrap(async(req,res)=>{const user=await getUser(req);if(!user)return res.status(401).json({error:'Entre na sua conta para acessar o catálogo.'});res.json(await provider().catalog());}));
  app.put('/api/catalog',wrap(async(req,res)=>{
    const user=await getUser(req);if(!user||user.role!=='admin')return res.status(403).json({error:'Acesso restrito ao administrador.'});
    const {catalog,version}=req.body;
    if(!catalog || typeof catalog!=='object'||!['cargos','materias','questoes'].every(k=>Array.isArray(catalog[k])) || !Number.isSafeInteger(version))return res.status(400).json({error:'Catálogo inválido.'});
    const items=[...catalog.cargos,...catalog.materias,...catalog.questoes];
    if(items.length>30000||items.some(x=>!x||typeof x!=='object'||typeof x.id!=='string'||!(/^[A-Za-z0-9_-]{1,100}$/.test(x.id))))return res.status(400).json({error:'Identificadores inválidos no catálogo.'});
    if(Buffer.byteLength(JSON.stringify(catalog))>750000)return res.status(400).json({error:'Catálogo excede o limite de 750 KB.'});
    if(!await provider().saveCatalog(catalog,version))return res.status(409).json({error:'O catálogo mudou em outra sessão. Recarregue antes de salvar.'});
    res.json({version:version+1});
  }));
  app.post('/api/catalog/reset',wrap(async(req,res)=>{
    const user=await getUser(req);if(!user||user.role!=='admin')return res.status(403).json({error:'Acesso restrito ao administrador.'});
    const version=req.body.version;if(!Number.isSafeInteger(version))return res.status(400).json({error:'Versão inválida.'});
    const catalog=require('./seed.json');if(!await provider().saveCatalog(catalog,version))return res.status(409).json({error:'O catálogo mudou em outra sessão. Recarregue antes de salvar.'});
    res.json({catalog,version:version+1});
  }));
  app.get('/api/results',wrap(async(req,res)=>{const user=await getUser(req);if(!user)return res.status(401).json({error:'Entre na sua conta.'});res.json({results:await provider().results(user.id)});}));
  app.post('/api/results',wrap(async(req,res)=>{
    const user=await getUser(req);if(!user)return res.status(401).json({error:'Entre na sua conta para salvar seu desempenho.'});
    const {answers,modo,tempoTotal}=req.body;
    if(!Array.isArray(answers)||answers.length<1||answers.length>50||!['treino','simulado'].includes(modo)||!Number.isInteger(tempoTotal)||tempoTotal<0||tempoTotal>86400)return res.status(400).json({error:'Resultado inválido.'});
    const {catalog}=await provider().catalog();
    const qs=new Map(catalog.questoes.map(x=>[x.id,x])),ms=new Map(catalog.materias.map(x=>[x.id,x])),cs=new Map(catalog.cargos.map(x=>[x.id,x]));
    const seen=new Set(),revision=[];
    for(const item of answers){
      const q=qs.get(item?.id),r=item?.resposta;
      if(!q||seen.has(q.id)||![null,'A','B','C','D','E'].includes(r))return res.status(400).json({error:'Questão ou resposta inválida.'});
      seen.add(q.id);revision.push({q:{...q,materiaNomeSalva:ms.get(q.materiaId)?.nome||'—'},r,ok:r===q.gabarito});
    }
    const ids=new Set(revision.map(x=>x.q.cargoId));if(ids.size!==1)return res.status(400).json({error:'As questões devem pertencer ao mesmo cargo.'});
    const acertos=revision.filter(x=>x.ok).length,total=revision.length;
    const result={revisao:revision,acertos,erros:total-acertos,pct:Math.round(acertos*100/total),tempoTotal,cargo:cs.get(revision[0].q.cargoId)?.nome||'—',modo,data:new Date().toISOString()};
    if(Buffer.byteLength(JSON.stringify(result))>750000)return res.status(400).json({error:'Resultado grande demais para salvar.'});
    await provider().saveResult(user.id,result);res.status(201).json({result});
  }));
  const verifyCollectorAdmin=async req=>{
    const user=await verifyAuthenticatedUser(req);
    return user;
  };
  app.post('/api/collector/collect',wrap(async(req,res)=>{
    const user=await verifyCollectorAdmin(req);
    if(!user||user.role!=='admin')return res.status(403).json({error:'Acesso restrito ao administrador.'});
    const runCollector=options.collector||require('./server/collector.cjs').collectQuestions;
    const result=await runCollector(req.body||{});
    res.json(result);
  }));
  app.post('/api/collector/auto-insert',wrap(async(req,res)=>{
    const user=await verifyCollectorAdmin(req);
    if(!user||user.role!=='admin')return res.status(403).json({error:'Acesso restrito ao administrador.'});
    const runAutoInsert=options.autoInserter||require('./server/collector.cjs').runAutoInsertQuestions;
    const result=await runAutoInsert(req.body||{});
    res.json(result);
  }));
  app.post('/api/admin/generate-gabarito',wrap(async(req,res)=>{
    const user=await verifyCollectorAdmin(req);
    if(!user||user.role!=='admin')return res.status(403).json({error:'Acesso restrito ao administrador.'});
    const generateGab=options.gabaritoGenerator||require('./server/collector.cjs').generateCommentedGabarito;
    const result=await generateGab(req.body||{});
    res.json(result);
  }));
  app.use((err,req,res,next)=>{if(err.type==='entity.too.large')return res.status(413).json({error:'Pedido muito grande.'});if(err instanceof SyntaxError && err.status===400)return res.status(400).json({error:'JSON inválido.'});if(err.status)return res.status(err.status).json({error:err.message});console.error('Falha no serviço:',err.code||err.message);res.status(503).json({error:'Não foi possível acessar o serviço solicitado. Confira a configuração do servidor.'});});
  return app;
}
let services,demoActive=false;
const missingFirebase=!process.env.FIREBASE_PROJECT_ID||!process.env.FIREBASE_WEB_API_KEY;
if((process.env.DEMO_MODE==='1'||missingFirebase)&&!process.env.VERCEL){
  services=require('./tests/demo').createDemo();
  demoActive=true;
  console.log('DEMONSTRAÇÃO: dados temporários, sem Firebase.');
}
const app=createApp(services?{services:()=>services,demo:demoActive}:{});
module.exports=app;module.exports.createApp=createApp;
if(require.main===module){
  try{require('./server/concursos.cjs').startConcursosAutoDetector();}catch(_){}
  app.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('SimulaConcurso aberto na porta '+(process.env.PORT||3000)));
}

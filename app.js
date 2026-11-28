const express=require('express');
const path=require('path');
const {firebaseServices}=require('./services');
const DEFAULT_COOKIE_AGE=5*86400*1000;
function createApp(options={}) {
  const app=express();
  app.disable('x-powered-by');
  const provider=options.services || (()=>firebaseServices());
  app.use((req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Cache-Control','no-store');next();});
  app.use((req,res,next)=>{
    if(['POST','PUT','DELETE'].includes(req.method)){
      if(!req.is('application/json'))return res.status(415).json({error:'Formato JSON obrigatório.'});
      if(req.get('sec-fetch-site')==='cross-site')return res.status(403).json({error:'Origem não permitida.'});
      if(req.get('origin')){try{if(new URL(req.get('origin')).host!==req.get('host'))return res.status(403).json({error:'Origem não permitida.'});}catch(_){return res.status(403).json({error:'Origem não permitida.'});}}
    }next();
  });
  app.use(express.json({limit:'2mb'}));
  app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
  const cookieOptions={httpOnly:true,sameSite:'lax',secure:process.env.COOKIE_SECURE==='1'||Boolean(process.env.VERCEL),maxAge:DEFAULT_COOKIE_AGE,path:'/'};
  function getCookie(req){const item=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('simula_firebase='));if(!item)return '';try{return decodeURIComponent(item.slice('simula_firebase='.length));}catch(_){return '';}}
  const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
  const getUser=async req=>{const cookie=getCookie(req);return cookie?provider().user(cookie):null;};
  const authHandler=register=>wrap(async(req,res)=>{
    const email=typeof req.body.email==='string'?req.body.email.trim().toLowerCase():'';
    const password=req.body.password;
    if(email.length>254 || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email))return res.status(400).json({error:'Informe um e-mail válido.'});
    if(typeof password!=='string'||password.length<10||password.length>128)return res.status(400).json({error:'A senha deve ter entre 10 e 128 caracteres.'});
    const result=await provider().signIn(email,password,register);res.cookie('simula_firebase',result.cookie,cookieOptions);res.json({user:result.user});
  });
  app.post('/api/register',authHandler(true));app.post('/api/login',authHandler(false));
  app.post('/api/logout',(req,res)=>{res.clearCookie('simula_firebase',{path:'/',sameSite:'lax',secure:cookieOptions.secure,httpOnly:true});res.json({ok:true});});
  app.get('/api/me',wrap(async(req,res)=>res.json({user:await getUser(req),demo:process.env.DEMO_MODE==='1'&&!process.env.VERCEL})));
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
  app.use((err,req,res,next)=>{if(err.type==='entity.too.large')return res.status(413).json({error:'Pedido muito grande.'});if(err instanceof SyntaxError && err.status===400)return res.status(400).json({error:'JSON inválido.'});if(err.status)return res.status(err.status).json({error:err.message});console.error('Falha no serviço:',err.code||err.message);res.status(503).json({error:'Não foi possível acessar o Firebase. Confira a configuração do servidor.'});});
  return app;
}
let services;
if(process.env.DEMO_MODE==='1' && !process.env.VERCEL){services=require('./tests/demo').createDemo();console.log('DEMONSTRAÇÃO: dados temporários, sem Firebase.');}
const app=createApp(services?{services:()=>services}:{});
module.exports=app;module.exports.createApp=createApp;
if(require.main===module)app.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('SimulaConcurso aberto na porta '+(process.env.PORT||3000)));

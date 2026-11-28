const fs=require('fs'),crypto=require('crypto'),readline=require('node:readline/promises'),{stdin,stdout}=require('node:process');
const initSqlJs=require('sql.js');const {getFirebase}=require('../services');
(async()=>{
 const args=process.argv.slice(2);let pos=args.indexOf('--sqlite');const file=pos>=0?args[pos+1]:'../simulados-concursos/simulaconcurso.sqlite3';
 if(!file||!fs.existsSync(file))throw Error('Banco SQLite não encontrado. Use --sqlite seguido do caminho.');
 const bytes=fs.readFileSync(file);const SQL=await initSqlJs();const local=new SQL.Database(bytes);
 function rows(sql,params=[]){let q=local.prepare(sql);try{q.bind(params);const result=[];while(q.step())result.push(q.getAsObject());return result;}finally{q.free();}}
 const catalog=JSON.parse(rows('SELECT data FROM catalog WHERE id=1')[0].data),users=rows('SELECT id,email,role FROM users ORDER BY id'),n=rows('SELECT count(*) AS total FROM results')[0].total;
 console.log(`Catálogo: ${catalog.cargos.length} cargos, ${catalog.materias.length} matérias, ${catalog.questoes.length} questões. Contas: ${users.length}; resultados: ${n}.`);
 if(!args.includes('--executar')){console.log('Simulação: nada foi gravado. Consulte README.md.');return;}
 if(Buffer.byteLength(JSON.stringify(catalog))>750000)throw Error('Catálogo excede limite seguro de 750 KB.');
 const {db,auth}=getFirebase(),catRef=db.collection('config').doc('catalogo');
 try{await catRef.create({catalog,version:1});console.log('Catálogo copiado.');}
 catch(e){if(e.code!==6 && e.code!=='already-exists')throw e;const existing=(await catRef.get()).data().catalog;if(JSON.stringify(existing)!==JSON.stringify(catalog))throw Error('O catálogo existente difere. Nenhuma conta será migrada; resolva o conflito.');console.log('Catálogo idêntico já existe; nada foi sobrescrito.');}
 if(!args.includes('--usuarios')){console.log('Contas não foram migradas.');return;}
 const rl=readline.createInterface({input:stdin,output:stdout});
 try{
  console.log('A propriedade dos e-mails deve ser verificada antes da migração. Senhas e permissões de admin não são transferidas.');
  if((await rl.question('Digite MIGRAR para confirmar revisão: ')).trim()!=='MIGRAR')return;
  const digest=crypto.createHash('sha256').update(bytes).digest('hex').slice(0,24);
  for(const user of users){
    console.log(`Conta ${user.id}: ${user.email} (${user.role})`);
    if((await rl.question('Migrar esta conta e os resultados? Digite SIM: ')).trim()!=='SIM')continue;
    const mapping=db.collection('migracoes_sqlite').doc(digest+'_'+user.id), snap=await mapping.get();let uid;
    if(snap.exists){let info=snap.data();if(info.email!==user.email){console.log('Mapeamento divergente, ignorada.');continue;}uid=info.uid;}
    else{
      try{await auth.getUserByEmail(user.email);console.log('Já existe no Firebase sem mapeamento; ignorada para evitar associação indevida.');continue;}
      catch(e){if(e.code!=='auth/user-not-found')throw e;}
      const created=await auth.createUser({email:user.email,emailVerified:false});uid=created.uid;await mapping.create({uid,email:user.email});
    }
    const target=db.collection('usuarios').doc(uid).collection('resultados');
    for(const row of rows('SELECT id,created_at,data FROM results WHERE user_id=? ORDER BY id',[user.id])){
      const dt=new Date(row.created_at);if(Number.isNaN(dt.getTime()))throw Error('Data inválida no histórico do SQLite.');
      try{await target.doc('sqlite_'+row.id).create({created_at:dt,result:JSON.parse(row.data)});}catch(e){if(e.code!==6&&e.code!=='already-exists')throw e;}
    }
    console.log('Resultados copiados. O usuário precisa redefinir a senha.');
  }
 }finally{rl.close();local.close();}
})().catch(e=>{console.error('Migração interrompida:',e.message);process.exitCode=1;});

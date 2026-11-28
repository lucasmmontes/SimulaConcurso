// Somente para testes locais. Nunca utilizado quando VERCEL está definido.
const crypto=require('crypto');
const seed=require('../seed.json');
function createDemo(){
  let data=structuredClone(seed),version=1;
  const users=new Map(),sessions=new Map(),hist=new Map();
  return {
    async signIn(email,password,register){
      if(register){if(users.has(email))throw Object.assign(Error('E-mail já cadastrado.'),{status:409});let salt=crypto.randomBytes(16).toString('hex');users.set(email,{id:crypto.randomUUID(),email,role:'student',salt,hash:crypto.scryptSync(password,salt,32).toString('hex')});}
      const u=users.get(email);if(!u||crypto.scryptSync(password,u.salt,32).toString('hex')!==u.hash)throw Object.assign(Error('E-mail ou senha inválidos.'),{status:401});
      const cookie=crypto.randomBytes(24).toString('hex');const user={id:u.id,email:u.email,role:u.role};sessions.set(cookie,user);return {cookie,user};
    },
    async user(cookie){return sessions.get(cookie)||null;},
    async catalog(){return {catalog:structuredClone(data),version};},
    async saveCatalog(c,v){if(v!==version)return false;data=structuredClone(c);version++;return true;},
    async results(uid){return structuredClone(hist.get(uid)||[]);},
    async saveResult(uid,result){let h=hist.get(uid)||[];h.unshift(structuredClone(result));hist.set(uid,h);}
  };
}
module.exports={createDemo};

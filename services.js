const { initializeApp, getApps, applicationDefault, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

function getFirebase() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId || !process.env.FIREBASE_WEB_API_KEY) throw Error('FIREBASE_PROJECT_ID e FIREBASE_WEB_API_KEY são obrigatórios.');
  if (!getApps().length) {
    const config = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const credential = config ? cert(JSON.parse(config)) : applicationDefault();
    initializeApp({ credential, projectId });
  }
  return {auth:getAuth(), db:getFirestore()};
}
function userFromClaims(claims) { return {id: claims.uid, email: claims.email || '', role: claims.admin === true ? 'admin' : 'student'}; }
function firebaseServices() {
  const {auth,db}=getFirebase();
  const catalog = db.collection('config').doc('catalogo');
  return {
    async signIn(email,password,register){
      let response;
      try {response=await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${register?'signUp':'signInWithPassword'}?key=${encodeURIComponent(process.env.FIREBASE_WEB_API_KEY)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true}),signal:AbortSignal.timeout(12000)});}
      catch (_) {throw Object.assign(Error('Não foi possível conectar ao Firebase Authentication.'),{status:503});}
      let data;try{data=await response.json();}catch(_){throw Object.assign(Error('Resposta inválida do Firebase.'),{status:503});}
      if(!response.ok){
        const code=data.error?.message;
        const err=code==='EMAIL_EXISTS'?['Não foi possível criar a conta com esse e-mail.',409]:['INVALID_LOGIN_CREDENTIALS','INVALID_PASSWORD','EMAIL_NOT_FOUND','USER_DISABLED'].includes(code)?['E-mail ou senha inválidos.',401]:code==='TOO_MANY_ATTEMPTS_TRY_LATER'?['Muitas tentativas. Tente novamente mais tarde.',429]:['Não foi possível autenticar. Verifique a configuração do Firebase.',503];
        throw Object.assign(Error(err[0]),{status:err[1]});
      }
      const claims=await auth.verifyIdToken(data.idToken,true);
      if(Date.now()/1000 - claims.auth_time > 300) throw Object.assign(Error('Entre novamente.'),{status:401});
      const cookie=await auth.createSessionCookie(data.idToken,{expiresIn:5*24*60*60*1000});
      return {user:userFromClaims(claims),cookie};
    },
    async user(cookie){if(!cookie)return null;try{return userFromClaims(await auth.verifySessionCookie(cookie,true));}catch(e){if(['auth/argument-error','auth/session-cookie-expired','auth/session-cookie-revoked','auth/invalid-session-cookie','auth/user-disabled','auth/user-not-found'].includes(e.code))return null;throw e;}},
    async catalog(){const snap=await catalog.get();if(!snap.exists)throw Object.assign(Error('Catálogo ainda não inicializado. Execute npm run preparar.'),{status:503});return snap.data();},
    async saveCatalog(data,version){return db.runTransaction(async t=>{const snap=await t.get(catalog);if(!snap.exists||snap.data().version!==version)return false;t.update(catalog,{catalog:data,version:version+1});return true;});},
    async results(uid){const snap=await db.collection('usuarios').doc(uid).collection('resultados').orderBy('created_at','desc').limit(500).get();return snap.docs.map(d=>d.data().result);},
    async saveResult(uid,result){await db.collection('usuarios').doc(uid).collection('resultados').add({created_at:new Date(),result});}
  };
}
module.exports={firebaseServices,getFirebase};

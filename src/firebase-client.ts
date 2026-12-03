import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  reload,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  addDoc,
  collection,
  query,
  where,
  limit,
  serverTimestamp,
  runTransaction,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const BOOTSTRAPPED_ADMIN_EMAIL = 'lucascgr8@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
auth.languageCode = 'pt';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export interface AppUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'student';
  emailVerified: boolean;
}

export interface CatalogData {
  cargos: Array<Record<string, unknown>>;
  materias: Array<Record<string, unknown>>;
  questoes: Array<Record<string, unknown>>;
}

async function fetchSeedCatalog(): Promise<CatalogData> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Entre na sua conta para acessar as questões do simulado.');
  }
  const token = await user.getIdToken();
  const resp = await fetch('/api/seed', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!resp.ok) {
    throw new Error('Não foi possível carregar o catálogo inicial.');
  }
  return (await resp.json()) as CatalogData;
}

function sanitizeCatalog(catalog: CatalogData): CatalogData {
  return {
    cargos: Array.isArray(catalog.cargos) ? catalog.cargos.slice(0, 200) : [],
    materias: Array.isArray(catalog.materias) ? catalog.materias.slice(0, 1000) : [],
    questoes: Array.isArray(catalog.questoes) ? catalog.questoes.slice(0, 2000) : [],
  };
}

async function resolveUserRole(user: User): Promise<'admin' | 'student'> {
  if (
    user.emailVerified &&
    user.email &&
    user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  ) {
    return 'admin';
  }
  const adminPath = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists() ? 'admin' : 'student';
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, adminPath);
  }
}

async function ensureUserProfile(user: User): Promise<void> {
  const profilePath = `usuarios/${user.uid}`;
  try {
    const ref = doc(db, 'usuarios', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await runTransaction(db, async (tx) => {
        const txSnap = await tx.get(ref);
        if (!txSnap.exists()) {
          tx.set(ref, {
            uid: user.uid,
            email: (user.email || 'usuario@simulaconcurso.local').slice(0, 254),
            displayName: (user.displayName || user.email || 'Estudante').slice(0, 120),
            role: 'student',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }
}

function mapFirebaseAuthError(error: unknown): Error {
  const code = typeof (error as { code?: unknown })?.code === 'string'
    ? (error as { code: string }).code
    : '';
  switch (code) {
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return new Error('Informe um endereço de e-mail válido.');
    case 'auth/user-disabled':
      return new Error('Esta conta foi desativada.');
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return new Error('E-mail ou senha incorretos.');
    case 'auth/email-already-in-use':
      return new Error('Este e-mail já está cadastrado. Tente entrar ou recuperar sua senha.');
    case 'auth/weak-password':
      return new Error('A senha deve ter pelo menos 6 caracteres (recomendamos 8 ou mais).');
    case 'auth/too-many-requests':
      return new Error('Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.');
    case 'auth/operation-not-allowed':
      return new Error('O provedor E-mail/Senha ainda não está ativado no Firebase Console (Authentication > Sign-in method).');
    case 'auth/popup-closed-by-user':
      return new Error('Login com Google cancelado.');
    case 'auth/network-request-failed':
      return new Error('Erro de conexão com o Firebase. Verifique sua internet e tente novamente.');
    default:
      return error instanceof Error ? error : new Error('Não foi possível autenticar no Firebase.');
  }
}

async function toAppUser(user: User): Promise<AppUser> {
  if (!user.emailVerified) {
    return {
      id: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email || 'Estudante',
      role: 'student',
      emailVerified: false,
    };
  }
  await ensureUserProfile(user);
  const role = await resolveUserRole(user);
  return {
    id: user.uid,
    email: user.email || '',
    displayName: user.displayName || user.email || 'Estudante',
    role,
    emailVerified: user.emailVerified,
  };
}

export async function signInWithGoogle(): Promise<AppUser> {
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    return await toAppUser(cred.user);
  } catch (error) {
    throw mapFirebaseAuthError(error);
  }
}

export async function signInWithEmail(email: string, password: string): Promise<AppUser> {
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    if (cred.user.emailVerified) {
      await cred.user.getIdToken(true);
    }
    return await toAppUser(cred.user);
  } catch (error) {
    throw mapFirebaseAuthError(error);
  }
}

export async function registerWithEmail(name: string, email: string, password: string): Promise<AppUser> {
  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const cleanName = name.trim().slice(0, 120);
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName });
    }
    await sendEmailVerification(cred.user);
    return await toAppUser(cred.user);
  } catch (error) {
    throw mapFirebaseAuthError(error);
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (error) {
    const code = typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : '';
    if (code === 'auth/user-not-found') {
      return;
    }
    throw mapFirebaseAuthError(error);
  }
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Entre na sua conta para reenviar o e-mail de confirmação.');
  }
  try {
    await sendEmailVerification(auth.currentUser);
  } catch (error) {
    throw mapFirebaseAuthError(error);
  }
}

export async function refreshVerification(): Promise<{ verified: boolean; user: AppUser | null }> {
  if (!auth.currentUser) {
    return { verified: false, user: null };
  }
  try {
    await reload(auth.currentUser);
    if (!auth.currentUser.emailVerified) {
      return { verified: false, user: null };
    }
    await auth.currentUser.getIdToken(true);
    const user = await toAppUser(auth.currentUser);
    return { verified: true, user };
  } catch (error) {
    throw mapFirebaseAuthError(error);
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function getIdToken(forceRefresh = false): Promise<string> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  return auth.currentUser.getIdToken(forceRefresh);
}

export async function loadCatalog(isAdmin: boolean): Promise<{ catalog: CatalogData; version: number; seededLocally?: boolean }> {
  const path = 'config/catalogo';
  const ref = doc(db, 'config', 'catalogo');
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (snap.exists()) {
    const data = snap.data();
    const loadedCatalog: CatalogData = {
      cargos: Array.isArray(data.cargos) ? data.cargos : [],
      materias: Array.isArray(data.materias) ? data.materias : [],
      questoes: Array.isArray(data.questoes) ? data.questoes : [],
    };
    let loadedVersion = typeof data.version === 'number' ? data.version : 1;

    const isPdfStub = (q: Record<string, unknown>): boolean => {
      const en = String(q.enunciado || '');
      const alts = Array.isArray(q.alternativas) ? q.alternativas : [];
      return (
        en.includes('consulte o enunciado') ||
        alts.some((a) => String(a).includes('no caderno'))
      );
    };
    const hasStubs =
      loadedCatalog.questoes.some(isPdfStub) ||
      loadedCatalog.cargos.some(
        (c) =>
          c.id === 'cargo_pmerj_soldado_2024' &&
          String(c.descricao || '').includes('caderno oficial')
      );

    let needsSeedSync = hasStubs;
    if (!needsSeedSync) {
      try {
        const sumResp = await fetch('/api/public-summary');
        if (sumResp.ok) {
          const sum = (await sumResp.json()) as {
            cargos?: Array<{ id?: string }>;
            materias?: Array<{ id?: string }>;
            estudeGratisCount?: number;
          };
          const curCargoIds = new Set(loadedCatalog.cargos.map((c) => String(c.id || '')));
          const curMatIds = new Set(loadedCatalog.materias.map((m) => String(m.id || '')));
          const curEgCount = loadedCatalog.questoes.filter((q) =>
            String(q.id || '').startsWith('eg_')
          ).length;
          const missingCargo =
            Array.isArray(sum.cargos) && sum.cargos.some((c) => c.id && !curCargoIds.has(c.id));
          const missingMat =
            Array.isArray(sum.materias) && sum.materias.some((m) => m.id && !curMatIds.has(m.id));
          const missingEg =
            typeof sum.estudeGratisCount === 'number' && curEgCount < sum.estudeGratisCount;
          if (missingCargo || missingMat || missingEg) {
            needsSeedSync = true;
          }
        }
      } catch {
        // Ignora erro de rede ao consultar resumo público
      }
    }

    if (needsSeedSync) {
      try {
        const seed = sanitizeCatalog(await fetchSeedCatalog());
        const seedQMap = new Map(seed.questoes.map((q) => [String(q.id || ''), q]));
        const seedCMap = new Map(seed.cargos.map((c) => [String(c.id || ''), c]));

        let changed = false;
        const upgradedCargos = loadedCatalog.cargos.map((c) => {
          if (
            c.id === 'cargo_pmerj_soldado_2024' &&
            String(c.descricao || '').includes('caderno oficial') &&
            seedCMap.has('cargo_pmerj_soldado_2024')
          ) {
            changed = true;
            return seedCMap.get('cargo_pmerj_soldado_2024')!;
          }
          return c;
        });
        const existingCargoIds = new Set(upgradedCargos.map((c) => String(c.id || '')));
        for (const sc of seed.cargos) {
          const scId = String(sc.id || '');
          if (scId && !existingCargoIds.has(scId) && upgradedCargos.length < 200) {
            existingCargoIds.add(scId);
            upgradedCargos.push(sc);
            changed = true;
          }
        }

        const mergedMaterias = [...loadedCatalog.materias];
        const existingMatIds = new Set(mergedMaterias.map((m) => String(m.id || '')));
        for (const sm of seed.materias) {
          const smId = String(sm.id || '');
          if (smId && !existingMatIds.has(smId) && mergedMaterias.length < 1000) {
            existingMatIds.add(smId);
            mergedMaterias.push(sm);
            changed = true;
          }
        }

        const upgradedQuestoes = loadedCatalog.questoes.map((q) => {
          const qId = String(q.id || '');
          if (isPdfStub(q) && seedQMap.has(qId)) {
            changed = true;
            return seedQMap.get(qId)!;
          }
          return q;
        });
        const existingQuestaoIds = new Set(upgradedQuestoes.map((q) => String(q.id || '')));
        for (const sq of seed.questoes) {
          const sqId = String(sq.id || '');
          if (
            sqId.startsWith('eg_') &&
            !existingQuestaoIds.has(sqId) &&
            upgradedQuestoes.length < 2000
          ) {
            existingQuestaoIds.add(sqId);
            upgradedQuestoes.push(sq);
            changed = true;
          }
        }

        if (changed) {
          loadedCatalog.cargos = upgradedCargos;
          loadedCatalog.materias = mergedMaterias;
          loadedCatalog.questoes = upgradedQuestoes;
          if (isAdmin && auth.currentUser) {
            try {
              const saved = await saveCatalog(loadedCatalog, loadedVersion);
              loadedVersion = saved.version;
            } catch {
              // Se houver conflito ou falha transitória, mantém os dados hidratados em memória
            }
          }
        }
      } catch {
        // Ignora erro ao buscar /api/seed e retorna o catálogo atual
      }
    }

    return {
      catalog: loadedCatalog,
      version: loadedVersion,
    };
  }

  const seed = sanitizeCatalog(await fetchSeedCatalog());
  if (isAdmin && auth.currentUser) {
    const currentUid = auth.currentUser.uid;
    try {
      const result = await runTransaction(db, async (tx) => {
        const txSnap = await tx.get(ref);
        if (txSnap.exists()) {
          const existing = txSnap.data();
          return {
            catalog: {
              cargos: Array.isArray(existing.cargos) ? existing.cargos : [],
              materias: Array.isArray(existing.materias) ? existing.materias : [],
              questoes: Array.isArray(existing.questoes) ? existing.questoes : [],
            },
            version: typeof existing.version === 'number' ? existing.version : 1,
          };
        }
        tx.set(ref, {
          version: 1,
          cargos: seed.cargos,
          materias: seed.materias,
          questoes: seed.questoes,
          updatedAt: serverTimestamp(),
          updatedBy: currentUid,
        });
        return { catalog: seed, version: 1 };
      });
      return result;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
  return { catalog: seed, version: 0, seededLocally: true };
}

export async function saveCatalog(
  catalog: CatalogData,
  expectedVersion: number
): Promise<{ version: number }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Entre na sua conta para salvar o catálogo.');
  const path = 'config/catalogo';
  const clean = sanitizeCatalog(catalog);
  try {
    const nextVersion = await runTransaction(db, async (tx) => {
      const ref = doc(db, 'config', 'catalogo');
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, {
          version: 1,
          cargos: clean.cargos,
          materias: clean.materias,
          questoes: clean.questoes,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        return 1;
      }
      const curVersion = snap.data().version;
      if (curVersion !== expectedVersion) {
        throw new Error('O catálogo mudou em outra sessão. Recarregue antes de salvar.');
      }
      const updatedVersion = expectedVersion + 1;
      tx.update(ref, {
        version: updatedVersion,
        cargos: clean.cargos,
        materias: clean.materias,
        questoes: clean.questoes,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      return updatedVersion;
    });
    return { version: nextVersion };
  } catch (error) {
    if (error instanceof Error && error.message.includes('O catálogo mudou')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resetCatalog(expectedVersion: number): Promise<{ catalog: CatalogData; version: number }> {
  const seed = sanitizeCatalog(await fetchSeedCatalog());
  const { version } = await saveCatalog(seed, expectedVersion);
  return { catalog: seed, version };
}

export async function loadResults(uid: string): Promise<{ results: Array<Record<string, unknown>> }> {
  const path = `usuarios/${uid}/resultados`;
  try {
    const q = query(
      collection(db, 'usuarios', uid, 'resultados'),
      where('userId', '==', uid),
      limit(500)
    );
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => {
      const data = d.data();
      const createdAtMs =
        data.createdAt && typeof data.createdAt.toMillis === 'function'
          ? data.createdAt.toMillis()
          : Date.parse(String(data.data || '')) || 0;
      return {
        _sortMs: createdAtMs,
        result: {
          id: d.id,
          revisao: Array.isArray(data.revisao) ? data.revisao : [],
          acertos: Number(data.acertos) || 0,
          erros: Number(data.erros) || 0,
          pct: Number(data.pct) || 0,
          tempoTotal: Number(data.tempoTotal) || 0,
          cargo: String(data.cargo || '—'),
          modo: data.modo === 'simulado' ? 'simulado' : 'treino',
          data: String(data.data || new Date().toISOString()),
        },
      };
    });
    rows.sort((a, b) => b._sortMs - a._sortMs);
    return { results: rows.map((r) => r.result) };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveResult(
  uid: string,
  payload: {
    modo: 'treino' | 'simulado';
    tempoTotal: number;
    answers: Array<{ id: string; resposta: string | null }>;
  },
  catalog: CatalogData
): Promise<{ result: Record<string, unknown> }> {
  const path = `usuarios/${uid}/resultados`;
  const questoesMap = new Map(
    catalog.questoes.map((q) => [String(q.id || ''), q])
  );
  const materiasMap = new Map(
    catalog.materias.map((m) => [String(m.id || ''), m])
  );
  const cargosMap = new Map(
    catalog.cargos.map((c) => [String(c.id || ''), c])
  );

  const boundedAnswers = payload.answers.slice(0, 50);
  const seen = new Set<string>();
  const revisao: Array<Record<string, unknown>> = [];

  for (const item of boundedAnswers) {
    const q = questoesMap.get(String(item.id || ''));
    if (!q || seen.has(String(q.id))) {
      throw new Error('Questão inválida no resultado.');
    }
    const r = ['A', 'B', 'C', 'D', 'E'].includes(String(item.resposta || ''))
      ? item.resposta
      : null;
    seen.add(String(q.id));
    const mat = materiasMap.get(String(q.materiaId || ''));
    revisao.push({
      q: {
        ...q,
        materiaNomeSalva: String(mat?.nome || '—'),
      },
      r,
      ok: r === q.gabarito,
    });
  }

  if (revisao.length < 1) {
    throw new Error('O resultado precisa conter ao menos uma questão.');
  }

  const acertos = revisao.filter((x) => x.ok === true).length;
  const total = revisao.length;
  const erros = total - acertos;
  const pct = Math.max(0, Math.min(100, Math.round((acertos * 100) / total)));
  const tempoTotal = Math.max(0, Math.min(86400, Math.round(Number(payload.tempoTotal) || 0)));
  const firstQ = revisao[0].q as Record<string, unknown>;
  const cargoObj = cargosMap.get(String(firstQ.cargoId || ''));
  const cargo = String(cargoObj?.nome || '—').slice(0, 200) || '—';
  const modo = payload.modo === 'simulado' ? 'simulado' : 'treino';
  const data = new Date().toISOString().slice(0, 40);

  try {
    await addDoc(collection(db, 'usuarios', uid, 'resultados'), {
      userId: uid,
      acertos,
      erros,
      pct,
      tempoTotal,
      cargo,
      modo,
      data,
      revisao,
      createdAt: serverTimestamp(),
    });
    return {
      result: {
        revisao,
        acertos,
        erros,
        pct,
        tempoTotal,
        cargo,
        modo,
        data,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAuth(callback: (user: AppUser | null) => void): () => void {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      callback(null);
      return;
    }
    try {
      const appUser = await toAppUser(fbUser);
      callback(appUser);
    } catch (err) {
      console.error('Erro ao inicializar sessão Firebase:', err);
      callback(null);
    }
  });
}

declare global {
  interface Window {
    FirebaseBridge?: {
      projectId: string;
      firestoreDatabaseId: string;
      subscribeAuth: typeof subscribeAuth;
      signInWithGoogle: typeof signInWithGoogle;
      signInWithEmail: typeof signInWithEmail;
      registerWithEmail: typeof registerWithEmail;
      sendPasswordReset: typeof sendPasswordReset;
      resendVerificationEmail: typeof resendVerificationEmail;
      refreshVerification: typeof refreshVerification;
      signOutUser: typeof signOutUser;
      getIdToken: typeof getIdToken;
      loadCatalog: typeof loadCatalog;
      saveCatalog: typeof saveCatalog;
      resetCatalog: typeof resetCatalog;
      loadResults: typeof loadResults;
      saveResult: typeof saveResult;
    };
  }
}

window.FirebaseBridge = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
  subscribeAuth,
  signInWithGoogle,
  signInWithEmail,
  registerWithEmail,
  sendPasswordReset,
  resendVerificationEmail,
  refreshVerification,
  signOutUser,
  getIdToken,
  loadCatalog,
  saveCatalog,
  resetCatalog,
  loadResults,
  saveResult,
};

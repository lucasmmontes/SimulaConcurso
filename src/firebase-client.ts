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
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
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
  updateDoc,
  deleteDoc,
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

export interface UserProfileSettings {
  displayName: string;
  targetCargoId?: string;
  preferredMode?: 'treino' | 'simulado';
  dailyGoal?: number;
  bio?: string;
}

export interface AppUser {
  id: string;
  email: string;
  displayName: string;
  role: 'admin' | 'student';
  emailVerified: boolean;
  providers?: string[];
  createdAt?: string;
  targetCargoId?: string;
  preferredMode?: 'treino' | 'simulado';
  dailyGoal?: number;
  bio?: string;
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

interface StoredProfileFields {
  displayName?: string;
  targetCargoId: string;
  preferredMode: 'treino' | 'simulado';
  dailyGoal: number;
  bio: string;
  createdAt?: string;
}

function normalizeProfileData(data: Record<string, unknown> | undefined, fallbackDisplayName: string): StoredProfileFields {
  const displayName =
    typeof data?.displayName === 'string' && data.displayName.trim()
      ? data.displayName.trim().slice(0, 120)
      : fallbackDisplayName.slice(0, 120);
  const rawCargo = typeof data?.targetCargoId === 'string' ? data.targetCargoId.trim() : '';
  const targetCargoId = VALID_ID_REGEX.test(rawCargo) ? rawCargo.slice(0, 128) : '';
  const preferredMode = data?.preferredMode === 'simulado' ? 'simulado' : 'treino';
  const rawGoal = Number(data?.dailyGoal);
  const dailyGoal =
    Number.isInteger(rawGoal) && rawGoal >= 1 && rawGoal <= 200 ? rawGoal : 20;
  const bio = typeof data?.bio === 'string' ? data.bio.trim().slice(0, 300) : '';
  let createdAt = '';
  const rawCreated = data?.createdAt as { toDate?: () => Date } | undefined;
  if (rawCreated && typeof rawCreated.toDate === 'function') {
    createdAt = rawCreated.toDate().toISOString();
  }
  return { displayName, targetCargoId, preferredMode, dailyGoal, bio, createdAt };
}

async function ensureUserProfile(user: User): Promise<StoredProfileFields> {
  const profilePath = `usuarios/${user.uid}`;
  const fallbackName = (user.displayName || user.email || 'Estudante').slice(0, 120);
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
            displayName: fallbackName,
            role: 'student',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      return normalizeProfileData(undefined, fallbackName);
    }
    return normalizeProfileData(snap.data() as Record<string, unknown>, fallbackName);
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
    case 'auth/requires-recent-login':
      return new Error('Por segurança, saia e entre novamente antes de concluir esta alteração.');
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
  const providers = (user.providerData || [])
    .map((p) => p.providerId)
    .filter((p): p is string => Boolean(p));
  if (!user.emailVerified) {
    return {
      id: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email || 'Estudante',
      role: 'student',
      emailVerified: false,
      providers,
    };
  }
  const stored = await ensureUserProfile(user);
  const role = await resolveUserRole(user);
  return {
    id: user.uid,
    email: user.email || '',
    displayName: stored.displayName || user.displayName || user.email || 'Estudante',
    role,
    emailVerified: user.emailVerified,
    providers,
    createdAt: stored.createdAt || user.metadata?.creationTime || '',
    targetCargoId: stored.targetCargoId,
    preferredMode: stored.preferredMode,
    dailyGoal: stored.dailyGoal,
    bio: stored.bio,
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
        let sumResp = await fetch('/public-summary.json');
        if (!sumResp.ok) {
          sumResp = await fetch('/api/public-summary');
        }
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

export type NewsCategoryType =
  | 'edital_aberto'
  | 'autorizado_previsto'
  | 'prorrogado_retificado'
  | 'concursos_gerais';

export interface AdminNewsItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  category: NewsCategoryType;
  categoryLabel: string;
  publishedAt: string;
  dateLabel: string;
  published: boolean;
  isAdminManaged: boolean;
}

export interface SaveAdminNewsInput {
  id?: string;
  title: string;
  summary: string;
  url?: string;
  source?: string;
  category: NewsCategoryType;
  publishedAt?: string;
  published?: boolean;
}

const NEWS_CATEGORY_LABELS: Record<NewsCategoryType, string> = {
  edital_aberto: 'Edital aberto',
  autorizado_previsto: 'Previsto / Autorizado',
  prorrogado_retificado: 'Prorrogado / Retificado',
  concursos_gerais: 'Concursos e Seleções',
};

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function normalizeNewsCategory(cat: unknown): NewsCategoryType {
  if (
    cat === 'edital_aberto' ||
    cat === 'autorizado_previsto' ||
    cat === 'prorrogado_retificado' ||
    cat === 'concursos_gerais'
  ) {
    return cat;
  }
  return 'concursos_gerais';
}

function sanitizeNewsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 1000);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 1000);
    }
  } catch {
    return '';
  }
  return '';
}

function normalizeNewsDate(rawDate: unknown): { publishedAt: string; dateLabel: string } {
  const str = typeof rawDate === 'string' ? rawDate.trim() : '';
  let dt: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    dt = new Date(`${str}T12:00:00.000Z`);
  } else if (str) {
    const ms = Date.parse(str);
    dt = Number.isFinite(ms) ? new Date(ms) : new Date();
  } else {
    dt = new Date();
  }
  const iso = dt.toISOString().slice(0, 40);
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(dt.getUTCFullYear());
  return {
    publishedAt: iso,
    dateLabel: `${dd}/${mm}/${yyyy}`,
  };
}

function mapDocToNewsItem(id: string, data: Record<string, unknown>): AdminNewsItem {
  const category = normalizeNewsCategory(data.category);
  const categoryLabel =
    typeof data.categoryLabel === 'string' && data.categoryLabel.trim()
      ? data.categoryLabel.trim().slice(0, 60)
      : NEWS_CATEGORY_LABELS[category];
  const { publishedAt, dateLabel } = normalizeNewsDate(data.publishedAt);
  return {
    id,
    title: String(data.title || '').slice(0, 220),
    summary: String(data.summary || '').slice(0, 1500),
    url: sanitizeNewsUrl(data.url),
    source: String(data.source || 'SimulaConcurso').slice(0, 120),
    category,
    categoryLabel,
    publishedAt:
      typeof data.publishedAt === 'string' && data.publishedAt.length >= 10
        ? data.publishedAt.slice(0, 40)
        : publishedAt,
    dateLabel:
      typeof data.dateLabel === 'string' && data.dateLabel.trim()
        ? data.dateLabel.trim().slice(0, 30)
        : dateLabel,
    published: Boolean(data.published),
    isAdminManaged: true,
  };
}

export async function loadPublicNews(): Promise<AdminNewsItem[]> {
  const path = 'noticias';
  try {
    const q = query(
      collection(db, 'noticias'),
      where('published', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapDocToNewsItem(d.id, d.data() as Record<string, unknown>));
    items.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadAdminNews(): Promise<AdminNewsItem[]> {
  if (!auth.currentUser) {
    throw new Error('Entre como administrador para gerenciar as notícias.');
  }
  const path = 'noticias';
  try {
    const q = query(collection(db, 'noticias'), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapDocToNewsItem(d.id, d.data() as Record<string, unknown>));
    items.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAdminNews(input: SaveAdminNewsInput): Promise<AdminNewsItem> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Entre como administrador para salvar notícias.');
  }
  const title = String(input.title || '').trim().slice(0, 220);
  if (title.length < 5) {
    throw new Error('O título da notícia deve ter pelo menos 5 caracteres.');
  }
  const summary = String(input.summary || '').trim().slice(0, 1500);
  const rawUrl = String(input.url || '').trim();
  const url = sanitizeNewsUrl(rawUrl);
  if (rawUrl && !url) {
    throw new Error('A URL externa deve começar com http:// ou https://.');
  }
  const source = (String(input.source || '').trim() || 'SimulaConcurso').slice(0, 120);
  const category = normalizeNewsCategory(input.category);
  const categoryLabel = NEWS_CATEGORY_LABELS[category];
  const { publishedAt, dateLabel } = normalizeNewsDate(input.publishedAt);
  const published = input.published !== false;

  const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
  if (requestedId && !VALID_ID_REGEX.test(requestedId)) {
    throw new Error('Identificador de notícia inválido.');
  }
  const noticiaId =
    requestedId ||
    `news_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `noticias/${noticiaId}`;
  const ref = doc(db, 'noticias', noticiaId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title,
        summary,
        url,
        source,
        category,
        categoryLabel,
        publishedAt,
        dateLabel,
        published,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: noticiaId,
        title,
        summary,
        url,
        source,
        category,
        categoryLabel,
        publishedAt,
        dateLabel,
        published,
        authorUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: noticiaId,
      title,
      summary,
      url,
      source,
      category,
      categoryLabel,
      publishedAt,
      dateLabel,
      published,
      isAdminManaged: true,
    };
  } catch (error) {
    handleFirestoreError(error, existingSnapOperation(requestedId), path);
  }
}

function existingSnapOperation(requestedId: string): OperationType {
  return requestedId ? OperationType.UPDATE : OperationType.CREATE;
}

export async function deleteAdminNews(id: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Entre como administrador para excluir notícias.');
  }
  const cleanId = String(id || '').trim();
  if (!VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador de notícia inválido.');
  }
  const path = `noticias/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'noticias', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateUserProfile(settings: UserProfileSettings): Promise<AppUser> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Entre com uma conta verificada para atualizar seu perfil.');
  }
  const displayName = String(settings.displayName || '').trim().slice(0, 120);
  if (displayName.length < 2) {
    throw new Error('O nome de exibição deve ter pelo menos 2 caracteres.');
  }
  const rawCargo = String(settings.targetCargoId || '').trim();
  if (rawCargo && !VALID_ID_REGEX.test(rawCargo)) {
    throw new Error('Cargo de interesse inválido.');
  }
  const targetCargoId = rawCargo.slice(0, 128);
  const preferredMode = settings.preferredMode === 'simulado' ? 'simulado' : 'treino';
  const parsedGoal = Math.round(Number(settings.dailyGoal));
  const dailyGoal =
    Number.isFinite(parsedGoal) && parsedGoal >= 1 && parsedGoal <= 200 ? parsedGoal : 20;
  const bio = String(settings.bio || '').trim().slice(0, 300);

  if (user.displayName !== displayName) {
    try {
      await updateProfile(user, { displayName });
    } catch (error) {
      throw mapFirebaseAuthError(error);
    }
  }

  const profilePath = `usuarios/${user.uid}`;
  const ref = doc(db, 'usuarios', user.uid);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: (user.email || 'usuario@simulaconcurso.local').slice(0, 254),
        displayName,
        targetCargoId,
        preferredMode,
        dailyGoal,
        bio,
        role: 'student',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        targetCargoId,
        preferredMode,
        dailyGoal,
        bio,
        updatedAt: serverTimestamp(),
      });
    }
    return await toAppUser(user);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Entre na sua conta para alterar a senha.');
  }
  const hasPasswordProvider = (user.providerData || []).some(
    (p) => p.providerId === 'password'
  );
  if (!hasPasswordProvider) {
    throw new Error('Sua conta utiliza login pelo Google e não possui senha local.');
  }
  if (!currentPassword) {
    throw new Error('Informe sua senha atual.');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    throw new Error('A nova senha deve ter entre 8 e 128 caracteres.');
  }
  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
  } catch (error) {
    const code = typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('A senha atual informada está incorreta.');
    }
    throw mapFirebaseAuthError(error);
  }
}

export type ConcursoPhaseType =
  | 'previsto_autorizado'
  | 'edital_publicado'
  | 'inscricoes_abertas'
  | 'retificado_prorrogado'
  | 'provas_etapas'
  | 'gabarito_resultado';

export interface FavoriteConcurso {
  id: string;
  userId: string;
  orgao: string;
  title: string;
  uf: string;
  regionLabel: string;
  vagas: string;
  salario: string;
  cargosResumo: string;
  escolaridade: string;
  banca: string;
  inscricoesAte: string;
  phase: ConcursoPhaseType;
  phaseLabel: string;
  phaseStep: number;
  phaseDetail: string;
  editalUrl: string;
  editalLabel: string;
  notes: string;
  savedAt: string;
  updatedAt: string;
}

export interface SaveFavoriteConcursoInput {
  id: string;
  orgao: string;
  title: string;
  uf: string;
  regionLabel?: string;
  vagas?: string;
  salario?: string;
  cargosResumo?: string;
  escolaridade?: string;
  banca?: string;
  inscricoesAte?: string;
  phase: ConcursoPhaseType;
  phaseLabel: string;
  phaseStep: number;
  phaseDetail?: string;
  editalUrl?: string;
  editalLabel?: string;
  notes?: string;
}

function normalizeConcursoPhase(phase: unknown): ConcursoPhaseType {
  if (
    phase === 'previsto_autorizado' ||
    phase === 'edital_publicado' ||
    phase === 'inscricoes_abertas' ||
    phase === 'retificado_prorrogado' ||
    phase === 'provas_etapas' ||
    phase === 'gabarito_resultado'
  ) {
    return phase;
  }
  return 'inscricoes_abertas';
}

function timestampToIso(val: unknown): string {
  const maybeTs = val as { toDate?: () => Date } | undefined;
  if (maybeTs && typeof maybeTs.toDate === 'function') {
    return maybeTs.toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val.trim().slice(0, 40);
  }
  return new Date().toISOString();
}

function mapDocToFavoriteConcurso(
  docId: string,
  userId: string,
  data: Record<string, unknown>
): FavoriteConcurso {
  const rawStep = Math.round(Number(data.phaseStep));
  const phaseStep = Number.isFinite(rawStep) && rawStep >= 1 && rawStep <= 5 ? rawStep : 3;
  return {
    id: docId,
    userId,
    orgao: String(data.orgao || 'Concurso Público').slice(0, 200),
    title: String(data.title || 'Concurso Público').slice(0, 300),
    uf: String(data.uf || 'NACIONAL').slice(0, 40),
    regionLabel: String(data.regionLabel || '').slice(0, 80),
    vagas: String(data.vagas || '').slice(0, 120),
    salario: String(data.salario || '').slice(0, 120),
    cargosResumo: String(data.cargosResumo || '').slice(0, 240),
    escolaridade: String(data.escolaridade || '').slice(0, 120),
    banca: String(data.banca || '').slice(0, 120),
    inscricoesAte: String(data.inscricoesAte || '').slice(0, 120),
    phase: normalizeConcursoPhase(data.phase),
    phaseLabel: String(data.phaseLabel || 'Inscrições Abertas').slice(0, 80),
    phaseStep,
    phaseDetail: String(data.phaseDetail || '').slice(0, 500),
    editalUrl: sanitizeNewsUrl(data.editalUrl),
    editalLabel: String(data.editalLabel || 'Acessar Edital').slice(0, 120),
    notes: String(data.notes || '').slice(0, 500),
    savedAt: timestampToIso(data.savedAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export async function loadFavoriteConcursos(userId: string): Promise<FavoriteConcurso[]> {
  const user = auth.currentUser;
  if (!user || user.uid !== userId) {
    return [];
  }
  const path = `usuarios/${userId}/favoritos`;
  try {
    const q = query(
      collection(db, 'usuarios', userId, 'favoritos'),
      where('userId', '==', userId),
      limit(150)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      mapDocToFavoriteConcurso(d.id, userId, d.data() as Record<string, unknown>)
    );
    list.sort((a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFavoriteConcurso(
  userId: string,
  input: SaveFavoriteConcursoInput
): Promise<FavoriteConcurso> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== userId) {
    throw new Error('Entre com uma conta verificada para salvar concursos favoritos.');
  }
  const concursoId = String(input.id || '').trim();
  if (!VALID_ID_REGEX.test(concursoId)) {
    throw new Error('Identificador de concurso inválido.');
  }
  const orgao = (String(input.orgao || '').trim() || 'Concurso Público').slice(0, 200);
  const title = (String(input.title || '').trim() || orgao).slice(0, 300);
  const uf = (String(input.uf || '').trim() || 'NACIONAL').slice(0, 40);
  const regionLabel = String(input.regionLabel || '').trim().slice(0, 80);
  const vagas = String(input.vagas || '').trim().slice(0, 120);
  const salario = String(input.salario || '').trim().slice(0, 120);
  const cargosResumo = String(input.cargosResumo || '').trim().slice(0, 240);
  const escolaridade = String(input.escolaridade || '').trim().slice(0, 120);
  const banca = String(input.banca || '').trim().slice(0, 120);
  const inscricoesAte = String(input.inscricoesAte || '').trim().slice(0, 120);
  const phase = normalizeConcursoPhase(input.phase);
  const phaseLabel = (String(input.phaseLabel || '').trim() || 'Em andamento').slice(0, 80);
  const rawStep = Math.round(Number(input.phaseStep));
  const phaseStep = Number.isFinite(rawStep) && rawStep >= 1 && rawStep <= 5 ? rawStep : 3;
  const phaseDetail = String(input.phaseDetail || '').trim().slice(0, 500);
  const editalUrl = sanitizeNewsUrl(input.editalUrl);
  const editalLabel = String(input.editalLabel || 'Acessar Edital').trim().slice(0, 120);
  const notes = String(input.notes || '').trim().slice(0, 500);

  const path = `usuarios/${userId}/favoritos/${concursoId}`;
  const ref = doc(db, 'usuarios', userId, 'favoritos', concursoId);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        orgao,
        title,
        uf,
        regionLabel,
        vagas,
        salario,
        cargosResumo,
        escolaridade,
        banca,
        inscricoesAte,
        phase,
        phaseLabel,
        phaseStep,
        phaseDetail,
        editalUrl,
        editalLabel,
        notes,
        updatedAt: serverTimestamp(),
      });
      const existingData = existingSnap.data() as Record<string, unknown>;
      return mapDocToFavoriteConcurso(concursoId, userId, {
        ...existingData,
        orgao,
        title,
        uf,
        regionLabel,
        vagas,
        salario,
        cargosResumo,
        escolaridade,
        banca,
        inscricoesAte,
        phase,
        phaseLabel,
        phaseStep,
        phaseDetail,
        editalUrl,
        editalLabel,
        notes,
        updatedAt: new Date().toISOString(),
      });
    } else {
      await ensureUserProfile(user);
      await setDoc(ref, {
        id: concursoId,
        userId,
        orgao,
        title,
        uf,
        regionLabel,
        vagas,
        salario,
        cargosResumo,
        escolaridade,
        banca,
        inscricoesAte,
        phase,
        phaseLabel,
        phaseStep,
        phaseDetail,
        editalUrl,
        editalLabel,
        notes,
        savedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const nowIso = new Date().toISOString();
      return {
        id: concursoId,
        userId,
        orgao,
        title,
        uf,
        regionLabel,
        vagas,
        salario,
        cargosResumo,
        escolaridade,
        banca,
        inscricoesAte,
        phase,
        phaseLabel,
        phaseStep,
        phaseDetail,
        editalUrl,
        editalLabel,
        notes,
        savedAt: nowIso,
        updatedAt: nowIso,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeFavoriteConcurso(
  userId: string,
  concursoId: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== userId) {
    throw new Error('Entre na sua conta para gerenciar concursos favoritos.');
  }
  const cleanId = String(concursoId || '').trim();
  if (!VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador de concurso inválido.');
  }
  const path = `usuarios/${userId}/favoritos/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'usuarios', userId, 'favoritos', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type NewsSourceParser = 'auto' | 'html_links' | 'rss';
export type NewsSourceCategoryPref = 'auto' | NewsCategoryType;
export type NewsSourceStatus = 'pendente' | 'ok' | 'erro';

export interface NewsSourceItem {
  id: string;
  name: string;
  url: string;
  parserType: NewsSourceParser;
  defaultCategory: NewsSourceCategoryPref;
  active: boolean;
  priority: number;
  maxItems: number;
  notes: string;
  lastStatus: NewsSourceStatus;
  lastError: string;
  lastExtractedCount: number;
  lastCheckedAt: string;
}

export interface SaveNewsSourceInput {
  id?: string;
  name: string;
  url: string;
  parserType?: NewsSourceParser;
  defaultCategory?: NewsSourceCategoryPref;
  active?: boolean;
  priority?: number;
  maxItems?: number;
  notes?: string;
  lastStatus?: NewsSourceStatus;
  lastError?: string;
  lastExtractedCount?: number;
  lastCheckedAt?: string;
}

function normalizeSourceParser(val: unknown): NewsSourceParser {
  if (val === 'html_links' || val === 'rss' || val === 'auto') return val;
  return 'auto';
}

function normalizeSourceCategoryPref(val: unknown): NewsSourceCategoryPref {
  if (
    val === 'auto' ||
    val === 'edital_aberto' ||
    val === 'autorizado_previsto' ||
    val === 'prorrogado_retificado' ||
    val === 'concursos_gerais'
  ) {
    return val;
  }
  return 'auto';
}

function normalizeSourceStatus(val: unknown): NewsSourceStatus {
  if (val === 'ok' || val === 'erro' || val === 'pendente') return val;
  return 'pendente';
}

function mapDocToNewsSource(
  id: string,
  data: Record<string, unknown>
): NewsSourceItem {
  const rawPriority = Math.round(Number(data.priority));
  const priority =
    Number.isFinite(rawPriority) && rawPriority >= 1 && rawPriority <= 1000
      ? rawPriority
      : 50;
  const rawMax = Math.round(Number(data.maxItems));
  const maxItems =
    Number.isFinite(rawMax) && rawMax >= 1 && rawMax <= 40 ? rawMax : 12;
  const rawCount = Math.round(Number(data.lastExtractedCount));
  const lastExtractedCount =
    Number.isFinite(rawCount) && rawCount >= 0 && rawCount <= 100 ? rawCount : 0;

  return {
    id,
    name: String(data.name || 'Fonte externa').slice(0, 120),
    url: sanitizeNewsUrl(data.url),
    parserType: normalizeSourceParser(data.parserType),
    defaultCategory: normalizeSourceCategoryPref(data.defaultCategory),
    active: data.active !== false,
    priority,
    maxItems,
    notes: String(data.notes || '').slice(0, 500),
    lastStatus: normalizeSourceStatus(data.lastStatus),
    lastError: String(data.lastError || '').slice(0, 400),
    lastExtractedCount,
    lastCheckedAt: String(data.lastCheckedAt || '').slice(0, 40),
  };
}

export async function loadPublicNewsSources(): Promise<NewsSourceItem[]> {
  const path = 'fontes_noticias';
  try {
    const q = query(
      collection(db, 'fontes_noticias'),
      where('active', '==', true),
      limit(40)
    );
    const snap = await getDocs(q);
    const list = snap.docs
      .map((d) => mapDocToNewsSource(d.id, d.data() as Record<string, unknown>))
      .filter((s) => Boolean(s.url));
    list.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name, 'pt-BR'));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadAdminNewsSources(): Promise<NewsSourceItem[]> {
  if (!auth.currentUser) {
    throw new Error('Entre como administrador para gerenciar as fontes de notícias.');
  }
  const path = 'fontes_noticias';
  try {
    const q = query(collection(db, 'fontes_noticias'), limit(100));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      mapDocToNewsSource(d.id, d.data() as Record<string, unknown>)
    );
    list.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name, 'pt-BR'));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAdminNewsSource(
  input: SaveNewsSourceInput
): Promise<NewsSourceItem> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Entre como administrador para salvar links de fontes de notícias.');
  }
  const name = String(input.name || '').trim().slice(0, 120);
  if (name.length < 2) {
    throw new Error('O nome da fonte deve ter pelo menos 2 caracteres.');
  }
  const url = sanitizeNewsUrl(input.url);
  if (!url || url.length < 10) {
    throw new Error('Informe uma URL válida começando com http:// ou https://.');
  }
  const parserType = normalizeSourceParser(input.parserType);
  const defaultCategory = normalizeSourceCategoryPref(input.defaultCategory);
  const active = input.active !== false;
  const rawPriority = Math.round(Number(input.priority));
  const priority =
    Number.isFinite(rawPriority) && rawPriority >= 1 && rawPriority <= 1000
      ? rawPriority
      : 50;
  const rawMax = Math.round(Number(input.maxItems));
  const maxItems =
    Number.isFinite(rawMax) && rawMax >= 1 && rawMax <= 40 ? rawMax : 12;
  const notes = String(input.notes || '').trim().slice(0, 500);
  const lastStatus = normalizeSourceStatus(input.lastStatus);
  const lastError = String(input.lastError || '').trim().slice(0, 400);
  const rawCount = Math.round(Number(input.lastExtractedCount));
  const lastExtractedCount =
    Number.isFinite(rawCount) && rawCount >= 0 && rawCount <= 100 ? rawCount : 0;
  const lastCheckedAt = String(input.lastCheckedAt || '').trim().slice(0, 40);

  const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
  if (requestedId && !VALID_ID_REGEX.test(requestedId)) {
    throw new Error('Identificador da fonte inválido.');
  }
  const sourceId =
    requestedId ||
    `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `fontes_noticias/${sourceId}`;
  const ref = doc(db, 'fontes_noticias', sourceId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name,
        url,
        parserType,
        defaultCategory,
        active,
        priority,
        maxItems,
        notes,
        lastStatus,
        lastError,
        lastExtractedCount,
        lastCheckedAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: sourceId,
        name,
        url,
        parserType,
        defaultCategory,
        active,
        priority,
        maxItems,
        notes,
        lastStatus,
        lastError,
        lastExtractedCount,
        lastCheckedAt,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: sourceId,
      name,
      url,
      parserType,
      defaultCategory,
      active,
      priority,
      maxItems,
      notes,
      lastStatus,
      lastError,
      lastExtractedCount,
      lastCheckedAt,
    };
  } catch (error) {
    handleFirestoreError(error, existingSnapOperation(requestedId), path);
  }
}

export async function deleteAdminNewsSource(id: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Entre como administrador para remover fontes de notícias.');
  }
  const cleanId = String(id || '').trim();
  if (!VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador de fonte inválido.');
  }
  const path = `fontes_noticias/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'fontes_noticias', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type QuestionCommentKind = 'comentario' | 'dica' | 'duvida' | 'gabarito_extra';

export interface QuestionCommentItem {
  id: string;
  questaoId: string;
  userId: string;
  authorName: string;
  authorRole: 'student' | 'admin';
  tipo: QuestionCommentKind;
  text: string;
  questaoPreview: string;
  hidden: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveQuestionCommentInput {
  id?: string;
  questaoId: string;
  questaoPreview?: string;
  tipo?: QuestionCommentKind;
  text: string;
}

function normalizeCommentKind(val: unknown): QuestionCommentKind {
  if (val === 'dica' || val === 'duvida' || val === 'gabarito_extra' || val === 'comentario') {
    return val;
  }
  return 'comentario';
}

function mapDocToQuestionComment(
  id: string,
  data: Record<string, unknown>
): QuestionCommentItem {
  return {
    id,
    questaoId: String(data.questaoId || '').slice(0, 128),
    userId: String(data.userId || '').slice(0, 128),
    authorName: String(data.authorName || 'Estudante').slice(0, 120),
    authorRole: data.authorRole === 'admin' ? 'admin' : 'student',
    tipo: normalizeCommentKind(data.tipo),
    text: String(data.text || '').slice(0, 1200),
    questaoPreview: String(data.questaoPreview || '').slice(0, 180),
    hidden: Boolean(data.hidden),
    pinned: Boolean(data.pinned),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export async function loadQuestionComments(
  questaoId: string,
  includeHidden = false
): Promise<QuestionCommentItem[]> {
  if (!auth.currentUser) {
    return [];
  }
  const cleanQId = String(questaoId || '').trim();
  if (!VALID_ID_REGEX.test(cleanQId)) {
    return [];
  }
  const path = 'questoes_comentarios';
  try {
    const q = includeHidden
      ? query(
          collection(db, 'questoes_comentarios'),
          where('questaoId', '==', cleanQId),
          limit(80)
        )
      : query(
          collection(db, 'questoes_comentarios'),
          where('questaoId', '==', cleanQId),
          where('hidden', '==', false),
          limit(50)
        );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      mapDocToQuestionComment(d.id, d.data() as Record<string, unknown>)
    );
    list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveQuestionComment(
  input: SaveQuestionCommentInput
): Promise<QuestionCommentItem> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Entre com uma conta verificada para comentar nas questões.');
  }
  const questaoId = String(input.questaoId || '').trim();
  if (!VALID_ID_REGEX.test(questaoId)) {
    throw new Error('Questão inválida para comentário.');
  }
  const text = String(input.text || '').trim().slice(0, 1200);
  if (text.length < 3) {
    throw new Error('Escreva um comentário com pelo menos 3 caracteres.');
  }
  const tipo = normalizeCommentKind(input.tipo);
  const questaoPreview = String(input.questaoPreview || '').trim().slice(0, 180);

  const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
  if (requestedId && !VALID_ID_REGEX.test(requestedId)) {
    throw new Error('Identificador do comentário inválido.');
  }
  const comentarioId =
    requestedId ||
    `com_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `questoes_comentarios/${comentarioId}`;
  const ref = doc(db, 'questoes_comentarios', comentarioId);

  try {
    const profile = await ensureUserProfile(user);
    const authorName = (
      profile.displayName ||
      user.displayName ||
      'Estudante'
    )
      .trim()
      .slice(0, 120) || 'Estudante';
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      await updateDoc(ref, {
        text,
        tipo,
        authorName,
        updatedAt: serverTimestamp(),
      });
      return mapDocToQuestionComment(comentarioId, {
        ...existingData,
        text,
        tipo,
        authorName,
        updatedAt: new Date().toISOString(),
      });
    }
    const role = await resolveUserRole(user);
    await setDoc(ref, {
      id: comentarioId,
      questaoId,
      userId: user.uid,
      authorName,
      authorRole: role,
      tipo,
      text,
      questaoPreview,
      hidden: false,
      pinned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const nowIso = new Date().toISOString();
    return {
      id: comentarioId,
      questaoId,
      userId: user.uid,
      authorName,
      authorRole: role,
      tipo,
      text,
      questaoPreview,
      hidden: false,
      pinned: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, existingSnapOperation(requestedId), path);
  }
}

export async function moderateQuestionComment(
  id: string,
  patch: { hidden?: boolean; pinned?: boolean }
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Acesso restrito ao administrador.');
  }
  const cleanId = String(id || '').trim();
  if (!VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador do comentário inválido.');
  }
  const path = `questoes_comentarios/${cleanId}`;
  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof patch.hidden === 'boolean') updatePayload.hidden = patch.hidden;
  if (typeof patch.pinned === 'boolean') updatePayload.pinned = patch.pinned;
  try {
    await updateDoc(doc(db, 'questoes_comentarios', cleanId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteQuestionComment(id: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Entre na sua conta para excluir o comentário.');
  }
  const cleanId = String(id || '').trim();
  if (!VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador do comentário inválido.');
  }
  const path = `questoes_comentarios/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'questoes_comentarios', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type QuestionErrorReason =
  | 'gabarito_errado'
  | 'enunciado_incompleto'
  | 'alternativa_duplicada'
  | 'explicacao_incorreta'
  | 'desatualizada'
  | 'outro';

export type QuestionErrorStatus = 'aberto' | 'em_analise' | 'resolvido' | 'descartado';

export interface QuestionErrorReportItem {
  id: string;
  questaoId: string;
  questaoEnunciado: string;
  cargoNome: string;
  materiaNome: string;
  banca: string;
  userId: string;
  reporterName: string;
  reason: QuestionErrorReason;
  description: string;
  status: QuestionErrorStatus;
  adminNote: string;
  resolvedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubmitQuestionErrorInput {
  questaoId: string;
  questaoEnunciado: string;
  cargoNome?: string;
  materiaNome?: string;
  banca?: string;
  reason: QuestionErrorReason;
  description: string;
}

function normalizeErrorReason(val: unknown): QuestionErrorReason {
  if (
    val === 'gabarito_errado' ||
    val === 'enunciado_incompleto' ||
    val === 'alternativa_duplicada' ||
    val === 'explicacao_incorreta' ||
    val === 'desatualizada' ||
    val === 'outro'
  ) {
    return val;
  }
  return 'outro';
}

function normalizeErrorStatus(val: unknown): QuestionErrorStatus {
  if (
    val === 'aberto' ||
    val === 'em_analise' ||
    val === 'resolvido' ||
    val === 'descartado'
  ) {
    return val;
  }
  return 'aberto';
}

function mapDocToQuestionError(
  id: string,
  data: Record<string, unknown>
): QuestionErrorReportItem {
  return {
    id,
    questaoId: String(data.questaoId || '').slice(0, 128),
    questaoEnunciado: String(data.questaoEnunciado || '').slice(0, 240),
    cargoNome: String(data.cargoNome || '').slice(0, 120),
    materiaNome: String(data.materiaNome || '').slice(0, 120),
    banca: String(data.banca || '').slice(0, 80),
    userId: String(data.userId || '').slice(0, 128),
    reporterName: String(data.reporterName || 'Estudante').slice(0, 120),
    reason: normalizeErrorReason(data.reason),
    description: String(data.description || '').slice(0, 1000),
    status: normalizeErrorStatus(data.status),
    adminNote: String(data.adminNote || '').slice(0, 600),
    resolvedBy: String(data.resolvedBy || '').slice(0, 128),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export async function submitQuestionErrorReport(
  input: SubmitQuestionErrorInput
): Promise<QuestionErrorReportItem> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Entre com uma conta verificada para relatar erros nas questões.');
  }
  const questaoId = String(input.questaoId || '').trim();
  if (!VALID_ID_REGEX.test(questaoId)) {
    throw new Error('Questão inválida.');
  }
  const questaoEnunciado = (
    String(input.questaoEnunciado || '').trim() || 'Questão do catálogo'
  ).slice(0, 240);
  const cargoNome = String(input.cargoNome || '').trim().slice(0, 120);
  const materiaNome = String(input.materiaNome || '').trim().slice(0, 120);
  const banca = String(input.banca || '').trim().slice(0, 80);
  const reason = normalizeErrorReason(input.reason);
  const description = String(input.description || '').trim().slice(0, 1000);
  if (description.length < 10) {
    throw new Error('Descreva o erro encontrado com pelo menos 10 caracteres.');
  }

  const reportId = `err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `questoes_erros/${reportId}`;
  try {
    const profile = await ensureUserProfile(user);
    const reporterName = (
      profile.displayName ||
      user.displayName ||
      'Estudante'
    )
      .trim()
      .slice(0, 120) || 'Estudante';
    await setDoc(doc(db, 'questoes_erros', reportId), {
      id: reportId,
      questaoId,
      questaoEnunciado,
      cargoNome,
      materiaNome,
      banca,
      userId: user.uid,
      reporterName,
      reason,
      description,
      status: 'aberto',
      adminNote: '',
      resolvedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const nowIso = new Date().toISOString();
    return {
      id: reportId,
      questaoId,
      questaoEnunciado,
      cargoNome,
      materiaNome,
      banca,
      userId: user.uid,
      reporterName,
      reason,
      description,
      status: 'aberto',
      adminNote: '',
      resolvedBy: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadMyQuestionErrorReports(
  userId: string
): Promise<QuestionErrorReportItem[]> {
  const user = auth.currentUser;
  if (!user || user.uid !== userId) {
    return [];
  }
  const path = 'questoes_erros';
  try {
    const q = query(
      collection(db, 'questoes_erros'),
      where('userId', '==', userId),
      limit(100)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      mapDocToQuestionError(d.id, d.data() as Record<string, unknown>)
    );
    list.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadAdminQuestionErrorReports(): Promise<QuestionErrorReportItem[]> {
  if (!auth.currentUser) {
    throw new Error('Entre como administrador para visualizar os relatos de erro.');
  }
  const path = 'questoes_erros';
  try {
    const q = query(collection(db, 'questoes_erros'), limit(200));
    const snap = await getDocs(q);
    const statusOrder: Record<QuestionErrorStatus, number> = {
      aberto: 0,
      em_analise: 1,
      resolvido: 2,
      descartado: 3,
    };
    const list = snap.docs.map((d) =>
      mapDocToQuestionError(d.id, d.data() as Record<string, unknown>)
    );
    list.sort(
      (a, b) =>
        statusOrder[a.status] - statusOrder[b.status] ||
        (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
    );
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateAdminQuestionErrorReport(
  id: string,
  patch: { status: QuestionErrorStatus; adminNote?: string }
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Acesso restrito ao administrador.');
  }
  const cleanId = String(id || '').trim();
  if (!VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador de relato inválido.');
  }
  const path = `questoes_erros/${cleanId}`;
  try {
    await updateDoc(doc(db, 'questoes_erros', cleanId), {
      status: normalizeErrorStatus(patch.status),
      adminNote: String(patch.adminNote || '').trim().slice(0, 600),
      resolvedBy: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteQuestionErrorReport(id: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Entre na sua conta para excluir este relato.');
  }
  const cleanId = String(id || '').trim();
  if (!VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Identificador de relato inválido.');
  }
  const path = `questoes_erros/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'questoes_erros', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface GabaritoGeminiCacheEntry {
  id: string;
  questaoId: string;
  gabarito: 'A' | 'B' | 'C' | 'D' | 'E';
  explicacao: string;
  baseLegal: string;
  dica: string;
  comentariosAlternativas: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E', string>>;
  model: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveGabaritoGeminiCacheInput {
  id: string;
  questaoId?: string;
  gabarito: string;
  explicacao: string;
  baseLegal?: string;
  dica?: string;
  comentariosAlternativas?: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E', string>>;
  model?: string;
}

const GABARITO_LETTERS: Array<'A' | 'B' | 'C' | 'D' | 'E'> = ['A', 'B', 'C', 'D', 'E'];

function normalizeGabaritoCacheText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function computeGabaritoCacheKey(input: {
  enunciado: string;
  alternativas: string[];
  gabarito: string;
}): Promise<string> {
  const normEnunciado = normalizeGabaritoCacheText(input?.enunciado);
  const alts = Array.isArray(input?.alternativas) ? input.alternativas.slice(0, 5) : [];
  const normAlts = alts.map((a) => normalizeGabaritoCacheText(a)).join('||');
  const rawGab = String(input?.gabarito || 'A').trim().toUpperCase().slice(0, 1);
  const maxIdx = Math.max(0, alts.length - 1);
  const idx = GABARITO_LETTERS.indexOf(rawGab as 'A' | 'B' | 'C' | 'D' | 'E');
  const gab = GABARITO_LETTERS[idx >= 0 && idx <= maxIdx ? idx : 0];
  const canonical = `${normEnunciado}::${normAlts}::${gab}`;

  if (globalThis.crypto && globalThis.crypto.subtle) {
    const bytes = new TextEncoder().encode(canonical);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `gab_${hex.slice(0, 32)}`;
  }

  // Fallback determinístico caso WebCrypto não esteja disponível em algum ambiente legado
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `gab_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function normalizeGabaritoLetter(raw: unknown): 'A' | 'B' | 'C' | 'D' | 'E' {
  const up = String(raw || 'A').trim().toUpperCase().slice(0, 1);
  if (up === 'A' || up === 'B' || up === 'C' || up === 'D' || up === 'E') {
    return up;
  }
  return 'A';
}

function mapDocToGabaritoGeminiCache(
  cacheKey: string,
  data: Record<string, unknown>
): GabaritoGeminiCacheEntry {
  const comentariosAlternativas: Partial<Record<'A' | 'B' | 'C' | 'D' | 'E', string>> = {};
  for (const L of GABARITO_LETTERS) {
    const fieldVal = String(data[`alt${L}`] || '').trim().slice(0, 300);
    if (fieldVal) {
      comentariosAlternativas[L] = fieldVal;
    }
  }
  return {
    id: cacheKey,
    questaoId: String(data.questaoId || '').slice(0, 128),
    gabarito: normalizeGabaritoLetter(data.gabarito),
    explicacao: String(data.explicacao || '').slice(0, 3000),
    baseLegal: String(data.baseLegal || '').slice(0, 240),
    dica: String(data.dica || '').slice(0, 240),
    comentariosAlternativas,
    model: String(data.model || 'gemini-4-hydrogen').slice(0, 80),
    createdBy: String(data.createdBy || '').slice(0, 128),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export async function getGabaritoGeminiCache(
  cacheKey: string
): Promise<GabaritoGeminiCacheEntry | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return null;
  }
  const cleanKey = String(cacheKey || '').trim();
  if (!VALID_ID_REGEX.test(cleanKey)) {
    return null;
  }
  const path = `gabarito_gemini_cache/${cleanKey}`;
  try {
    const snap = await getDoc(doc(db, 'gabarito_gemini_cache', cleanKey));
    if (!snap.exists()) {
      return null;
    }
    return mapDocToGabaritoGeminiCache(
      cleanKey,
      snap.data() as Record<string, unknown>
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveGabaritoGeminiCache(
  entry: SaveGabaritoGeminiCacheInput
): Promise<GabaritoGeminiCacheEntry> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Acesso restrito ao administrador para salvar cache do Gemini.');
  }
  const cacheKey = String(entry?.id || '').trim();
  if (!VALID_ID_REGEX.test(cacheKey)) {
    throw new Error('Chave de cache inválida.');
  }
  const rawQId = String(entry?.questaoId || '').trim();
  const questaoId = rawQId && VALID_ID_REGEX.test(rawQId) ? rawQId.slice(0, 128) : '';
  const gabarito = normalizeGabaritoLetter(entry?.gabarito);
  const rawExp = String(entry?.explicacao || '').trim().slice(0, 3000);
  const explicacao =
    rawExp.length >= 10
      ? rawExp
      : `Gabarito oficial: alternativa ${gabarito}.`;
  const baseLegal = String(entry?.baseLegal || '').trim().slice(0, 240);
  const dica = String(entry?.dica || '').trim().slice(0, 240);
  const model = (String(entry?.model || '').trim() || 'gemini-4-hydrogen').slice(0, 80);

  const srcAlts =
    entry?.comentariosAlternativas && typeof entry.comentariosAlternativas === 'object'
      ? entry.comentariosAlternativas
      : {};
  const altA = String(srcAlts.A || '').trim().slice(0, 300);
  const altB = String(srcAlts.B || '').trim().slice(0, 300);
  const altC = String(srcAlts.C || '').trim().slice(0, 300);
  const altD = String(srcAlts.D || '').trim().slice(0, 300);
  const altE = String(srcAlts.E || '').trim().slice(0, 300);

  const path = `gabarito_gemini_cache/${cacheKey}`;
  const ref = doc(db, 'gabarito_gemini_cache', cacheKey);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown>;
      await updateDoc(ref, {
        questaoId,
        gabarito,
        explicacao,
        baseLegal,
        dica,
        altA,
        altB,
        altC,
        altD,
        altE,
        model,
        updatedAt: serverTimestamp(),
      });
      return mapDocToGabaritoGeminiCache(cacheKey, {
        ...existingData,
        questaoId,
        gabarito,
        explicacao,
        baseLegal,
        dica,
        altA,
        altB,
        altC,
        altD,
        altE,
        model,
        updatedAt: new Date().toISOString(),
      });
    }
    await setDoc(ref, {
      id: cacheKey,
      questaoId,
      gabarito,
      explicacao,
      baseLegal,
      dica,
      altA,
      altB,
      altC,
      altD,
      altE,
      model,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const nowIso = new Date().toISOString();
    return mapDocToGabaritoGeminiCache(cacheKey, {
      id: cacheKey,
      questaoId,
      gabarito,
      explicacao,
      baseLegal,
      dica,
      altA,
      altB,
      altC,
      altD,
      altE,
      model,
      createdBy: user.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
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
      loadPublicNews: typeof loadPublicNews;
      loadAdminNews: typeof loadAdminNews;
      saveAdminNews: typeof saveAdminNews;
      deleteAdminNews: typeof deleteAdminNews;
      updateUserProfile: typeof updateUserProfile;
      changePassword: typeof changePassword;
      loadFavoriteConcursos: typeof loadFavoriteConcursos;
      saveFavoriteConcurso: typeof saveFavoriteConcurso;
      removeFavoriteConcurso: typeof removeFavoriteConcurso;
      loadPublicNewsSources: typeof loadPublicNewsSources;
      loadAdminNewsSources: typeof loadAdminNewsSources;
      saveAdminNewsSource: typeof saveAdminNewsSource;
      deleteAdminNewsSource: typeof deleteAdminNewsSource;
      loadQuestionComments: typeof loadQuestionComments;
      saveQuestionComment: typeof saveQuestionComment;
      moderateQuestionComment: typeof moderateQuestionComment;
      deleteQuestionComment: typeof deleteQuestionComment;
      submitQuestionErrorReport: typeof submitQuestionErrorReport;
      loadMyQuestionErrorReports: typeof loadMyQuestionErrorReports;
      loadAdminQuestionErrorReports: typeof loadAdminQuestionErrorReports;
      updateAdminQuestionErrorReport: typeof updateAdminQuestionErrorReport;
      deleteQuestionErrorReport: typeof deleteQuestionErrorReport;
      computeGabaritoCacheKey: typeof computeGabaritoCacheKey;
      getGabaritoGeminiCache: typeof getGabaritoGeminiCache;
      saveGabaritoGeminiCache: typeof saveGabaritoGeminiCache;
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
  loadPublicNews,
  loadAdminNews,
  saveAdminNews,
  deleteAdminNews,
  updateUserProfile,
  changePassword,
  loadFavoriteConcursos,
  saveFavoriteConcurso,
  removeFavoriteConcurso,
  loadPublicNewsSources,
  loadAdminNewsSources,
  saveAdminNewsSource,
  deleteAdminNewsSource,
  loadQuestionComments,
  saveQuestionComment,
  moderateQuestionComment,
  deleteQuestionComment,
  submitQuestionErrorReport,
  loadMyQuestionErrorReports,
  loadAdminQuestionErrorReports,
  updateAdminQuestionErrorReport,
  deleteQuestionErrorReport,
  computeGabaritoCacheKey,
  getGabaritoGeminiCache,
  saveGabaritoGeminiCache,
};


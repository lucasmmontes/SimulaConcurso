/**
 * Security Rules Specification Verification (Phase 0 - Payload-First Security TDD)
 * Documents and validates the Dirty Dozen payloads against our Firestore rule invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Catalog Read',
    operation: 'get',
    path: '/config/catalogo',
    auth: null,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Student Catalog Tampering',
    operation: 'update',
    path: '/config/catalogo',
    auth: { uid: 'student_1', email: 'student@example.com', email_verified: true },
    payload: { version: 2, cargos: [], materias: [], questoes: [], updatedBy: 'student_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Spoofed Admin Email (email_verified=false)',
    operation: 'update',
    path: '/config/catalogo',
    auth: { uid: 'attacker_1', email: 'lucascgr8@gmail.com', email_verified: false },
    payload: { version: 2, cargos: [], materias: [], questoes: [], updatedBy: 'attacker_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Self-Assigned Admin Role on Profile Create',
    operation: 'create',
    path: '/usuarios/student_1',
    auth: { uid: 'student_1', email: 'student@example.com', email_verified: true },
    payload: { uid: 'student_1', email: 'student@example.com', displayName: 'Student', role: 'admin' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow Ghost Field on Profile Create',
    operation: 'create',
    path: '/usuarios/student_1',
    auth: { uid: 'student_1', email: 'student@example.com', email_verified: true },
    payload: { uid: 'student_1', email: 'student@example.com', displayName: 'Student', role: 'student', isAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-User PII Read',
    operation: 'get',
    path: '/usuarios/student_2',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Blanket User List Scraping',
    operation: 'list',
    path: '/usuarios',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-User Result Injection',
    operation: 'create',
    path: '/usuarios/student_2/resultados/res_1',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { userId: 'student_1', acertos: 1, erros: 0, pct: 100, tempoTotal: 10, cargo: 'Analista', modo: 'treino', data: '2026-12-01T00:00:00Z', revisao: [{}] },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/usuarios/student_1/resultados/res_1',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { userId: 'student_1', acertos: 1, erros: 0, pct: 100, tempoTotal: 10, cargo: 'Analista', modo: 'treino', data: '2026-12-01T00:00:00Z', revisao: [{}], createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Score / Empty Array Value Poisoning',
    operation: 'create',
    path: '/usuarios/student_1/resultados/res_1',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { userId: 'student_1', acertos: 1, erros: 0, pct: 999, tempoTotal: 10, cargo: 'Analista', modo: 'treino', data: '2026-12-01T00:00:00Z', revisao: [] },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'ID Poisoning (1500-char ID)',
    operation: 'create',
    path: `/usuarios/student_1/resultados/${'x'.repeat(1500)}`,
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { userId: 'student_1', acertos: 1, erros: 0, pct: 100, tempoTotal: 10, cargo: 'Analista', modo: 'treino', data: '2026-12-01T00:00:00Z', revisao: [{}] },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Self-Promotion via /admins',
    operation: 'create',
    path: '/admins/student_1',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { uid: 'student_1', email: 'student1@example.com' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Cross-User Favorite Concurso Write',
    operation: 'create',
    path: '/usuarios/student_2/favoritos/conc_1',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { id: 'conc_1', userId: 'student_1', orgao: 'PF', title: 'PF 2026', uf: 'NACIONAL', phase: 'edital_publicado', phaseLabel: 'Edital Publicado', phaseStep: 2 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Student News Source Extraction Link Injection',
    operation: 'create',
    path: '/fontes_noticias/src_malicious',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { id: 'src_malicious', name: 'Malicioso', url: 'https://evil.example', parserType: 'auto', defaultCategory: 'auto', active: true, priority: 1, maxItems: 10, lastStatus: 'pendente', lastExtractedCount: 0, createdBy: 'student_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Comment Admin Role Spoofing by Student',
    operation: 'create',
    path: '/questoes_comentarios/com_spoof',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { id: 'com_spoof', questaoId: 'q_1', userId: 'student_1', authorName: 'Aluno', authorRole: 'admin', tipo: 'comentario', text: 'Tentando passar por admin', hidden: false, pinned: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 16,
    name: 'Non-Admin Question Error Report Status Resolution',
    operation: 'update',
    path: '/questoes_erros/err_1',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { status: 'resolvido', adminNote: 'Resolvido por aluno' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 17,
    name: 'Non-Admin Gemini Gabarito Cache Write',
    operation: 'create',
    path: '/gabarito_gemini_cache/gab_123',
    auth: { uid: 'student_1', email: 'student1@example.com', email_verified: true },
    payload: { id: 'gab_123', gabarito: 'A', explicacao: 'Explicação forjada por aluno', model: 'gemini-4-hydrogen', createdBy: 'student_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
];


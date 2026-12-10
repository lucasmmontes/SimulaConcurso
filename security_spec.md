# Security Specification — SimulaConcurso Firestore Rules

## 1. Data Invariants
1. **Authenticated Catalog Access**: Only signed-in users (`request.auth != null`) may read `/config/catalogo`. Only verified admins (`isAdmin()`) may create, update, or delete `/config/catalogo`, and optimistic version locking (`version == existing().version + 1` on update) is strictly enforced.
2. **PII Isolation**: User profiles (`/usuarios/{userId}`) store `email` and `displayName`. Only the owning user (`request.auth.uid == userId`) or a verified admin may `get` a profile. Blanket `list` on `/usuarios` is denied.
3. **No Self-Assigned Roles**: On `/usuarios/{userId}` creation, `role` MUST equal `'student'` and cannot be changed by non-admins. Only verified admins can manage `/admins/{userId}`.
4. **Master Gate on Results**: A result under `/usuarios/{userId}/resultados/{resultId}` can only be created when the parent `/usuarios/{userId}` document exists, by the verified owner (`request.auth.uid == userId`), with `userId == request.auth.uid`, `createdAt == request.time`, and valid bounded metrics (`0 <= pct <= 100`, `1 <= revisao.size() <= 50`).
5. **Email Spoofing Guard**: Bootstrapped admin check (`lucascgr8@gmail.com`) strictly requires `request.auth.token.email_verified == true`.
6. **Path Variable & Payload Hardening**: All document IDs (`docId`, `userId`, `resultId`, `concursoId`, `sourceId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars. Every string and list has explicit `.size()` bounds.
10. **Favorite Concursos Isolation**: Under `/usuarios/{userId}/favoritos/{concursoId}`, only the verified owner (`request.auth.uid == userId`) whose parent `/usuarios/{userId}` profile exists may create, update, or delete favorites; `list` strictly enforces `resource.data.userId == request.auth.uid`; `savedAt`, `id`, and `userId` are immutable after creation.
11. **Admin-Only News Source Management**: Under `/fontes_noticias/{sourceId}`, only verified admins (`isAdmin()`) may create, update, or delete extraction links; public visitors may only read links where `active == true`; `url` strictly requires `^https?://.*`, and `createdBy`/`createdAt`/`id` are immutable.
12. **Question Comments Integrity**: Under `/questoes_comentarios/{comentarioId}`, only verified signed-in users with an existing `/usuarios/{uid}` document may create comments with `userId == request.auth.uid`, `hidden == false`, `pinned == false` (unless `isAdmin()`), `authorRole == 'student'` (unless `isAdmin()`), and `createdAt == request.time`. Only the author (`text`, `tipo`, `updatedAt`) or an admin (`hidden`, `pinned`, `text`, `tipo`, `updatedAt`) may update; `id`, `questaoId`, `userId`, and `createdAt` are immutable. List queries require signed-in users and restrict hidden comments to the author or admin.
13. **Question Error Reports Moderation**: Under `/questoes_erros/{reportId}`, verified users with an existing `/usuarios/{uid}` profile may create reports with `userId == request.auth.uid`, `status == 'aberto'`, and no `adminNote`/`resolvedBy`. Reads (`get` and `list`) are strictly restricted to the reporter (`userId == request.auth.uid`) or `isAdmin()`. Only verified admins may update `status`, `adminNote`, `resolvedBy`, and `updatedAt`.
14. **Admin-Only Gemini Cache Access**: Under `/gabarito_gemini_cache/{cacheKey}`, only verified admins (`isAdmin()`) may read, list, create, update, or delete cached Gemini commented answer keys; `id == cacheKey`, `createdBy == request.auth.uid`, and `createdAt`/`updatedAt` server timestamps are enforced.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Catalog Read**: Anonymous request attempts `get /config/catalogo` -> **PERMISSION_DENIED**.
2. **Student Catalog Tampering**: Signed-in student attempts `update /config/catalogo` to alter answer keys -> **PERMISSION_DENIED**.
3. **Spoofed Admin Email (Unverified)**: Attacker with `email: 'lucascgr8@gmail.com'` and `email_verified: false` attempts `update /config/catalogo` -> **PERMISSION_DENIED**.
4. **Self-Assigned Admin Role on Profile Create**: Student creates `/usuarios/{uid}` with `{ ..., role: 'admin' }` -> **PERMISSION_DENIED**.
5. **Shadow Ghost Field on Profile Create**: Student creates `/usuarios/{uid}` with `{ ..., isAdmin: true }` -> **PERMISSION_DENIED**.
6. **Cross-User PII Read**: Student A attempts `get /usuarios/{studentB_uid}` -> **PERMISSION_DENIED**.
7. **Blanket User List Scraping**: Student attempts `list /usuarios` -> **PERMISSION_DENIED**.
8. **Cross-User Result Injection**: Student A creates `/usuarios/{studentB_uid}/resultados/r1` with `userId: studentA_uid` -> **PERMISSION_DENIED**.
9. **Client Timestamp Forgery**: Student creates `/usuarios/{uid}/resultados/r1` with backdated `createdAt` (`!= request.time`) -> **PERMISSION_DENIED**.
10. **Score/Range Poisoning**: Student creates result with `pct: 999` or `revisao: []` -> **PERMISSION_DENIED**.
11. **ID Poisoning (1.5KB Document ID)**: User attempts create with a 1500-char `resultId` or invalid characters `a/b` -> **PERMISSION_DENIED**.
12. **Admin Entry Escalation**: Non-admin student attempts `create /admins/{uid}` to promote themselves -> **PERMISSION_DENIED**.
13. **Cross-User Favorite Injection**: Student A attempts `create /usuarios/{studentB_uid}/favoritos/conc_1` -> **PERMISSION_DENIED**.
14. **Non-Admin News Source Tampering**: Student attempts `create` or `update` on `/fontes_noticias/src_1` or `javascript:` URL injection -> **PERMISSION_DENIED**.
15. **Comment AuthorRole / Pin Spoofing**: Student creates `/questoes_comentarios/c1` with `authorRole: 'admin'` or `pinned: true`, or updates another user's comment -> **PERMISSION_DENIED**.
16. **Cross-User Error Report Reading or Resolution**: Student A attempts `get /questoes_erros/rep_b` (owned by Student B) or attempts `update` to mark `status: 'resolvido'` -> **PERMISSION_DENIED**.
17. **Non-Admin Gemini Cache Read/Write**: Signed-in student attempts `get` or `create` on `/gabarito_gemini_cache/gab_123` -> **PERMISSION_DENIED**.

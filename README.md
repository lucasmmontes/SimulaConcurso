# SimulaConcurso em JavaScript — Firebase + Vercel

Esta versão não usa Python. O site usa Node.js/Express, Firebase Authentication e Firestore. Cargos, matérias, questões, simulados e desempenho exigem uma conta autenticada; o catálogo e os resultados também exigem sessão na API. O painel administrativo exige a permissão de administrador. A integração está pronta para configuração, mas **não está conectada a um projeto Firebase nem foi publicada/testada na Vercel**. Sem criar o projeto e configurar credenciais, contas e histórico não são persistidos.

## Demonstração local temporária

Requisitos: Node.js 20 ou superior e npm.

```bash
npm install
DEMO_MODE=1 npm start
```

Abra http://localhost:3000. No PowerShell: `$env:DEMO_MODE='1'; npm start`. A demonstração usa memória: contas, alterações e resultados **desaparecem ao reiniciar**; não conecta ao Firebase e não disponibiliza administrador. O modo demo é bloqueado na Vercel. Não é para produção.

## 1. Configurar Firebase

1. No [console do Firebase](https://console.firebase.google.com/), crie um projeto. O plano Spark possui cotas gratuitas; confira as [condições e limites](https://firebase.google.com/pricing).
2. Crie um banco **Cloud Firestore padrão**, selecione a região e publique as regras contidas em `firestore.rules` na aba Regras. Elas bloqueiam o acesso direto pelo navegador. O servidor Admin SDK ignora essas regras, então seus próprios controles de acesso são essenciais.
3. Em Authentication → Sign-in method, habilite **E-mail/senha**.
4. Em Configurações do projeto → Geral, registre um app Web e anote o **ID do projeto** e a **API Key Web**. A chave web não é a chave privada. Para o login via servidor, a Identity Toolkit API deve estar disponível e a restrição da chave não pode impedir o uso pelo servidor.
5. Em Configurações do projeto → Contas de serviço, gere uma chave JSON para uso local se não tiver uma identidade de serviço segura já configurada. **É uma credencial privilegiada: não envie a ninguém, não compartilhe no chat e jamais faça upload para o GitHub.** Guarde o arquivo fora da pasta do projeto.

## 2. Preparar o catálogo e rodar localmente

No terminal, configure as variáveis em cada sessão (substitua pelos seus valores):

```bash
export FIREBASE_PROJECT_ID='id-do-projeto'
export FIREBASE_WEB_API_KEY='chave-web'
export GOOGLE_APPLICATION_CREDENTIALS='/caminho/privado/conta-servico.json'
export COOKIE_SECURE=0
npm install
npm run preparar
npm start
```

Em PowerShell, use `$env:FIREBASE_PROJECT_ID='...'` e assim por diante. O arquivo `.env.example` é apenas uma referência; o projeto **não carrega `.env` automaticamente**. `preparar` cria o catálogo inicial apenas se não existir e nunca substitui um catálogo existente. Para migrar o SQLite anterior, leia primeiro a seção de migração e use o migrador antes de `preparar`.

## 3. Criar um administrador

Com o Firebase configurado e o site iniciado, crie uma conta pelo próprio site. No terminal com as variáveis acima:

```bash
npm run admin
```

Digite o e-mail da conta. O comando configura a permissão administrativa e revoga sessões existentes; saia e entre novamente. Apenas uma pessoa com acesso administrativo ao Firebase deve executar esse comando. Não existe senha padrão. Não crie um endpoint público de promoção.

## 4. Conectar ao GitHub e Publicar na Vercel (`*.vercel.app`)

O projeto já está configurado com `vercel.json` (build automático via `npm run vercel-build`, inclusão dos arquivos estáticos e do Coletor de Bancas na função serverless) e `.gitignore` para proteger segredos.

1. **Envie o projeto para o GitHub**: faça commit e `git push` para o seu repositório GitHub. Nunca envie arquivos `.env`, `node_modules` ou JSONs de conta de serviço.
2. **Conecte o repositório na Vercel**:
   - No painel da [Vercel](https://vercel.com/new), clique em **Add New… → Project** e importe o repositório do GitHub.
   - O `vercel.json` já define automaticamente o comando de build (`npm run vercel-build`) e o roteamento para `app.js` com suporte aos ativos em `public/`.
3. **Configure as Variáveis de Ambiente na Vercel** (*Project Settings → Environment Variables*):
   - `GEMINI_API_KEY`: **obrigatória** para o **Coletor de Bancas com IA** funcionar em produção.
   - `ADMIN_EMAILS`: *(opcional)* lista de e-mails de administradores separados por vírgula autorizados a usar o Coletor (padrão: `lucascgr8@gmail.com`).
   - *Nota*: não é necessário configurar `FIREBASE_SERVICE_ACCOUNT_JSON` na Vercel, pois o front-end já se conecta diretamente ao Firebase (`firebase-applet-config.json`) e o servidor valida os tokens de administrador sem precisar de chave privada de serviço.
4. **Autorize o domínio `.vercel.app` no Firebase Authentication**:
   - Após o primeiro deploy, copie o domínio gerado pela Vercel (ex.: `simulaconcurso.vercel.app`).
   - Acesse o **Firebase Console** → projeto `simulaconcurso-ddd4d` → **Authentication → Settings → Authorized domains** → **Add domain** e adicione o seu subdomínio `.vercel.app`.
   - Esse passo é obrigatório para que **Login com Google**, **confirmação de e-mail** e **recuperação de senha** funcionem no endereço publicado.
5. **Verifique o deploy**:
   - Acesse `https://seu-projeto.vercel.app/api/health` e confirme `"ok": true`, `"firebaseConfigured": true` e `"collectorConfigured": true`.
   - Teste o cadastro/login, simulados, histórico no Firestore e o Coletor de Bancas no painel administrativo.

Atenção: consulte os [termos do plano Hobby da Vercel](https://vercel.com/legal/terms) caso pretenda monetizar o site com anúncios.


## Migração do SQLite anterior (opcional)

O arquivo antigo fica fora desta pasta JavaScript. Pare o servidor antigo e faça backup do banco antes de migrar. Use sempre a **mesma cópia do arquivo** em todas as execuções da migração; o mapeamento é ligado ao conteúdo da cópia.

```bash
node scripts/migrar.js --sqlite /caminho/privado/simulaconcurso.sqlite3
node scripts/migrar.js --sqlite /caminho/privado/simulaconcurso.sqlite3 --executar
```

A primeira linha apenas mostra quantidades. A segunda copia o catálogo se o Firestore estiver vazio; não sobrescreve um catálogo diferente. Não executa `preparar` antes de migrar, ou o catálogo de exemplo poderá bloquear a cópia.

Para migrar contas e resultados, confira e confirme cada endereço individualmente:

```bash
node scripts/migrar.js --sqlite /caminho/privado/simulaconcurso.sqlite3 --executar --usuarios
```

A versão antiga não verificava os e-mails: **verifique a propriedade de cada endereço por outro meio** antes de migrar dados pessoais. Uma conta já existente no Firebase sem mapeamento de migração é ignorada para evitar mistura indevida de históricos. As senhas anteriores não são copiadas: gere e entregue links de redefinição aos usuários por um canal seguro (a interface ainda não oferece recuperação). Permissões de admin não são migradas; configure-as separadamente. Em caso de interrupção após criar uma conta e antes de registrar o mapeamento, revise manualmente. Não apague o SQLite até verificar tudo. O histórico muito antigo guardado apenas no navegador não é importado.

## Segurança e limites

- Configuração e testes do Firebase real, HTTPS, LGPD, verificação e recuperação de e-mail, proteção de abuso/rate limiting, auditoria e backups ainda precisam de atenção antes de abrir ao público. Os resultados são para acompanhamento de estudos e não são antifraude.
- O catálogo inteiro está em um documento Firestore e esta versão limita-o a 750 KB; para crescer é preciso estruturar em documentos separados. A tela busca até 500 resultados por conta; consumo de leituras e limite de resposta da Vercel podem exigir paginação antes disso.
- Firebase, Vercel e integrações possuem cotas e termos que podem mudar. Projetos pausados, mudanças de política, expiração de contas e incidentes são possíveis mesmo sem perda dos dados; mantenha cópias de segurança.
- A saída normal apaga o cookie local, mas não revoga uma cópia roubada da sessão. Uma ação administrativa revoga sessões ao conceder acesso; para incidentes, revogue tokens pelo Firebase.
- A instalação atual reporta avisos de dependências transitivas de severidade moderada (`npm audit`); revise e atualize dependências antes da publicação.

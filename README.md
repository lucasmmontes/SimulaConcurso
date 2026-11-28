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

## 4. Publicar na Vercel

Atenção: o [plano Hobby da Vercel é para uso pessoal/não comercial](https://vercel.com/legal/terms). Se pretende obter receita com anúncios, consulte a Vercel sobre a adequação do plano antes de publicar. Também não há garantia de que serviços gratuitos ficarão disponíveis para sempre; mantenha backups.

1. Coloque **esta pasta JavaScript** num repositório GitHub. Não inclua o arquivo JSON da conta de serviço, o banco SQLite, senhas nem arquivos `.env` reais. Antes do upload, revise o conteúdo: `.gitignore` ajuda, mas não protege segredos com outros nomes nem remove segredos já enviados.
2. Na Vercel, crie um projeto a partir do repositório. O ponto de entrada é `app.js`; a Vercel detecta Express e executa como Function. Consulte [Express na Vercel](https://vercel.com/docs/frameworks/backend/express).
3. Configure as variáveis no painel da Vercel para produção: `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `COOKIE_SECURE=1` e `FIREBASE_SERVICE_ACCOUNT_JSON`. Nesta última, insira **o JSON completo da conta de serviço em uma variável sensível**, diretamente no painel privado, nunca no código nem no chat. Restrinja o acesso dos membros da equipe e as permissões IAM. Uma identidade federada sem chave é preferível quando disponível, mas não está configurada neste projeto.
4. Faça o deploy. O catálogo precisa já ter sido preparado pelo comando local. Acesse a URL da Vercel e teste cadastro, simulado, desempenho, logout e admin.
5. Se houver falha, verifique logs e variáveis sem expor credenciais. Este código ainda não foi testado numa implantação real; podem ser necessários ajustes de empacotamento ou compatibilidade de dependências.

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

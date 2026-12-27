# GM Liber Gestão

Painel privado para tarefas, agenda, imóveis, aluguéis, IPTU, energia solar e veículos. Os lembretes de aluguel abrem o WhatsApp da empresa com uma mensagem preenchida. O operador revisa, envia e registra o envio no painel.

## Configurar o Supabase

1. Crie um projeto no Supabase. No SQL Editor, execute o arquivo [de migração](supabase/migrations/202612260001_painel.sql) uma vez.
2. Em **Authentication → Users**, crie o usuário administrador com e-mail confirmado. Desative a inscrição pública nas configurações de Auth.
3. Habilite o painel para esse usuário no SQL Editor. Substitua o e-mail pelo mesmo usado em Authentication.

~~~sql
insert into public.painel (owner_id)
select id from auth.users where email = 'seu-email@exemplo.com'
on conflict (owner_id) do nothing;
~~~

4. Copie a **Project URL** e a chave **Publishable** (começa com sb_publishable_). A aplicação usa somente essas duas informações. A senha do administrador é digitada na tela de login. Chaves secretas ou service_role não são necessárias.

Cada usuário habilitado possui seu próprio painel. Esta versão foi preparada para uma conta operadora.

## Rodar localmente no Windows

### Pré-requisitos

- [Node.js 24 LTS](https://nodejs.org/en/download), com npm incluído. A versão mínima no Node.js 22 é a 22.9.
- [Git](https://git-scm.com/download/win) para clonar pelo terminal. Se você já tem a pasta do projeto, pode pular a instalação do Git.
- Um navegador e um projeto Supabase preparado conforme a seção acima. O servidor local usa o Supabase na nuvem.

### Abrir o projeto no PowerShell

Confira as versões após instalar o Node.js.

```powershell
node --version
npm.cmd --version
```

Para abrir a cópia na pasta Documentos:

```powershell
Set-Location (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'projeto\gm-liber-gestao')
```

Para baixar pelo GitHub depois de publicar, substitua `SEU-USUARIO` pelo usuário ou organização do repositório:

```powershell
git --version
git clone https://github.com/SEU-USUARIO/gm-liber-gestao.git
Set-Location .\gm-liber-gestao
```

O painel usa módulos incluídos no Node.js e o JavaScript do navegador. Pode pular `npm install`.

### Configurar e iniciar

Na pasta do projeto, crie o `.env` na primeira configuração e abra o arquivo para edição:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Preencha `SUPABASE_URL` com a Project URL e `SUPABASE_PUBLISHABLE_KEY` com a chave pública que começa com `sb_publishable_`. Salve e execute:

```powershell
npm.cmd run check
npm.cmd start
```

`npm.cmd run check` verifica a sintaxe dos scripts. Com o servidor iniciado, abra [http://127.0.0.1:3000](http://127.0.0.1:3000) e entre com o usuário criado no Supabase. Para parar o servidor, pressione `Ctrl+C` no PowerShell.

Se a porta 3000 estiver ocupada, rode os comandos abaixo e abra [http://127.0.0.1:3001](http://127.0.0.1:3001).

```powershell
$env:PORT = '3001'
npm.cmd start
```


## Publicar na Vercel

1. Envie estes arquivos a um repositório no GitHub. O HTML legado e os backups devem ficar fora do repositório.
2. Importe o repositório na Vercel. Deixe o preset **Other** e o diretório de saída **public**. As configurações padrão estão em vercel.json.
3. Adicione SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY às variáveis de ambiente da Vercel e faça o deploy. Se alterar as variáveis depois, faça um novo deploy.
4. Entre com o usuário criado no Supabase. Valide a gravação e o acesso a um documento em duas sessões separadas.


### Rotina diária de lembretes na Vercel

O `vercel.json` registra `/api/rotina-lembretes` diariamente às 11h UTC, 8h em Redenção (PA). A rotina verifica quem tem aviso previsto no dia ou três dias antes do vencimento. O resumo fica no Supabase e aparece em **Lembretes**. O painel confere os dados atuais antes de abrir a conversa no WhatsApp, onde o operador confirma o envio.

1. Execute no SQL Editor do Supabase a migração [da rotina](supabase/migrations/202612260002_rotina_lembretes.sql) uma vez.
2. Nas variáveis do ambiente **Production** da Vercel, adicione `SUPABASE_SECRET_KEY` com uma chave secreta do Supabase iniciada por `sb_secret_`, e `CRON_SECRET` com um valor aleatório de 32 bytes ou mais. Marque as duas como segredo. O navegador continua usando apenas `SUPABASE_PUBLISHABLE_KEY`.
3. Reimplante a produção. Abra a área de cron do projeto na Vercel para conferir o agendamento e executar a primeira verificação.
4. Abra **Lembretes** no painel. O resumo mostra os totais da última execução do dia, enquanto a lista abaixo usa os dados atuais.

Para gerar o segredo em um terminal local, use `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` e copie o resultado diretamente para `CRON_SECRET` na Vercel. Mantenha os segredos fora do GitHub.


## Equipe, recuperação de senha e armazenamento

A migração [da rotina](supabase/migrations/202612260002_rotina_lembretes.sql) deve ser executada antes da migração [de equipe](supabase/migrations/202612260003_equipe.sql). O titular do painel existente vira administrador automaticamente. Cadastros, documentos e lançamentos continuam no painel do titular, com o acesso dos demais usuários controlado no banco.

- **Administrador** gerencia usuários, acessos, backups, a importação inicial e os indicadores do serviço.
- **Operador** atualiza os dados operacionais, anexa arquivos aos imóveis e registra envios de lembrete.
- **Consulta** visualiza cadastros, documentos e relatórios.

Para convidar alguém, vá em **Administração → Cadastrar usuário** e escolha o perfil. Contas novas recebem um convite por e-mail. Em **Equipe**, o administrador pode ajustar o perfil e suspender o acesso ao painel. Administradores podem promover ou rebaixar outras contas, bloquear o acesso e enviar links de redefinição de senha. Cada administrador gerencia as outras contas. O painel exige ao menos um administrador ativo. O controle de armazenamento calcula o uso dos arquivos do painel. Informe a cota do seu plano em **Limite acompanhado** para receber avisos a partir de 80%. Esse limite é usado para acompanhamento. Os limites de upload e de plano são aplicados pelo Supabase.

Para habilitar convites e recuperação de senha em produção:

1. No Supabase, configure **Authentication → URL Configuration** com o domínio definitivo do painel em **Site URL**. Inclua as URLs permitidas de produção e da cópia local, se for usá-la. Para este projeto, use `https://gm-liber-gestao.vercel.app/` e `http://127.0.0.1:3000/`.
2. Em **Authentication**, configure um servidor SMTP para entrega aos endereços da equipe. O mecanismo de e-mail padrão do Supabase é limitado e pode atender somente membros autorizados do projeto.
3. Na Vercel, defina `APP_ORIGIN=https://gm-liber-gestao.vercel.app` e configure `SUPABASE_SECRET_KEY` como segredo do ambiente de Produção. Em desenvolvimento, o servidor local usa automaticamente o endereço local como `APP_ORIGIN`.

O link de convite e a opção **Esqueci minha senha** abrem a tela para definir uma nova senha. Backups e recuperação de histórico ficam na área administrativa.

## Trazer os dados atuais

1. No navegador em que o painel antigo é utilizado, clique em **Baixar backup**. Guarde o arquivo JSON em local privado. Ele contém os cadastros e os anexos dos imóveis.
2. Aplique a migração [de tarefas e recuperação](supabase/migrations/20261227201039_tarefas_e_recuperacao.sql) depois das migrações anteriores, antes de publicar a interface. A migração leva as tarefas que já estavam no banco à tabela nova.
3. Em **Administração**, use **Conferir backup JSON** para recuperar o estado salvo no navegador. **Conferir HTML original** também inclui os PDFs de IPTU embutidos. Revise as contagens antes de aplicar. Registros novos são acrescentados e os valores da nuvem têm prioridade em campos preenchidos. A recuperação também incorpora baixas históricas a lançamentos compatíveis ainda sem dados de pagamento.
4. Confira os imóveis e as baixas recentes, abra um contrato e baixe um PDF de cada seção de IPTU. O backup novo inclui o catálogo e os PDFs.

A recuperação lê o arquivo no navegador e envia os documentos ao bucket privado. O banco registra o lote e grava os dados recuperados na mesma transação. Reexecutar o lote preserva os IDs existentes e reutiliza arquivos já enviados. Se a transferência parar antes da gravação, as referências anteriores continuam válidas.

Em **IPTU Guilherme** e **IPTU GM LIBER**, o administrador pode cadastrar um registro fiscal com PDF e editar os dados ou substituir o documento de um cadastro existente.

## Lembretes

Na edição do imóvel, informe o telefone com código do país e confirme a autorização do cliente. A tela **Lembretes** considera o dia do vencimento e três dias antes, pelo horário do Pará. Para cada aviso, use **Abrir no WhatsApp** e marque como enviado após concluir. A baixa integral interrompe o aviso dessa cobrança. Dados incompletos pedem revisão. O painel guarda o registro manual do envio, sem confirmação de entrega do WhatsApp.

## Estrutura

- public/ contém a interface e a integração com Supabase Auth, PostgREST e Storage.
- api/config.js publica exclusivamente a URL e a chave pública de conexão.
- supabase/migrations/ cria o estado do painel no PostgreSQL e as regras de acesso ao banco e ao bucket.

Tarefas e Agenda usam a tabela PostgreSQL `tarefas`, com revisão por tarefa. A migração [de cadastros por módulo](supabase/migrations/20261227204439_cadastros_por_modulo.sql) organiza imóveis, financeiro, IPTU, anexos, energia solar, veículos e lembretes no esquema privado `equipe`. A interface monta a leitura a partir dessas tabelas. As gravações dos módulos compartilham uma transação com a revisão geral do painel. As baixas ficam vinculadas ao mês de referência.


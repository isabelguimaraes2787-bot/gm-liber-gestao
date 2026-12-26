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

## Trazer os dados atuais

1. No navegador em que o painel antigo é utilizado, clique em **Baixar backup**. Guarde o arquivo JSON em local privado. Ele contém os cadastros e os anexos dos imóveis.
2. No painel novo, clique em **Restaurar backup** para importar o JSON. Para uma primeira migração segura, faça isso com a conta ainda vazia. Restaurar um backup substitui cadastros e anexos atuais após confirmação.
3. Clique em **Importar HTML original** e selecione o arquivo antigo. Se já houver cadastros no painel, essa etapa adiciona ou substitui o catálogo de IPTU. Sem cadastros, também usa os registros iniciais do HTML.
4. Confira os imóveis e as baixas recentes, abra um contrato e baixe um PDF de cada seção de IPTU. O backup novo inclui o catálogo e os PDFs.

A importação lê o arquivo no navegador e envia os documentos individualmente ao bucket privado. Se uma importação parar durante a transferência, o estado anterior continua referenciado. Arquivos enviados durante tentativas interrompidas podem continuar no bucket até uma limpeza administrativa.

## Lembretes

Na edição do imóvel, informe o telefone com código do país e confirme a autorização do cliente. A tela **Lembretes** considera o dia do vencimento e três dias antes, pelo horário do Pará. Para cada aviso, use **Abrir no WhatsApp** e marque como enviado após concluir. A baixa integral interrompe o aviso dessa cobrança. Dados incompletos pedem revisão. O painel guarda o registro manual do envio, sem confirmação de entrega do WhatsApp.

## Estrutura

- public/ contém a interface e a integração com Supabase Auth, PostgREST e Storage.
- api/config.js publica exclusivamente a URL e a chave pública de conexão.
- supabase/migrations/ cria o estado do painel no PostgreSQL e as regras de acesso ao banco e ao bucket.

A versão inicial mantém o formato dos cadastros legados em um registro PostgreSQL por usuário, com controle de revisão para detectar alterações concorrentes. As baixas ficam vinculadas ao mês de referência. O painel cria registros do mês corrente conforme ele é usado. Meses ausentes do backup não são preenchidos retroativamente.


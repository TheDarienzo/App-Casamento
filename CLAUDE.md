# Nosso Casamento — regras do projeto

PWA de planejamento de casamento (Rayane & Lucas). HTML/CSS/JS puro, sem
framework e sem build. Tudo no **Railway**, projeto `casamento`:

- `app` — serviço Website (site estático na CDN): os arquivos da raiz.
- `api` — serviço Node (`api/`), só o módulo `http` e o driver `pg`:
  `POST /api` com as operações, `GET /api/eventos` (tempo real por SSE),
  `POST /admin/importar` (carga única).
- `Postgres` — banco do projeto, alcançado só pela `api` pela rede privada.

O Supabase (projeto `rgxkmntpdbvvqcwksrwl`) foi a hospedagem anterior do
banco e da API; os dados foram trazidos em 22/12/2026 e o projeto foi
**pausado** no mesmo dia (não apagado: dá para religar pelo painel do
Supabase, como cópia de segurança daquela data).

## Banco de dados — regra principal

**Todo dado do aplicativo mora em tabela, com coluna própria para cada
campo. Nunca guardar cadastro dentro de um documento JSON.**

- Tela nova → **tabela nova**.
- Campo novo numa tela que já existe → **coluna nova** na tabela dela.
- Não usar `jsonb` como depósito de registros. A coluna `casamentos.estado`
  existe só como cópia de segurança do formato antigo; nada novo entra nela.

Isso não é preferência de estilo: enquanto tudo ficava num JSON só, cada
salvamento reescrevia o conjunto inteiro, e um aparelho apagou o cadastro
do outro. Convidados e anotações foram perdidos de verdade, sem backup
(plano gratuito não tem restauração).

### Formato de cada tabela

Toda tabela de cadastro segue o mesmo desenho:

```sql
id            text primary key          -- o mesmo id que o app gera
casal_id      uuid not null references casamentos(id) on delete cascade
…                                        -- as colunas da tela
criado_em     timestamptz not null default now()
atualizado_em timestamptz not null default now()   -- trigger marcar_atualizacao
apagado_em    timestamptz                          -- soft delete
```

- Só a `api` alcança o banco (rede privada do Railway); não há papéis
  públicos nem RLS.
- **Exclusão é sempre soft delete** (`apagado_em`), nunca `delete`: o
  registro some da tela mas continua recuperável, e a exclusão se propaga
  entre os aparelhos.
- Índices: `(casal_id) where apagado_em is null` e `(casal_id, atualizado_em)`.

### Ao adicionar tabela ou coluna, atualizar junto

1. Arquivo novo em `api/sql/` (`NNN_nome.sql`, ordem alfabética). A `api`
   aplica os arquivos que faltam ao subir, um por transação, e anota em
   `migracoes`. Nunca editar um arquivo já aplicado: faça outro.
2. `ler_estado(uuid)` — monta o JSON que o app espera, lendo das tabelas.
3. `salvar_estado(uuid, jsonb)` — grava cada cadastro na sua linha.
4. `js/app.js` — o formato do estado e as telas.
5. Rodar `node scripts/subir-versao.mjs` antes de publicar.

`supabase/migrations/` é o histórico da época do Supabase; `api/sql/001_esquema.sql`
é o esquema inteiro consolidado, de onde se parte agora.

### Regras das funções de gravação

- `salvar_estado` **nunca apaga o que não veio no envio**. Só sai da tela o
  que está na lista `apagados`. Foi a falta dessa regra que causou a perda.
- Gravação é `insert … on conflict (id) do update … where tabela.casal_id =
  excluded.casal_id` — assim um casal não consegue escrever na linha de outro.
- Valor vindo do aparelho passa por `para_inteiro` / `para_booleano` /
  `para_data` / `para_tempo`: dado inválido vira padrão em vez de derrubar
  o salvamento.
- Toda função nova: `set search_path = public` (ou `public, extensions`
  quando usa o pgcrypto, que mora no schema `extensions`).
- Os ids dos cadastros são únicos no banco inteiro (chave primária), não
  por casal — o app gera ids aleatórios, e a cláusula `where casal_id`
  impede um casal de escrever na linha de outro.

## Sincronização entre celulares — regras que não podem quebrar

Cada aparelho guarda, além do estado, a **base**: a última resposta do
servidor (`nosso-casamento-base`). O envio é sempre a **diferença** entre o
estado e a base — só os cadastros que este aparelho mudou.

- **Nunca mandar o estado inteiro.** Sem base, busca primeiro
  (`sincronizarAoAbrir`) e põe por cima só o que mudou aqui. Foi um envio
  "de tudo" ao abrir o app que apagou alterações da Rayane: o servidor grava
  linha por linha e a cópia velha de um celular passou por cima.
- **Base e tela andam juntas.** Só `adotarNuvem()` atualiza a base, e ela
  troca o estado no mesmo ato. Se a base avançar e a tela não, o envio
  seguinte leva como "alteração daqui" tudo o que o outro celular mudou.
- Toda chamada leva `versao`. O servidor recusa gravação (426) de versão
  abaixo de `configuracao.versao_minima_gravacao`; leitura continua. Ao
  mudar o formato do envio, subir esse mínimo junto com a versão.
- Tempo real: depois de cada gravação (e de cada confirmação de convidado)
  a `api` faz `pg_notify('mudou', …)` e entrega por Server-Sent Events em
  `GET /api/eventos`. O app pede um bilhete curto (`op: bilhete_eventos`,
  2 min) para abrir o EventSource — o bilhete de sessão nunca vai na URL.
  O ciclo de 7 s continua como rede de segurança. Em `localhost`, o app
  aceita outro endereço de API em `localStorage["nosso-casamento-api"]`.
- Testes de referência em `testes/`: `teste-abertura.mjs` (cópia velha ao
  abrir, resposta durante edição, edição sem conexão),
  `teste-todas-as-telas.mjs` (uma alteração em cada lista, config e convite,
  nos dois sentidos) e `teste-tempo-real.mjs` (app + API local de verdade).
  `teste-login.mjs` (criar conta com e-mail, sair, esqueci minha senha,
  link de recuperação, senha nova — contra a API local com `MAIL_DEBUG=1`)
  e `teste-convite.mjs` (página pública do convite: capa, busca, resposta,
  link pessoal de quem já respondeu — cria os dados no banco local e desvia
  a chamada da API de produção para a local) e `teste-recarga-convite.mjs`
  (a aba do convite recarrega sozinha quando volta e há versão nova, e não
  recarrega no meio da resposta).
  Todos têm de passar antes de publicar. Para a API local: Postgres em
  `127.0.0.1:5499` (initdb como usuário não-root) e
  `DATABASE_URL=postgresql://postgres@127.0.0.1:5499/casamento PORT=8125 MAIL_DEBUG=1 node api/servidor.js`;
  no banco local, `configuracao.origens_permitidas` precisa conter
  `http://localhost:8123` (senão o navegador do teste recebe erro de CORS).

## Aplicativo

- Português do Brasil em tudo: interface, nomes de variáveis e comentários.
- Valores em centavos (`bigint`), exibidos com `brl()`.
- Sem dependências novas e sem etapa de build.
- Desempenho: nada de filtro SVG, `backdrop-filter` ou
  `background-attachment: fixed` em tempo de execução. Animação só com
  `transform` e `opacity`. Já custou lentidão uma vez: o navegador
  recalculava os filtros a cada redesenho.
- Troca de tela e foto do casal usam a View Transitions API nativa
  (`comTransicao` em `js/app.js`, CSS em "Transições de tela"): aba para
  aba só esmaece (lateral); engrenagem e atalhos do início deslizam
  (avança/volta). A tela nova começa a entrar antes de a antiga sumir —
  nunca um instante em branco — e só a tela ativa anima; cabeçalho e barra
  ficam parados. Sem a API, a troca é seca. `testes/teste-transicoes.mjs`
  fotografa o meio da animação.
- Visual: marfim, verde-oliva, dourado e rosa-chá, cantos arredondados e
  sombras suaves — Fraunces nos títulos e números, Karla no texto. Nada de
  textura de aquarela nem fonte manuscrita (testado e rejeitado).

## Login, Turnstile e recuperação de senha

- Tela de entrada em `index.html` (`#login-screen`), com quatro painéis:
  `entrar`, `criar`, `recuperar` (esqueci minha senha) e `redefinir`
  (senha nova). Troca de painel e entrar/sair usam `comTransicao`
  (`painel` e `login`, CSS em "Transições de tela").
- **Turnstile (Cloudflare)** nas quatro operações sem sessão (`login`,
  `criar_conta`, `pedir_recuperacao`, `redefinir_senha`): o app manda o
  token em `turnstile`; a `api` confere em `siteverify` quando a variável
  `TURNSTILE_SECRET_KEY` existe (sem ela, não confere — é o caso dos
  testes). A chave pública (`TURNSTILE_SITEKEY` em `js/app.js`) vale para
  `casamento.rayanestore.com.br` e `app-production-….up.railway.app`; o
  script só é carregado quando a tela de entrada aparece, nunca em
  `localhost`. A CSP do `_headers` libera `challenges.cloudflare.com` em
  `script-src` e `frame-src`.
- **E-mail de recuperação**: coluna `usuarios.email` (única), pedida ao
  criar a conta e editável em Configurações › Conta (`minha_conta` /
  `definir_email`). `pedir_recuperacao` responde `{ok:true}` sempre (não
  revela se a conta existe), grava só o hash do código em
  `recuperacoes_senha` (1 h, uso único, limites por conta e por origem) e
  manda o link `APP_URL/#recuperar=<código>` pelo **Brevo** (API
  transacional, chave própria deste projeto — nunca a de outro sistema).
  `redefinir_senha` troca a senha e derruba todas as sessões.
- **Par sem e-mail** (`api/sql/006`): quem está logado pode cadastrar o
  e-mail de recuperação de outro membro do mesmo casamento **só enquanto a
  conta dele(a) estiver sem e-mail** (`definir_email_do_par`; a API manda
  `semEmail` junto com `membros`, e Configurações › Conta mostra o campo).
  Trocar um e-mail que já existe é só pela própria conta. Foi assim que a
  conta da Rayane ganhou e-mail em 27/12/2026, sem o endereço passar pelo
  chat nem pelo repositório.
- Variáveis do serviço `api` no Railway: `DATABASE_URL`, `PORT`,
  `ADMIN_TOKEN`, `TURNSTILE_SECRET_KEY`, `BREVO_API_KEY`, `MAIL_FROM`
  (remetente validado no Brevo), `MAIL_FROM_NAME`, `APP_URL`. Sem
  `BREVO_API_KEY`/`MAIL_FROM`, o "esqueci minha senha" responde 503 com
  aviso na tela; o resto do app não depende delas. Segredos nunca entram
  no repositório nem no chat: vão direto nas variáveis do Railway.
  O valor da chave do Brevo foi digitado no serviço `app` (22/12/2026) e a
  `api` o lê por referência (`${{app.BREVO_API_KEY}}`); para trocar a
  chave, troque no `app`. `GET /` da API diz, sem valores, se Turnstile
  e e-mail estão configurados (`turnstile`, `email`).

## Página do convite (`convite/`)

Página pública que os convidados abrem. Fica no mesmo endereço, em
`/convite/`, e é a **única parte do sistema que responde sem sessão**.

- Só as operações `convite_*` da API são públicas, com limite de acessos
  por origem. Nenhuma delas devolve telefone, lista inteira ou o código do
  casal — a página é identificada por um apelido público (`convite.slug`).
- Cada família tem um `convidados.codigo` curto: o link pessoal
  (`/convite/#codigo`) abre a página já com o nome dela. Quem receber o
  link encaminhado acha o próprio nome pela busca.
- O convite só aparece com `convite.publicado = true`.
- O service worker do app não intercepta `/convite`. Contra versão velha
  no celular: `/convite/*` sai com `Cache-Control: no-store` (navegador de
  aplicativo nem sempre revalida), o `index.html` pede `convite.css?v=N` e
  `convite.js?v=N` (carimbo que `subir-versao.mjs` sobe junto com a versão)
  e, ao voltar para a aba depois de 1 min, a página busca o próprio HTML
  e recarrega se a versão mudou (menos no meio da resposta).
- Visual de papelaria fina (`convite.css`): marfim, foto em largura total
  dissolvendo no papel, **Playfair Display** nos títulos e **Great Vibes**
  (caligráfica, escolhida pelo casal em 23/12/2026) só nos nomes, no "&",
  no monograma do lacre e na assinatura do rodapé — só nesta página; o
  app segue com Fraunces e sem fonte manuscrita —, cantos
  quase retos, sem linhas de divisão, ramos de oliveira em SVG (as cores
  vão como atributos no `<symbol>`, porque CSS não alcança o que está
  dentro do `<use>`). Sem emoji. O convite chega **fechado**: um cartão
  de papel verde-oliva com a dobra marcada por sombra, folhagem no canto,
  nomes e data, e um lacre de cera dourado no vinco; o toque no lacre abre
  as duas folhas para os lados sobre o convite (só transform e opacity).
  O lacre é calculado no navegador (`desenharLacre` em `convite.js`):
  mapa de altura da cera iluminado ponto a ponto num canvas, uma vez, com
  o monograma do casal em relevo — não há imagem fixa.
  `sessionStorage["convite-aberto"]` evita repetir na mesma aba.
- A chave Pix é mostrada formatada conforme o tipo (CPF com pontos e
  traço, CNPJ, celular com DDD; e-mail e chave aleatória como estão) e é
  copiada do jeito que aparece. A contagem regressiva anda a cada segundo.
- Quem já respondeu e abre o link de novo vê a resposta gravada, com data
  (`respondidoEm`, `api/sql/004`) e recado.
- **Foto em alta**: `convite.foto` (`api/sql/005`) guarda uma versão
  grande da foto do casal (até 1600 px, ~1,2 MB), enviada uma vez pela
  operação `foto_convite` (com sessão) quando o casal escolhe a foto em
  Configurações; ela **não** entra no estado sincronizado, que continua
  com a versão pequena (`casamentos.foto`). `convite_info` usa a grande e
  cai na pequena se não houver. O corpo do `POST /api` aceita até
  `CORPO_MAX_BYTES` (1,3 MB) por causa dela.

## Publicação

Tudo é publicado pelo **Railway a cada push** na branch
`claude/wedding-planning-pwa-enalk1`: o serviço `app` (Website) sobe os
arquivos da raiz e o serviço `api` reconstrói a partir de `api/`. Por isso
só entra na branch trabalho terminado, com `node scripts/subir-versao.mjs`
rodado e os testes de `testes/` passando. O `_headers` da raiz vale no
Website. **Nenhum arquivo de 0 bytes no repositório**: um arquivo vazio
deixa o envio do release do Website num laço infinito, sem mensagem de
erro (aconteceu com `test-criar3.mjs`). O endereço antigo no Cloudflare
(`casamento.darienzoxd.workers.dev`) foi desativado em 22/12/2026 e saiu
do CORS da API. Detalhes em `PUBLICAR.md`.

Endereços: app `https://app-production-ee3008d8.up.railway.app` (e
`casamento.rayanestore.com.br`), API
`https://api-production-43ecdcb3.up.railway.app`. O endereço da API está
fixo em `js/app.js` (`API_BASE`), em `convite/convite.js` e na CSP do
`_headers` (`connect-src`).

A API só responde aos endereços listados em
`configuracao.origens_permitidas`. **Endereço novo do app (domínio
próprio, teste, o que for) entra nessa lista antes de publicar** — senão
a página abre e nada salva. Passo a passo do domínio em `DOMINIO.md`.

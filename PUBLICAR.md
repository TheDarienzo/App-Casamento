# 🚀 Como publicar o app

## Railway (o jeito atual): publica sozinho a cada `git push`

O app está no Railway, projeto **casamento**, serviço **app**, ligado ao
repositório `TheDarienzo/App-Casamento` (branch
`claude/wedding-planning-pwa-enalk1`). **Todo push nessa branch publica
uma versão nova** — não há mais zip para subir.

Endereço: `https://app-production-ee3008d8.up.railway.app`
(e o domínio próprio quando o CNAME estiver criado — ver `DOMINIO.md`).

Para publicar uma atualização:

1. `node scripts/subir-versao.mjs` (sobe o número da versão em `sw.js` e
   `js/app.js` — é o que faz os celulares perceberem a novidade — e carimba
   a mesma versão em `convite.css?v=` e `convite.js?v=` no
   `convite/index.html`, para o convite também abrir sempre atualizado).
2. Rodar os testes de `testes/` (ver `CLAUDE.md`).
3. Commit e push. Em cerca de um minuto o Railway publica; **ao abrir o
   app**, cada celular busca a versão nova e se atualiza sozinho.

O arquivo `_headers` (CSP, proteção contra iframe, HSTS e as regras de
cache) é lido pelo Railway quando o serviço é do tipo **Website**. Se o
serviço estiver como container (Caddy), esses cabeçalhos não valem.

Como a branch publica direto, **só entra nela trabalho terminado e
testado**.

## Endereço antigo (Cloudflare)

`casamento.darienzoxd.workers.dev` foi o endereço do app até 22/12/2026,
quando o worker foi desativado no painel do Cloudflare. Quem tinha o app
instalado por esse endereço precisa instalar de novo pelo
`casamento.rayanestore.com.br`.

## Os dois celulares vendo as mesmas listas

Cada pessoa tem seu login. Para compartilharem o mesmo casamento, o par
deve **criar a conta colando o código do casal** (que aparece em
**Configurações → Conta**). Se as contas acabarem separadas, use
**Configurações → Conta → "Juntar minha conta à do meu par"**: as listas
dos dois são somadas, sem perder nada.

## Onde está cada coisa

- **Página do app**: estes arquivos (HTML/CSS/JS) — no Railway (projeto
  `casamento`, publica a cada push).
- **Backend**: serviços `api` (Node, pasta `api/`) e `Postgres` no mesmo
  projeto do Railway. A `api` aplica sozinha os arquivos de `api/sql/`
  que ainda não rodaram quando sobe.
- O endereço da API está fixado em `js/app.js` (`API_BASE`), em
  `convite/convite.js` e na CSP do `_headers`.
- Os endereços autorizados a chamar a API ficam em
  `configuracao.origens_permitidas`, no Postgres do Railway. Endereço fora
  da lista abre a página mas não sincroniza.
- Variáveis do serviço `api` (painel do Railway → `api` → Variables):
  `DATABASE_URL` (referência ao Postgres), `PORT`, `ADMIN_TOKEN`,
  `TURNSTILE_SECRET_KEY` (segredo do widget Turnstile), `BREVO_API_KEY` e
  `MAIL_FROM` (chave e remetente do Brevo para o "esqueci minha senha"),
  `MAIL_FROM_NAME` e `APP_URL` (endereço que vai no link do e-mail).
  Segredo novo entra ali, direto no painel — nunca no repositório. A
  chave do Brevo está guardada no serviço `app` e a `api` a lê por
  referência (`${{app.BREVO_API_KEY}}`): para trocar, troque no `app`.
  Para conferir: `GET https://api-production-43ecdcb3.up.railway.app/`
  responde `turnstile` e `email` como verdadeiro/falso.

> O Supabase (projeto `App-Casamento`) hospedou banco e API até 22/12/2026.
> Os dados foram trazidos para o Railway; ele fica congelado por um tempo,
> só como cópia, antes de ser desligado.

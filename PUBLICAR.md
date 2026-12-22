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
   `js/app.js` — é o que faz os celulares perceberem a novidade).
2. Rodar os testes de `testes/` (ver `CLAUDE.md`).
3. Commit e push. Em cerca de um minuto o Railway publica; **ao abrir o
   app**, cada celular busca a versão nova e se atualiza sozinho.

O arquivo `_headers` (CSP, proteção contra iframe, HSTS e as regras de
cache) é lido pelo Railway quando o serviço é do tipo **Website**. Se o
serviço estiver como container (Caddy), esses cabeçalhos não valem.

Como a branch publica direto, **só entra nela trabalho terminado e
testado**.

## Endereço antigo (Cloudflare)

`casamento.darienzoxd.workers.dev` foi o endereço do app até 22/12/2026.
Hoje o worker `casamento` serve só a pasta "mudou de endereço": uma página
que redireciona para `casamento.rayanestore.com.br` e um service worker que
apaga o cache antigo e se desregistra, para o app instalado por esse
endereço mandar a pessoa para o novo. Pode ser apagado no painel do
Cloudflare quando ninguém mais abrir por lá.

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
  `configuracao.origens_permitidas`, no Supabase. Endereço fora da lista
  abre a página mas não sincroniza.

> O Supabase (projeto `App-Casamento`) hospedou banco e API até 22/12/2026.
> Os dados foram trazidos para o Railway; ele fica congelado por um tempo,
> só como cópia, antes de ser desligado.

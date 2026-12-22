# 🌐 Endereço próprio: casamento.rayanestore.com.br

O app e o convite estão no Railway (projeto `casamento`, serviço `app`,
tipo Website). O domínio próprio é só **dois registros DNS** no painel do
registro.br — não é preciso mudar os servidores de nome nem levar o
`rayanestore.com.br` para o Cloudflare. A loja continua onde está.

> A palavra é **casamento** (com "n"). O endereço já está cadastrado no
> Railway e liberado no CORS da API com essa grafia.

## O que muda no código

**Nada.** Os arquivos carregam por caminho relativo, o `manifest` usa
`start_url: "./"`, o link pessoal de cada convidado é montado a partir do
endereço aberto no navegador (`enderecoConvite()` em `js/app.js`) e a CSP
usa `'self'`. Só o endereço da API (`api-production-43ecdcb3.up.railway.app`) é fixo, e ele não muda.

## Passo único — dois registros no registro.br

Entre no registro.br → domínio `rayanestore.com.br` → **DNS → Editar
zona** (se a zona for gerida em outro lugar, é lá que se cria):

| Tipo  | Nome (host)                 | Valor |
|-------|-----------------------------|-------|
| CNAME | `casamento`                 | `fg4y5j4w.up.railway.app` |
| TXT   | `_railway-verify.casamento` | `railway-verify=a9d40c441f9c1d9c37ae81ea8f9214a18b08ee5f3b51c8d52ded261ea80e5cc3` |

- O CNAME leva o tráfego; o TXT prova que o domínio é seu. **Os dois são
  obrigatórios.**
- No registro.br o nome é só o rótulo (`casamento`), sem o
  `.rayanestore.com.br` — o painel completa.
- Depois de salvar, a propagação leva de minutos a algumas horas. O
  Railway emite o certificado HTTPS sozinho quando enxerga os registros
  (painel → serviço `app` → Settings → Domains mostra o status).

## Conferir

1. `https://casamento.rayanestore.com.br` abre o app com cadeado; faz
   login e salva uma alteração (CORS certo).
2. `https://casamento.rayanestore.com.br/convite/` é o link dos convidados.
3. Em **Configurações → Convite** o endereço já aparece com o domínio novo;
   os links pessoais do WhatsApp também.
4. Reinstale o app na tela inicial pelo endereço novo (o antigo continua
   funcionando; são dois atalhos distintos para o navegador).

## Endereços liberados na API

`configuracao.origens_permitidas` (no Postgres do Railway):

```
https://casamento.darienzoxd.workers.dev          Cloudflare (reserva)
https://casamento.rayanestore.com.br              domínio próprio
https://casameto.rayanestore.com.br               grafia alternativa, sem uso
https://app-production-ee3008d8.up.railway.app    Railway, endereço provisório
```

Endereço novo do app entra nessa lista **antes** de publicar — fora dela
a página abre, mas nada salva. `configuracao.origens_vistas` mostra de
onde a API andou sendo chamada, inclusive chamadas barradas.

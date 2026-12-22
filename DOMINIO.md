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

## E-mail: remetente casamento@rayanestore.com.br (Brevo)

O "esqueci minha senha" sai pelo Brevo como **Nosso Casamento
<casamento@rayanestore.com.br>** (variável `MAIL_FROM` do serviço `api`).
A caixa postal não existe e não precisa existir: o e-mail não espera
resposta. O domínio `rayanestore.com.br` foi autenticado no Brevo em
22/12/2026 com estes registros, também na zona do registro.br:

| Tipo  | Nome (host)         | Valor |
|-------|---------------------|-------|
| TXT   | *(vazio = a raiz)*  | `brevo-code:dfbd0c6f64b09a4c9f072b29f4b8666d` |
| CNAME | `brevo1._domainkey` | `b1.rayanestore-com-br.dkim.brevo.com` |
| CNAME | `brevo2._domainkey` | `b2.rayanestore-com-br.dkim.brevo.com` |
| TXT   | `_dmarc`            | `v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com` |

Os dois CNAME são a assinatura DKIM; o `_dmarc` só pede relatórios
(`p=none`), não bloqueia nada. O remetente fica em Brevo → Remetentes,
domínios e IPs dedicados; com o domínio autenticado, remetente novo nesse
domínio não precisa de e-mail de confirmação. A chave de API é própria
deste projeto (nome "Casamento" no Brevo) e não se mistura com a do
H Gestão.

## Endereços liberados na API

`configuracao.origens_permitidas` (no Postgres do Railway):

```
https://casamento.rayanestore.com.br              domínio próprio (o endereço do app)
https://app-production-ee3008d8.up.railway.app    endereço gerado pelo Railway (reserva)
```

O endereço antigo do Cloudflare saiu da lista quando passou a só redirecionar.

Endereço novo do app entra nessa lista **antes** de publicar — fora dela
a página abre, mas nada salva. `configuracao.origens_vistas` mostra de
onde a API andou sendo chamada, inclusive chamadas barradas.

// Página pública do convite, de ponta a ponta, contra a API local (Node +
// Postgres): capa com nomes, data e foto; busca pelo nome; resposta de uma
// família (até N pessoas, contando com a pessoa); link pessoal de quem já
// respondeu mostrando a resposta anterior; foto inteira ao tocar.
//
// Antes: subir o Postgres local, a API e o servidor estático na 8123 (ver
// CLAUDE.md). O convite.js chama a API de produção; aqui o pedido é
// desviado para a API local.
import { chromium } from "playwright-core";
import pg from "../api/node_modules/pg/lib/index.js";

const API_PROD = "https://api-production-43ecdcb3.up.railway.app/api";
const API_LOCAL = "http://localhost:8125/api";
const APP = "http://localhost:8123/convite/";
const resultados = [];
const checa = (nome, ok, detalhe) => { resultados.push(ok); console.log(`${ok ? "✅" : "❌"} ${nome}${detalhe ? " — " + detalhe : ""}`); };
const texto = (p, sel) => p.$eval(sel, (e) => e.textContent.trim());

/* ---------- dados: um casal com convite publicado e três famílias ---------- */

const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const gerador = await b.newPage({ viewport: { width: 300, height: 400 } });
await gerador.setContent('<body style="margin:0"><div style="width:300px;height:400px;background:linear-gradient(#9fb48a,#3b5230)"></div></body>');
const foto = "data:image/jpeg;base64," + (await gerador.screenshot({ type: "jpeg", quality: 60 })).toString("base64");
await gerador.close();

const marca = Date.now().toString(36);
const chamar = async (corpo) => (await fetch(API_LOCAL, { method: "POST", headers: { "content-type": "text/plain", origin: "http://localhost:8123" }, body: JSON.stringify(corpo) })).json();
// o casal nasce pela API (para ter sessão); o resto dos dados entra direto
const conta = await chamar({ op: "criar_conta", usuario: "cv" + marca, senha: "senha-forte-123" });
if (!conta.token) { console.log("não criou a conta:", JSON.stringify(conta)); process.exit(1); }
const casal = { id: conta.casal };
const db = new pg.Client({ connectionString: "postgresql://postgres@127.0.0.1:5499/casamento" });
await db.connect();
// o apelido é fixo no convite.js: só pode haver um casal com ele no banco local
await db.query("delete from convite where slug = 'rayane-e-lucas'");
// a API limita acessos por origem; rodadas seguidas do teste esgotam o limite
await db.query("delete from acessos_convite");
await db.query("update casamentos set noiva = 'Rayane', noivo = 'Lucas', data_casamento = '2027-04-21T16:00', local = 'Casa das Pedras', foto = $1 where id = $2", [foto, casal.id]);
await db.query(
  `insert into convite (casal_id, slug, publicado, mensagem, endereco, mapa_link, presentes_texto, pix_chave, pix_nome, traje, prazo_confirmacao)
   values ($1, 'rayane-e-lucas', true, 'Queremos muito você com a gente.', 'Estrada da Guia, km 12', 'https://maps.google.com/?q=x',
   'Sua presença já é o maior presente.', '05316202120', 'Lucas', 'Esporte fino', '2027-03-31')`, [casal.id]);
const idA = "cv-" + marca + "-a", idB = "cv-" + marca + "-b";
await db.query(`insert into convidados (id, casal_id, nome, lado, acompanhantes) values ($1, $3, 'Abner Teste ${marca}', 'noivo', 1), ($2, $3, 'Ana Paula Teste ${marca}', 'noiva', 2)`, [idA, idB, casal.id]);
await db.query(`update convidados set confirmado = true, confirmado_em = '2026-12-19T15:00:00Z', pessoas_confirmadas = 3, recado = 'Que alegria!' where id = $1`, [idB]);
const { rows: codigos } = await db.query("select id, codigo from convidados where id in ($1, $2)", [idA, idB]);
const codigo = Object.fromEntries(codigos.map((r) => [r.id, r.codigo]));
await db.end();

/* ---------- a página ---------- */

const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route("https://fonts.googleapis.com/**", (r) => r.abort());
await ctx.route(API_PROD, async (route) => {
  const r = await fetch(API_LOCAL, { method: "POST", headers: { "content-type": "text/plain", origin: "http://localhost:8123" }, body: route.request().postData() || "" });
  route.fulfill({ status: r.status, contentType: "application/json", body: await r.text() });
});
const p = await ctx.newPage();
const erros = []; p.on("pageerror", (e) => erros.push(String(e)));

// abre a página; se o envelope aparecer, toca nele e espera abrir
const abrirPagina = async (url) => {
  await p.goto("about:blank");
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.waitForSelector("#envelope:not([hidden]), #pagina:not([hidden])", { timeout: 8000 });
  if (await p.$eval("#envelope", (e) => !e.hidden)) {
    await p.click("#btn-abrir", { force: true });
    await p.waitForSelector("#pagina:not([hidden])", { timeout: 6000 });
    await p.waitForFunction(() => document.querySelector("#envelope").hidden, null, { timeout: 6000 });
  }
  await p.waitForTimeout(300);
};

console.log("\n0) envelope");
await p.goto(APP, { waitUntil: "domcontentloaded" });
await p.waitForSelector("#envelope:not([hidden])", { timeout: 8000 });
checa("convite chega fechado, com as portas e o lacre", (await p.$eval("#pagina", (e) => e.hidden)) && (await p.$$eval(".porta", (ps) => ps.length === 2)));
checa("lacre traz o monograma", (await texto(p, "#env-selo")) === "R&L", await texto(p, "#env-selo"));
checa("cartão traz os nomes e a data", (await texto(p, "#env-nomes")) === "Rayane & Lucas" && (await texto(p, "#env-data")) === "21 · 04 · 2027", await texto(p, ".cartao-topo"));
checa("sem link pessoal, não há nome na capa", (await texto(p, "#env-para")) === "");
const t0 = Date.now();
await p.click("#btn-abrir", { force: true });
await p.waitForSelector("#pagina:not([hidden])", { timeout: 6000 });
await p.waitForFunction(() => document.querySelector("#envelope").hidden, null, { timeout: 6000 });
checa("toque no lacre abre as portas e revela a página em ~2 s", Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
await p.goto("about:blank");
await p.goto(APP, { waitUntil: "domcontentloaded" });
await p.waitForSelector("#pagina:not([hidden])", { timeout: 8000 });
checa("na mesma aba, a capa fechada não aparece de novo", await p.$eval("#envelope", (e) => e.hidden));

console.log("\n1) capa");
await p.waitForTimeout(800);
checa("nomes um sobre o outro com o &", (await p.$$eval("#capa-nomes .nome", (ns) => ns.map((n) => n.textContent))).join("+") === "Rayane+Lucas");
checa("data em bloco: dia, mês e ano", (await texto(p, "#capa-data")).replace(/\s+/g, "").includes("quarta-feira21abril2027"), await texto(p, "#capa-data"));
checa("hora cheia vira '16h'", (await texto(p, "#capa-data")).includes("16h"));
checa("contagem regressiva visível", await p.$eval("#contagem", (e) => !e.hidden && /\d/.test(e.textContent)));
const seg0 = await texto(p, "#cd-seg");
await p.waitForTimeout(1600);
checa("contagem anda a cada segundo", (await texto(p, "#cd-seg")) !== seg0, `${seg0} → ${await texto(p, "#cd-seg")}`);
const pixNaTela = () => p.$eval("#pix-chave", (e) => (e.querySelector("small") ? e.querySelector("small").textContent + " " : "") + e.lastChild.textContent.trim());
checa("chave Pix de CPF com pontos e traço", (await pixNaTela()) === "CPF 053.162.021-20", await pixNaTela());
checa("foto na capa", await p.$eval("#capa-foto", (e) => !e.hidden));
checa("assinatura e data no rodapé, sem monograma repetido", (await texto(p, "#rodape-nomes")) === "Rayane & Lucas" && (await texto(p, "#rodape-fina")) === "21 · 04 · 2027" && !(await p.$("#rodape-monograma")));
checa("sem emoji na página", !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(await p.$eval("#pagina", (e) => e.textContent)));
await p.click("#btn-foto");
await p.waitForTimeout(300);
checa("toque na foto abre a foto inteira", await p.$eval("#foto-cheia", (e) => !e.hidden));
await p.click("#foto-cheia");
await p.waitForTimeout(300);
checa("toque de novo fecha", await p.$eval("#foto-cheia", (e) => e.hidden));

console.log("\n2) busca e resposta");
await p.fill("#busca", "abner teste " + marca);
await p.click("#btn-buscar");
await p.waitForSelector("#achados li", { timeout: 5000 });
checa("busca acha a família", (await texto(p, "#achados")).includes("Abner Teste"), await texto(p, "#achados"));
await p.click("#achados li button");
await p.waitForSelector("#passo-resposta:not([hidden])", { timeout: 5000 });
checa("explica que o número conta com a pessoa", (await texto(p, "#convidado-vagas")) === "Seu convite é para até 2 pessoas, contando com você", await texto(p, "#convidado-vagas"));
checa("enviar fica desligado antes de escolher", await p.$eval("#btn-enviar", (b) => b.disabled));
await p.click("#btn-vou");
await p.waitForTimeout(200);
checa("'Eu vou' marcado e contador aparece", (await p.$eval("#btn-vou", (b) => b.classList.contains("escolhida"))) && (await p.$eval("#detalhe-sim", (e) => !e.hidden)));
checa("contador começa no máximo da família (2)", (await texto(p, "#pessoas")) === "2");
await p.click("#menos");
checa("'-' baixa para 1 e trava embaixo", (await texto(p, "#pessoas")) === "1" && (await p.$eval("#menos", (b) => b.disabled)));
await p.click("#mais");
await p.fill("#recado", "Estaremos lá!");
await p.click("#btn-enviar");
await p.waitForSelector("#passo-pronto:not([hidden])", { timeout: 5000 });
checa("cartão 'Resposta enviada' com 2 pessoas", (await texto(p, "#pronto-super")) === "Resposta enviada" && (await texto(p, "#pronto-texto")).includes("2 pessoas"), await texto(p, "#pronto-texto"));
checa("recado aparece no cartão", (await texto(p, "#pronto-recado")).includes("Estaremos lá!"));
const r = await (await fetch(API_LOCAL, { method: "POST", headers: { "content-type": "text/plain", origin: "http://localhost:8123" }, body: JSON.stringify({ op: "convite_convidado", codigo: codigo[idA] }) })).json();
checa("servidor gravou 2 pessoas confirmadas", r.confirmado === true && r.pessoasConfirmadas === 2 && r.recado === "Estaremos lá!", JSON.stringify(r));

console.log("\n3) link pessoal de quem já respondeu");
await p.evaluate(() => sessionStorage.removeItem("convite-aberto"));
await p.goto("about:blank");
await p.goto(APP + "#" + codigo[idB], { waitUntil: "domcontentloaded" });
await p.waitForSelector("#envelope:not([hidden])", { timeout: 8000 });
checa("capa fechada vem com o nome da família", (await texto(p, "#env-para")) === `Para Ana Paula Teste ${marca}`, await texto(p, "#env-para"));
await p.click("#btn-abrir", { force: true });
await p.waitForSelector("#pagina:not([hidden])", { timeout: 6000 });
await p.waitForFunction(() => document.querySelector("#envelope").hidden, null, { timeout: 6000 });
await p.waitForSelector("#passo-pronto:not([hidden])", { timeout: 8000 });
checa("abre direto na resposta anterior", (await texto(p, "#pronto-super")) === "Ana, você já respondeu", await texto(p, "#pronto-super"));
checa("mostra pessoas e a data da resposta", (await texto(p, "#pronto-texto")).includes("3 pessoas, em 19 de dezembro"), await texto(p, "#pronto-texto"));
checa("mostra o recado gravado", (await texto(p, "#pronto-recado")).includes("Que alegria!"));
await p.click("#btn-mudar");
await p.waitForSelector("#passo-resposta:not([hidden])", { timeout: 5000 });
await p.click("#btn-nao-vou");
await p.click("#btn-enviar");
await p.waitForSelector("#passo-pronto:not([hidden])", { timeout: 5000 });
checa("mudou para 'não poderei ir'", (await texto(p, "#pronto-titulo")) === "Obrigado por avisar" && (await p.$eval("#pronto-icone", (e) => e.dataset.tipo === "nao")));
console.log("\n4) outros tipos de chave Pix");
const db2 = new pg.Client({ connectionString: "postgresql://postgres@127.0.0.1:5499/casamento" });
await db2.connect();
for (const [chave, esperado] of [["65999887766", "Celular (65) 99988-7766"], ["+55 65 3322-1100", "Telefone +55 (65) 3322-1100"], ["12345678000195", "CNPJ 12.345.678/0001-95"], ["noivos@exemplo.com.br", "E-mail noivos@exemplo.com.br"], ["123e4567-e89b-12d3-a456-426614174000", "Chave aleatória 123e4567-e89b-12d3-a456-426614174000"]]) {
  await db2.query("update convite set pix_chave = $1 where slug = 'rayane-e-lucas'", [chave]);
  await abrirPagina(APP);
  checa(`chave "${chave}"`, (await pixNaTela()) === esperado, await pixNaTela());
}
await db2.end();
console.log("\n5) foto do convite em alta, fora do estado");
const gerador2 = await b.newPage({ viewport: { width: 900, height: 1200 } });
await gerador2.setContent('<body style="margin:0"><div style="width:900px;height:1200px;background:linear-gradient(135deg,#c98a80,#3b5230)"></div></body>');
const fotoGrande = "data:image/jpeg;base64," + (await gerador2.screenshot({ type: "jpeg", quality: 85 })).toString("base64");
await gerador2.close();
const subiu = await chamar({ op: "foto_convite", token: conta.token, versao: "36", foto: fotoGrande });
checa("foto_convite grava a foto grande", subiu.ok === true && subiu.tamanho === fotoGrande.length, JSON.stringify(subiu).slice(0, 80));
const info = await chamar({ op: "convite_info", slug: "rayane-e-lucas" });
checa("convite_info passa a devolver a foto grande", info.foto === fotoGrande, `${(info.foto || "").length} chars`);
await abrirPagina(APP);
checa("a capa usa a foto grande", await p.$eval("#capa-img", (i) => i.naturalWidth === 900 && i.naturalHeight === 1200), await p.$eval("#capa-img", (i) => i.naturalWidth + "x" + i.naturalHeight));
const invalida = await chamar({ op: "foto_convite", token: conta.token, versao: "36", foto: "data:text/html;base64,PGI+" });
checa("foto em formato errado é recusada (400)", invalida.erro !== undefined, JSON.stringify(invalida));
const apagou = await chamar({ op: "foto_convite", token: conta.token, versao: "36", foto: "" });
const info2 = await chamar({ op: "convite_info", slug: "rayane-e-lucas" });
checa("foto vazia volta para a do app", apagou.ok === true && info2.foto === foto);
checa("sem erros de JavaScript", erros.length === 0, erros.join(" | "));

await b.close();
const ok = resultados.filter(Boolean).length;
console.log(`\n${ok}/${resultados.length} verificações passaram`);
process.exit(ok === resultados.length ? 0 : 1);

// Tempo real de verdade: app no navegador + API local (Node + Postgres).
// Um "segundo celular" (fetch) grava pela API e o app tem de atualizar na
// hora pelo Server-Sent Events, sem esperar o ciclo de 7 s.
//
// Antes: subir o Postgres local e a API (ver CLAUDE.md), e o servidor
// estático na 8123.
import { chromium } from "playwright-core";
const API = "http://localhost:8125";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const resultados = [];
const checa = (nome, ok, detalhe) => { resultados.push(ok); console.log(`${ok ? "✅" : "❌"} ${nome}${detalhe ? " — " + detalhe : ""}`); };
const chamar = async (corpo) => (await fetch(API + "/api", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(corpo) })).json();

const usuario = "tr" + Date.now().toString(36);
// os ids dos cadastros são únicos no banco inteiro (como no app, que gera
// ids aleatórios): cada rodada do teste usa o seu
const ID = "p-" + usuario;
const conta = await chamar({ op: "criar_conta", usuario, senha: "senha-forte-123" });
checa("conta criada na API local", Boolean(conta.token), JSON.stringify(conta).slice(0, 80));
await chamar({ op: "salvar", versao: "33", token: conta.token, estado: {
  config: { noiva: "Rayane", noivo: "Lucas", data: "2027-04-21T16:00", local: "Casa das Pedras", foto: "" },
  padrinhos: [{ id: ID, padrinho: "Ícaro", madrinha: "Wilma" }], apagados: [] } });

const ctx = await b.newContext({ viewport: { width: 390, height: 850 } });
await ctx.route("https://fonts.googleapis.com/**", (r) => r.abort());
await ctx.addInitScript(([tok, usr]) => {
  localStorage.setItem("nosso-casamento-api", "http://localhost:8125");
  localStorage.setItem("nosso-casamento-usuario", usr);
  localStorage.setItem("nosso-casamento-token", tok);
}, [conta.token, usuario]);
const p = await ctx.newPage();
const erros = []; p.on("pageerror", (e) => erros.push(String(e)));
const pedidos = []; p.on("request", (r) => { if (r.url().startsWith(API)) pedidos.push(r.url().replace(API, "") + (r.method() === "POST" ? " " + (JSON.parse(r.postData() || "{}").op || "") : "")); });
await p.goto("http://localhost:8123/", { waitUntil: "domcontentloaded" });
await p.waitForTimeout(3000);
await p.evaluate(() => document.getElementById("abertura")?.remove());

console.log("\n1) abertura e conexão");
checa("app carregou o estado da API local", await p.$eval("#header-couple", (e) => e.textContent.includes("Rayane")));
checa("pediu um bilhete e abriu /api/eventos", pedidos.some((x) => x.includes("bilhete_eventos")) && pedidos.some((x) => x.startsWith("/api/eventos?bilhete=")), pedidos.join(" | "));
checa("o bilhete de sessão NÃO aparece na URL dos eventos", !pedidos.some((x) => x.includes(conta.token)));
await p.click("#btn-config");
await p.waitForTimeout(300);
const status = await p.$eval("#sync-status", (e) => e.textContent);
checa("status mostra 'ao vivo'", status.includes("ao vivo"), status);

console.log("\n2) outro aparelho grava → este atualiza na hora");
await p.click('.nav-item[data-view="padrinhos"]');
await p.waitForTimeout(300);
const t0 = Date.now();
await chamar({ op: "salvar", versao: "33", token: conta.token, estado: { padrinhos: [{ id: ID, padrinho: "Ícaro", madrinha: "Wilma Santos" }], apagados: [] } });
await p.waitForFunction((id) => document.querySelector(`#lista-padrinhos [data-id="${id}"]`)?.textContent.includes("Wilma Santos"), ID, { timeout: 5000 }).catch(() => {});
const demorou = Date.now() - t0;
checa("tela mostrou a alteração", (await p.$eval(`#lista-padrinhos [data-id="${ID}"]`, (li) => li.textContent)).includes("Wilma Santos"), `${demorou} ms`);
checa("foi bem antes do ciclo de 7 s", demorou < 3000, `${demorou} ms`);

console.log("\n3) conexão cai → religa com bilhete novo");
const antes = pedidos.filter((x) => x.startsWith("/api/eventos")).length;
// a API reinicia: toda conexão aberta cai, e o app precisa religar sozinho
const { execSync, spawn } = await import("node:child_process");
try { execSync("pkill -f 'node servidor.js'"); } catch {}
await new Promise((r) => setTimeout(r, 800));
const api = spawn("node", ["servidor.js"], { cwd: new URL("../api/", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ""),
  env: { ...process.env, DATABASE_URL: "postgresql://postgres@127.0.0.1:5499/casamento", PORT: "8125", ADMIN_TOKEN: "teste-local" }, stdio: "ignore", detached: true });
api.unref();
for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 250)); try { if ((await fetch(API + "/")).ok) break; } catch {} }
for (let i = 0; i < 40 && pedidos.filter((x) => x.startsWith("/api/eventos")).length <= antes; i++) await p.waitForTimeout(250);
await p.waitForTimeout(1000);
const depois = pedidos.filter((x) => x.startsWith("/api/eventos")).length;
checa("abriu uma conexão nova de eventos", depois > antes, `${antes} → ${depois}`);
await chamar({ op: "salvar", versao: "33", token: conta.token, estado: { padrinhos: [{ id: ID, padrinho: "Ícaro", madrinha: "Wilma Lima" }], apagados: [] } });
await p.waitForFunction((id) => document.querySelector(`#lista-padrinhos [data-id="${id}"]`)?.textContent.includes("Wilma Lima"), ID, { timeout: 8000 }).catch(() => {});
checa("depois de religar, continua recebendo", (await p.$eval(`#lista-padrinhos [data-id="${ID}"]`, (li) => li.textContent)).includes("Wilma Lima"));

console.log("\n4) este aparelho grava → não se perde");
await p.click(`#lista-padrinhos [data-id="${ID}"] [data-acao="editar"]`);
await p.fill(`#lista-padrinhos [data-id="${ID}"] .ed-padrinho`, "Ícaro Souza");
await p.click(`#lista-padrinhos [data-id="${ID}"] [data-acao="salvar"]`);
await p.waitForTimeout(2500);
const servidor = await chamar({ op: "estado", token: conta.token });
checa("servidor recebeu a edição feita no app", servidor.estado.padrinhos[0].padrinho === "Ícaro Souza", JSON.stringify(servidor.estado.padrinhos[0]));
checa("sem erros de página", erros.length === 0, erros.join(" | "));

await b.close();
console.log(`\n${resultados.filter(Boolean).length}/${resultados.length} verificações passaram`);
process.exit(resultados.every(Boolean) ? 0 : 1);

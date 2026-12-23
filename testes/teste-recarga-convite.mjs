// Confere a recarga automática do convite quando a aba volta para a frente
// e o HTML publicado traz outra versão carimbada no js.
import { chromium } from "playwright-core";

const APP = "http://localhost:8123";
let ok = 0, falhas = 0;
const checa = (nome, cond, extra = "") => { if (cond) { ok++; console.log("✅", nome); } else { falhas++; console.log("❌", nome, extra); } };

const navegador = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 } });
const p = await ctx.newPage();

// a API de produção fica fixa no js: desviar para a local
await ctx.route("https://api-production-43ecdcb3.up.railway.app/api", async (rota) => {
  const r = await fetch("http://localhost:8125/api", { method: "POST", headers: { "content-type": "application/json", origin: APP }, body: rota.request().postData() });
  await rota.fulfill({ status: r.status, contentType: "application/json", body: await r.text() });
});

let htmlServido = null; // quando definido, o HTML buscado pela página volta com outra versão
await ctx.route(`${APP}/convite/`, async (rota) => {
  if (rota.request().resourceType() === "document" || !htmlServido) return rota.continue();
  await rota.fulfill({ status: 200, contentType: "text/html", body: htmlServido });
});

await p.goto(`${APP}/convite/`);
await p.waitForSelector("#envelope:not([hidden]), #pagina:not([hidden]), #aviso-vazio:not([hidden])");
const versaoDaqui = await p.$eval("script[src*='convite.js']", (s) => /v=(\d+)/.exec(s.src)[1]);
checa("js carregado com carimbo de versão", /^\d+$/.test(versaoDaqui), versaoDaqui);

// relógio: a página só confere depois de 1 min escondida
await p.evaluate(() => { const agora = Date.now; window.__desvio = 0; Date.now = () => agora() + window.__desvio; });
const esconder = () => p.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
const mostrar = () => p.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });

// 1) mesma versão publicada: não recarrega
let recargas = 0;
p.on("load", () => recargas++);
await esconder();
await p.evaluate(() => { window.__desvio = 2 * 60 * 1000; });
await mostrar();
await p.waitForTimeout(800);
checa("mesma versão: não recarrega", recargas === 0, String(recargas));

// 2) versão nova no HTML publicado: recarrega
const htmlOriginal = await (await fetch(`${APP}/convite/`)).text();
htmlServido = htmlOriginal.replace(/convite\.js\?v=\d+/, `convite.js?v=${Number(versaoDaqui) + 1}`);
await esconder();
await p.evaluate(() => { window.__desvio = 4 * 60 * 1000; });
await mostrar();
await p.waitForEvent("load", { timeout: 5000 }).catch(() => {});
checa("versão nova: recarrega sozinho", recargas === 1, String(recargas));

// 3) no meio da resposta: não recarrega
htmlServido = null;
await p.waitForSelector("#envelope:not([hidden]), #pagina:not([hidden])");
await p.evaluate(() => { const agora = Date.now; window.__desvio = 0; Date.now = () => agora() + window.__desvio; });
await p.evaluate(() => { document.querySelector("#passo-resposta").hidden = false; });
htmlServido = htmlOriginal.replace(/convite\.js\?v=\d+/, `convite.js?v=${Number(versaoDaqui) + 5}`);
recargas = 0;
await esconder();
await p.evaluate(() => { window.__desvio = 3 * 60 * 1000; });
await mostrar();
await p.waitForTimeout(800);
checa("respondendo: não recarrega", recargas === 0, String(recargas));

await navegador.close();
console.log(`${ok}/${ok + falhas} verificações passaram`);
process.exit(falhas ? 1 : 0);

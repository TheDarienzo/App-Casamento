// Tela de entrada de ponta a ponta, contra a API local (Node + Postgres)
// com MAIL_DEBUG=1: criar conta com e-mail → e-mail na Conta → sair →
// "esqueci minha senha" → link de recuperação → senha nova → entrar com
// ela (a antiga não vale mais, e o link não vale uma segunda vez).
//
// Antes: subir o Postgres local, a API com MAIL_DEBUG=1 e o servidor
// estático na 8123 (ver CLAUDE.md).
import { chromium } from "playwright-core";
const API = "http://localhost:8125";
const APP = "http://localhost:8123/";
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const resultados = [];
const checa = (nome, ok, detalhe) => { resultados.push(ok); console.log(`${ok ? "✅" : "❌"} ${nome}${detalhe ? " — " + detalhe : ""}`); };
const chamar = async (corpo) => fetch(API + "/api", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify(corpo) });
const texto = (p, sel) => p.$eval(sel, (e) => e.textContent.trim());

const usuario = "lg" + Date.now().toString(36);
const email = usuario + "@exemplo.com.br";
const ctx = await b.newContext({ viewport: { width: 390, height: 850 } });
await ctx.route("https://fonts.googleapis.com/**", (r) => r.abort());
// (em about:blank o localStorage não existe; o try evita um erro de página falso)
await ctx.addInitScript(() => { try { localStorage.setItem("nosso-casamento-api", "http://localhost:8125"); } catch {} });
const p = await ctx.newPage();
const erros = []; p.on("pageerror", (e) => erros.push(String(e)));
const externos = []; p.on("request", (r) => { if (!r.url().startsWith("http://localhost")) externos.push(r.url()); });
p.on("dialog", (d) => d.accept());
let linkDebug = "";
p.on("response", async (r) => {
  try {
    if (r.url() === API + "/api" && JSON.parse(r.request().postData() || "{}").op === "pedir_recuperacao") {
      const j = await r.json();
      if (j.linkDebug) linkDebug = j.linkDebug;
    }
  } catch {}
});
const abrir = async (url) => {
  await p.goto("about:blank");
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(1200);
  await p.evaluate(() => document.getElementById("abertura")?.remove());
};

await abrir(APP);

console.log("\n1) tela de entrada");
checa("tela de entrada visível sem sessão", await p.$eval("#login-screen", (e) => !e.hidden));
checa("painel 'entrar' ativo", await p.$eval("#form-login", (f) => !f.hidden && f.classList.contains("is-active")));
checa("não carregou Turnstile em localhost", !externos.some((u) => u.includes("cloudflare")), externos.join(" "));
await p.fill("#login-senha", "abc");
await p.click("#form-login .ver-senha");
checa("'mostrar' revela a senha", await p.$eval("#login-senha", (i) => i.type === "text"));
await p.click("#form-login .ver-senha");
checa("'ocultar' esconde de novo", await p.$eval("#login-senha", (i) => i.type === "password"));
await p.fill("#login-usuario", "ninguem-" + usuario);
await p.fill("#login-senha", "senha-errada-123");
await p.click("#btn-entrar");
await p.waitForFunction(() => document.querySelector("#login-erro").textContent.length > 0, null, { timeout: 5000 }).catch(() => {});
checa("senha errada mostra mensagem", (await texto(p, "#login-erro")).includes("incorretos"), await texto(p, "#login-erro"));

console.log("\n2) criar conta com e-mail");
await p.click('.login-tab[data-aba="criar"]');
await p.waitForTimeout(500);
checa("painel 'criar' ativo", await p.$eval("#form-criar", (f) => !f.hidden));
checa("marcador da aba deslizou", await p.$eval("#login-tabs", (t) => t.classList.contains("is-criar")));
await p.fill("#criar-usuario", usuario);
await p.fill("#criar-email", email);
await p.fill("#criar-senha", "senha-forte-123");
await p.fill("#criar-senha2", "senha-forte-123");
await p.click("#btn-criar");
await p.waitForFunction(() => document.querySelector("#login-screen").hidden, null, { timeout: 8000 }).catch(() => {});
checa("entrou no app", await p.$eval("#login-screen", (e) => e.hidden));
await p.click("#btn-config");
await p.waitForTimeout(500);
checa("Conta mostra o e-mail cadastrado", (await p.$eval("#conta-email", (i) => i.value)) === email, await p.$eval("#conta-email", (i) => i.value));
const email2 = "novo-" + email;
await p.fill("#conta-email", email2);
await p.click("#btn-salvar-email");
await p.waitForTimeout(800);
const bilhete = await p.evaluate(() => localStorage.getItem("nosso-casamento-token"));
const conta = await (await chamar({ op: "minha_conta", token: bilhete, versao: "34" })).json();
checa("e-mail novo gravado no servidor", conta.email === email2, JSON.stringify(conta));
const repetido = await chamar({ op: "criar_conta", usuario: usuario + "b", senha: "senha-forte-123", email: email2 });
checa("outra conta não pode usar o mesmo e-mail (409)", repetido.status === 409, String(repetido.status));

console.log("\n2b) o par cadastra o e-mail de quem ainda não tem");
const codigoCasal = await p.$eval("#conta-codigo", (i) => i.value);
const par = usuario + "par";
const emailPar = par + "@exemplo.com.br";
const criadoPar = await (await chamar({ op: "criar_conta", usuario: par, senha: "senha-do-par-123", casal: codigoCasal })).json();
checa("conta do par criada no mesmo casamento, sem e-mail", criadoPar.casal === codigoCasal, JSON.stringify(criadoPar));
const semLink = await (await chamar({ op: "pedir_recuperacao", identificacao: par })).json();
checa("sem e-mail, o par não recebe link de recuperação", semLink.ok === true && !semLink.linkDebug, JSON.stringify(semLink));
await abrir(APP); // reabre: a lista de membros vem do servidor ao iniciar
await p.waitForFunction(() => document.querySelector("#login-screen").hidden, null, { timeout: 8000 }).catch(() => {});
await p.click("#btn-config");
await p.waitForFunction(() => !document.querySelector("#par-sem-email").hidden, null, { timeout: 5000 }).catch(() => {});
checa("Conta avisa que o par está sem e-mail", await p.$eval("#par-sem-email", (e, u) => !e.hidden && e.textContent.includes(u), par));
await p.fill("#par-sem-email input", emailPar);
await p.click("#par-sem-email button");
await p.waitForFunction(() => document.querySelector("#par-sem-email").hidden, null, { timeout: 5000 }).catch(() => {});
checa("aviso some depois de salvar", await p.$eval("#par-sem-email", (e) => e.hidden), await p.$eval("#par-sem-email", (e) => e.textContent.trim()));
const contaPar = await (await chamar({ op: "login", usuario: par, senha: "senha-do-par-123" })).json();
checa("e-mail do par gravado no servidor", contaPar.email === emailPar, JSON.stringify(contaPar));
const bilhete2 = await p.evaluate(() => localStorage.getItem("nosso-casamento-token"));
const deNovo = await chamar({ op: "definir_email_do_par", alvo: par, email: "outro-" + emailPar, token: bilhete2, versao: "34" });
checa("quem já tem e-mail só troca pela própria conta (409)", deNovo.status === 409, String(deNovo.status));
const proprio = await chamar({ op: "definir_email_do_par", alvo: usuario, email: "eu-" + emailPar, token: bilhete2, versao: "34" });
checa("não serve para a própria conta (404)", proprio.status === 404, String(proprio.status));
const comLink = await (await chamar({ op: "pedir_recuperacao", identificacao: par })).json();
checa("agora o par recebe o link de recuperação", String(comLink.linkDebug || "").includes("#recuperar="), JSON.stringify(comLink));

console.log("\n3) sair e pedir recuperação");
await p.click("#btn-sair-conta");
await p.waitForFunction(() => !document.querySelector("#login-screen").hidden, null, { timeout: 5000 }).catch(() => {});
checa("voltou para a tela de entrada", await p.$eval("#login-screen", (e) => !e.hidden));
checa("no painel 'entrar'", await p.$eval("#form-login", (f) => !f.hidden));
await p.click('#form-login [data-painel-ir="recuperar"]');
await p.waitForTimeout(400);
checa("painel 'recuperar' ativo e abas escondidas", (await p.$eval("#form-recuperar", (f) => !f.hidden)) && (await p.$eval("#login-tabs", (t) => t.hidden)));
await p.fill("#recuperar-id", email2);
await p.click("#btn-recuperar");
await p.waitForFunction(() => !document.querySelector("#recuperar-ok").hidden, null, { timeout: 5000 }).catch(() => {});
checa("mensagem 'link a caminho'", await p.$eval("#recuperar-ok", (e) => !e.hidden), await texto(p, "#recuperar-erro"));
checa("API devolveu o link (MAIL_DEBUG)", linkDebug.includes("#recuperar="), linkDebug);
const nada = await (await chamar({ op: "pedir_recuperacao", identificacao: "ninguem-" + usuario })).json();
checa("conta inexistente recebe a mesma resposta", nada.ok === true && !nada.linkDebug, JSON.stringify(nada));

console.log("\n4) senha nova pelo link");
const codigo = linkDebug.split("#recuperar=")[1] || "";
await abrir(APP + "#recuperar=" + codigo);
checa("abriu no painel 'criar senha nova'", await p.$eval("#form-redefinir", (f) => !f.hidden));
checa("código saiu da barra de endereço", !(await p.evaluate(() => location.hash)));
await p.fill("#redefinir-senha", "senha-nova-456");
await p.fill("#redefinir-senha2", "diferente-456");
await p.click("#btn-redefinir");
await p.waitForTimeout(300);
checa("senhas diferentes: avisa sem chamar a API", (await texto(p, "#redefinir-erro")).includes("iguais"));
await p.fill("#redefinir-senha2", "senha-nova-456");
await p.click("#btn-redefinir");
await p.waitForFunction(() => !document.querySelector("#form-login").hidden, null, { timeout: 5000 }).catch(() => {});
checa("voltou para 'entrar' com o usuário preenchido", (await p.$eval("#form-login", (f) => !f.hidden)) && (await p.$eval("#login-usuario", (i) => i.value)) === usuario, await texto(p, "#redefinir-erro"));
const reuso = await chamar({ op: "redefinir_senha", codigo, nova: "outra-senha-789" });
checa("o link não vale uma segunda vez (410)", reuso.status === 410, String(reuso.status));
const antiga = await chamar({ op: "login", usuario, senha: "senha-forte-123" });
checa("senha antiga não entra mais (401)", antiga.status === 401, String(antiga.status));
await p.fill("#login-senha", "senha-nova-456");
await p.click("#btn-entrar");
await p.waitForFunction(() => document.querySelector("#login-screen").hidden, null, { timeout: 8000 }).catch(() => {});
checa("entrou com a senha nova", await p.$eval("#login-screen", (e) => e.hidden), await texto(p, "#login-erro"));
checa("sem erros de JavaScript", erros.length === 0, erros.join(" | "));

await b.close();
const ok = resultados.filter(Boolean).length;
console.log(`\n${ok}/${resultados.length} verificações passaram`);
process.exit(ok === resultados.length ? 0 : 1);

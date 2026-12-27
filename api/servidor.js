// API do Nosso Casamento — roda no Railway, ao lado do Postgres do projeto.
//
//   POST /api            → { op: "login" | "estado" | "salvar" | … } (mesmas
//                          operações da antiga Edge Function do Supabase)
//   GET  /api/eventos    → tempo real por Server-Sent Events: o servidor avisa
//                          "mudou" sempre que alguém do casal grava algo
//   POST /admin/importar → carga única dos dados vindos do Supabase
//
// Os dados ficam em tabelas (uma linha por cadastro); ler e gravar é trabalho
// das funções ler_estado/salvar_estado, que rodam dentro do banco numa
// transação só. O banco só é alcançado por aqui, pela rede privada.
//
// Sem framework: só o módulo http do Node e o driver `pg`.

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const PORTA = Number(process.env.PORT) || 8125;
const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
// Turnstile (Cloudflare): com a chave secreta definida, login, criação de
// conta e recuperação de senha exigem o desafio; sem ela, passam direto.
const TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY || "";
// E-mail transacional pelo Brevo (plano grátis): só para o link de senha.
const BREVO_API_KEY = process.env.BREVO_API_KEY || "";
const MAIL_FROM = process.env.MAIL_FROM || "";
const MAIL_FROM_NAME = process.env.MAIL_FROM_NAME || "Nosso Casamento";
const APP_URL = (process.env.APP_URL || "https://casamento.rayanestore.com.br").replace(/\/$/, "");
// MAIL_DEBUG=1 (só em testes): devolve o link na resposta em vez de enviar
const MAIL_DEBUG = process.env.MAIL_DEBUG === "1";
const ESTADO_MAX_BYTES = 512_000;
// a foto do convite (op foto_convite) é maior que o estado: até ~1,2 MB
const CORPO_MAX_BYTES = 1_300_000;
const IMPORTACAO_MAX_BYTES = 30_000_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PASTA = path.dirname(fileURLToPath(import.meta.url));

if (!DATABASE_URL) {
  console.error("DATABASE_URL não definida");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 8 });
pool.on("error", (e) => console.error("pool:", e.message));

// chama uma função do banco e devolve o valor que ela retorna
async function rpc(nome, ...args) {
  const marcadores = args.map((_, i) => "$" + (i + 1)).join(", ");
  const { rows } = await pool.query(`select ${nome}(${marcadores}) as r`, args);
  return rows[0]?.r;
}

// ---------- migrações: os arquivos de sql/ em ordem, uma vez cada ----------

async function migrar() {
  await pool.query(`create table if not exists migracoes (
    nome text primary key, aplicada_em timestamptz not null default now())`);
  const pasta = path.join(PASTA, "sql");
  const arquivos = fs.readdirSync(pasta).filter((f) => f.endsWith(".sql")).sort();
  for (const arquivo of arquivos) {
    const { rowCount } = await pool.query("select 1 from migracoes where nome = $1", [arquivo]);
    if (rowCount) continue;
    const sql = fs.readFileSync(path.join(pasta, arquivo), "utf8");
    const cliente = await pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query(sql);
      await cliente.query("insert into migracoes (nome) values ($1)", [arquivo]);
      await cliente.query("commit");
      console.log("migração aplicada:", arquivo);
    } catch (e) {
      await cliente.query("rollback");
      throw new Error(`migração ${arquivo} falhou: ${e.message}`);
    } finally {
      cliente.release();
    }
  }
}

// ---------- configuração guardada no banco ----------

const cache = new Map();

async function ajuste(chave, padrao = "") {
  const guardado = cache.get(chave);
  if (guardado && guardado.ate > Date.now()) return guardado.valor;
  const { rows } = await pool.query("select valor from configuracao where chave = $1", [chave]);
  const valor = rows[0]?.valor ?? padrao;
  cache.set(chave, { valor, ate: Date.now() + 60_000 });
  return valor;
}

// Enquanto a lista de endereços estiver vazia, responde a qualquer origem —
// assim o app não quebra antes de o endereço ser cadastrado.
async function cors(req) {
  const permitidas = (await ajuste("origens_permitidas")).split(",").map((o) => o.trim()).filter(Boolean);
  const origem = req.headers.origin ?? "";
  const liberado = permitidas.length === 0 ? "*" : permitidas.includes(origem) ? origem : permitidas[0];
  return {
    "Access-Control-Allow-Origin": liberado,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    ...(permitidas.length ? { Vary: "Origin" } : {}),
  };
}

// Anota de que endereço o app chama, para poder restringir o CORS a ele
// depois sem ninguém ter de descobrir a URL na mão. Guarda no máximo 5.
const origensAnotadas = new Set();

async function anotarOrigem(req) {
  const origem = req.headers.origin ?? "";
  if (!origem.startsWith("https://") || origensAnotadas.has(origem)) return;
  origensAnotadas.add(origem);
  const vistas = (await ajuste("origens_vistas")).split(",").filter(Boolean);
  if (vistas.includes(origem)) return;
  const nova = [...vistas, origem].slice(-5).join(",");
  await pool.query(
    `insert into configuracao (chave, valor) values ('origens_vistas', $1)
     on conflict (chave) do update set valor = excluded.valor, atualizado_em = now()`, [nova]);
  cache.delete("origens_vistas");
}

// ---------- identificação de quem chama ----------

// Guarda um resumo do endereço de rede, não o endereço em si: serve para
// contar tentativas sem manter registro de onde cada pessoa acessou.
function origemResumida(req) {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
  if (!ip) return "";
  return crypto.createHash("sha256").update("nosso-casamento:" + ip).digest("hex").slice(0, 32);
}

async function membros(casal) {
  const lista = await rpc("membros_do_casal", casal);
  return Array.isArray(lista) ? lista : [];
}

// quem do casal ainda está sem e-mail de recuperação (o par pode cadastrar)
async function semEmail(casal) {
  const lista = await rpc("usuarios_sem_email", casal);
  return Array.isArray(lista) ? lista : [];
}

// ---------- Turnstile e e-mail ----------

async function turnstileOk(token, ip) {
  if (!TURNSTILE_SECRET_KEY) return true;
  if (!token || typeof token !== "string") return false;
  try {
    const corpo = new URLSearchParams({ secret: TURNSTILE_SECRET_KEY, response: token.slice(0, 4096) });
    if (ip) corpo.set("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: corpo });
    const j = await r.json();
    return j.success === true;
  } catch (e) {
    console.error("turnstile:", e.message);
    return false;
  }
}

function ipDe(req) {
  return String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
}

const escaparHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function enviarEmail(para, assunto, html, texto) {
  if (!BREVO_API_KEY || !MAIL_FROM) throw Object.assign(new Error("envio de e-mail não configurado"), { status: 503 });
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": BREVO_API_KEY, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      sender: { name: MAIL_FROM_NAME, email: MAIL_FROM },
      to: [{ email: para }],
      subject: assunto,
      htmlContent: html,
      textContent: texto,
    }),
  });
  if (!r.ok) {
    const detalhe = await r.text().catch(() => "");
    throw Object.assign(new Error("Brevo " + r.status + ": " + detalhe.slice(0, 200)), { status: 502 });
  }
}

function emailRecuperacao(usuario, link) {
  const u = escaparHtml(usuario);
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f7f2e9;font-family:Georgia,'Times New Roman',serif;color:#2f3a2a">
  <div style="max-width:480px;margin:0 auto;padding:36px 20px">
    <div style="background:#fffdf8;border:1px solid rgba(179,137,46,.25);border-radius:20px;padding:30px 26px;text-align:center">
      <div style="font-size:30px;line-height:1">💍</div>
      <h1 style="font-weight:500;font-size:22px;margin:12px 0 6px">Nosso Casamento</h1>
      <p style="font-family:'Segoe UI',Tahoma,sans-serif;color:#5d6653;font-size:15px;line-height:1.5;margin:0 0 20px">
        Olá, <b>${u}</b>. Recebemos um pedido para criar uma senha nova. O link vale por <b>1 hora</b> e só funciona uma vez.
      </p>
      <a href="${link}" style="display:inline-block;background:#2f3a2a;color:#f7f2e9;text-decoration:none;font-family:'Segoe UI',Tahoma,sans-serif;font-weight:700;padding:14px 26px;border-radius:999px">Criar senha nova</a>
      <p style="font-family:'Segoe UI',Tahoma,sans-serif;color:#8b917f;font-size:12px;line-height:1.5;margin:22px 0 0">
        Se não foi você, ignore este e-mail: a senha continua a mesma.<br>Se o botão não abrir, copie o endereço:<br><span style="word-break:break-all">${link}</span>
      </p>
    </div>
  </div></body></html>`;
  const texto = `Olá, ${usuario}. Recebemos um pedido para criar uma senha nova no Nosso Casamento.\nO link vale por 1 hora e só funciona uma vez:\n${link}\n\nSe não foi você, ignore este e-mail.`;
  return { html, texto };
}

// Aceita o bilhete assinado; e, durante a transição, o código do casal antigo.
async function sessao(corpo) {
  const token = String(corpo.token ?? "");
  if (token) {
    const r = await rpc("validar_token", token);
    if (r?.erro) {
      return {
        erro: r.erro === "sessao_expirada" ? "sua sessão expirou; entre de novo" : "sessão inválida; entre de novo",
        status: 401,
      };
    }
    const saida = { casal: String(r.casal), usuario: String(r.usuario) };
    if (r.renovar) {
      const novo = await rpc("emitir_token", saida.casal, saida.usuario);
      if (novo) saida.token = String(novo);
    }
    return saida;
  }
  const casal = String(corpo.casal ?? "");
  if (UUID_RE.test(casal)) {
    const ate = await ajuste("legado_ate");
    if (ate && new Date(ate) > new Date()) {
      const { rowCount } = await pool.query("select 1 from casamentos where id = $1", [casal]);
      if (rowCount) return { casal, usuario: "" };
    }
  }
  return { erro: "entre de novo para continuar", status: 401 };
}

// ---------- tempo real (Server-Sent Events) ----------

// Cada aparelho abre GET /api/eventos com um bilhete curto (2 minutos),
// assinado com o mesmo segredo das sessões, para o bilhete de 30 dias
// nunca aparecer numa URL. O aviso não leva dado nenhum — só "mudou" — e
// o app busca pela API. Entre réplicas e reinícios, o Postgres faz a ponte
// com LISTEN/NOTIFY.
let segredo = "";
const b64url = (b) => Buffer.from(b).toString("base64url");

async function carregarSegredo() {
  segredo = String(await rpc("segredo_sessao"));
}

function bilheteEventos(casal) {
  const conteudo = b64url(JSON.stringify({ c: casal, e: Math.floor(Date.now() / 1000) + 120 }));
  const assinatura = b64url(crypto.createHmac("sha256", segredo).update(conteudo).digest());
  return conteudo + "." + assinatura;
}

function casalDoBilhete(bilhete) {
  const partes = String(bilhete ?? "").split(".");
  if (partes.length !== 2 || !segredo) return null;
  const esperada = b64url(crypto.createHmac("sha256", segredo).update(partes[0]).digest());
  const a = Buffer.from(esperada), b = Buffer.from(partes[1]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const dados = JSON.parse(Buffer.from(partes[0], "base64url").toString("utf8"));
    if (!UUID_RE.test(dados.c) || dados.e < Math.floor(Date.now() / 1000)) return null;
    return dados.c;
  } catch {
    return null;
  }
}

const ouvintes = new Map(); // casal → Set de respostas abertas

function avisarMudanca(casal, atualizadoEm) {
  return pool.query("select pg_notify('mudou', $1)", [JSON.stringify({ casal, atualizado_em: atualizadoEm })])
    .catch((e) => console.error("notify:", e.message));
}

function entregar(casal, dados) {
  const conjunto = ouvintes.get(casal);
  if (!conjunto) return;
  for (const res of conjunto) {
    try { res.write(`event: mudou\ndata: ${JSON.stringify(dados)}\n\n`); } catch {}
  }
}

async function escutarBanco() {
  const cliente = new pg.Client({ connectionString: DATABASE_URL });
  cliente.on("notification", (m) => {
    try {
      const dados = JSON.parse(m.payload || "{}");
      if (dados.casal) entregar(dados.casal, { atualizado_em: dados.atualizado_em });
    } catch {}
  });
  cliente.on("error", (e) => {
    console.error("escuta caiu:", e.message);
    cliente.end().catch(() => {});
    setTimeout(escutarBanco, 2000);
  });
  await cliente.connect();
  await cliente.query("listen mudou");
}

function abrirEventos(req, res, CORS) {
  const url = new URL(req.url, "http://x");
  const casal = casalDoBilhete(url.searchParams.get("bilhete"));
  if (!casal) {
    res.writeHead(401, { ...CORS, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ erro: "bilhete inválido" }));
    return;
  }
  res.writeHead(200, {
    ...CORS,
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 3000\n\n: ola\n\n");
  if (!ouvintes.has(casal)) ouvintes.set(casal, new Set());
  ouvintes.get(casal).add(res);
  // batimento a cada 25 s mantém a conexão viva atrás dos proxies
  const batimento = setInterval(() => { try { res.write(": ping\n\n"); } catch {} }, 25_000);
  req.on("close", () => {
    clearInterval(batimento);
    const conjunto = ouvintes.get(casal);
    if (conjunto) { conjunto.delete(res); if (!conjunto.size) ouvintes.delete(casal); }
  });
}

// ---------- carga dos dados vindos do Supabase ----------

// Uma vez só, na mudança de hospedagem. Grava linha por linha, por id;
// quando a linha já existe, a mais recente (atualizado_em) vence — então
// pode ser repetida sem risco. Os triggers ficam desligados durante a carga
// para os carimbos de data virem iguais aos originais.
const ORDEM_IMPORTACAO = [
  ["casamentos", "id"], ["usuarios", "id"], ["convite", "casal_id"], ["convidados", "id"],
  ["checklist", "id"], ["padrinhos", "id"], ["fornecedores", "id"], ["presentes", "id"],
  ["notas", "id"], ["historico", "id"], ["configuracao", "chave"],
];

async function importar(tabelas) {
  const cliente = await pool.connect();
  const resultado = {};
  try {
    await cliente.query("begin");
    await cliente.query("set local session_replication_role = replica");
    for (const [tabela, pk] of ORDEM_IMPORTACAO) {
      const linhas = Array.isArray(tabelas[tabela]) ? tabelas[tabela] : [];
      if (!linhas.length) { resultado[tabela] = 0; continue; }
      const { rows: cols } = await cliente.query(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1", [tabela]);
      const validas = new Set(cols.map((c) => c.column_name));
      const colunas = Object.keys(linhas[0]).filter((c) => validas.has(c) && /^[a-z_]+$/.test(c));
      if (!colunas.includes(pk)) throw new Error(`${tabela}: sem a chave ${pk}`);
      const temCarimbo = colunas.includes("atualizado_em");
      // configuracao vem inteira da origem (inclusive o segredo das sessões,
      // que o arranque deste servidor pode já ter criado com outro valor)
      const atualizacao = tabela === "historico"
        ? "do nothing"
        : `do update set ${colunas.filter((c) => c !== pk).map((c) => `${c} = excluded.${c}`).join(", ")}` +
          (temCarimbo && tabela !== "configuracao" ? ` where ${tabela}.atualizado_em <= excluded.atualizado_em` : "");
      let gravadas = 0;
      for (const linha of linhas) {
        const valores = colunas.map((c) => {
          const v = linha[c];
          return v !== null && typeof v === "object" ? JSON.stringify(v) : v;
        });
        const marcadores = colunas.map((_, i) => "$" + (i + 1)).join(", ");
        const r = await cliente.query(
          `insert into ${tabela} (${colunas.join(", ")}) values (${marcadores}) on conflict (${pk}) ${atualizacao}`, valores);
        gravadas += r.rowCount;
      }
      resultado[tabela] = gravadas;
    }
    // a cópia de segurança em casamentos.estado é refeita a partir das tabelas
    await cliente.query("update casamentos set estado = (ler_estado(id))->'estado'");
    for (const seq of ["historico_id_seq", "acessos_convite_id_seq", "tentativas_login_id_seq"]) {
      const tabela = seq.replace("_id_seq", "");
      await cliente.query(`select setval('${seq}', greatest((select coalesce(max(id), 0) from ${tabela}), 1))`);
    }
    await cliente.query("commit");
    cache.clear();
    await carregarSegredo();
    return resultado;
  } catch (e) {
    await cliente.query("rollback");
    throw e;
  } finally {
    cliente.release();
  }
}

// ---------- rotas ----------

function lerCorpo(req, limite) {
  return new Promise((resolver, rejeitar) => {
    let tamanho = 0;
    const partes = [];
    req.on("data", (p) => {
      tamanho += p.length;
      if (tamanho > limite) { rejeitar(Object.assign(new Error("envio grande demais"), { status: 413 })); req.destroy(); return; }
      partes.push(p);
    });
    req.on("end", () => resolver(Buffer.concat(partes).toString("utf8")));
    req.on("error", rejeitar);
  });
}

async function tratar(req, res) {
  const inicio = Date.now();
  const CORS = await cors(req);
  const url = new URL(req.url, "http://x");
  const json = (dados, status = 200) => {
    res.writeHead(status, { ...CORS, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(dados));
    console.log(`${req.method} ${url.pathname} ${status} ${Date.now() - inicio}ms`);
  };

  if (req.method === "OPTIONS") { res.writeHead(204, CORS); res.end(); return; }

  if (req.method === "GET" && url.pathname === "/api/eventos") {
    abrirEventos(req, res, CORS);
    return;
  }

  if (req.method !== "POST") {
    // diagnóstico sem segredo: diz o que está configurado, nunca o valor
    return json({
      app: "Nosso Casamento",
      status: "ok",
      aviso: "Esta é a API de sincronização; o aplicativo fica no endereço publicado.",
      turnstile: Boolean(TURNSTILE_SECRET_KEY),
      email: Boolean(BREVO_API_KEY && MAIL_FROM),
    });
  }

  if (url.pathname === "/admin/importar") {
    if (!ADMIN_TOKEN || req.headers["x-admin-token"] !== ADMIN_TOKEN) return json({ erro: "não autorizado" }, 401);
    let corpo;
    try { corpo = JSON.parse(await lerCorpo(req, IMPORTACAO_MAX_BYTES)); } catch (e) { return json({ erro: e.message }, e.status || 400); }
    try {
      return json({ ok: true, gravadas: await importar(corpo.tabelas || {}) });
    } catch (e) {
      console.error("importação:", e.message);
      return json({ erro: "falha na importação: " + e.message }, 500);
    }
  }

  if (url.pathname !== "/api") return json({ erro: "não encontrado" }, 404);

  let corpo;
  try {
    // o cliente envia como text/plain para evitar preflight; ainda é JSON
    corpo = JSON.parse(await lerCorpo(req, CORPO_MAX_BYTES));
    if (!corpo || typeof corpo !== "object") throw new Error();
  } catch (e) {
    return json({ erro: e.status === 413 ? "envio grande demais" : "JSON inválido" }, e.status || 400);
  }

  anotarOrigem(req).catch(() => {});

  const op = corpo.op;
  const usuario = String(corpo.usuario ?? "").trim();
  const senha = String(corpo.senha ?? "");

  try {
    if (op === "login") {
      if (!usuario || !senha) return json({ erro: "informe usuário e senha" }, 400);
      if (!(await turnstileOk(corpo.turnstile, ipDe(req)))) return json({ erro: "confirme que você não é um robô" }, 403);
      const r = await rpc("login_usuario", usuario, senha, origemResumida(req));
      if (r?.erro === "muitas_tentativas") {
        const min = Math.ceil(Number(r.espera ?? 0) / 60);
        return json({ erro: `muitas tentativas; espere ${min} minuto${min === 1 ? "" : "s"}`, espera: r.espera }, 429);
      }
      if (r?.erro) return json({ erro: "usuário ou senha incorretos" }, 401);
      const conta = await rpc("minha_conta", String(r.usuario));
      return json({ ...r, email: conta?.email || "", membros: await membros(String(r.casal)), semEmail: await semEmail(String(r.casal)) });
    }

    if (op === "criar_conta") {
      const casalRaw = corpo.casal ? String(corpo.casal).trim() : null;
      const email = String(corpo.email ?? "").trim().slice(0, 120);
      if (!usuario || !senha) return json({ erro: "informe usuário e senha" }, 400);
      if (casalRaw && !UUID_RE.test(casalRaw)) return json({ erro: "código do casal inválido" }, 400);
      if (!(await turnstileOk(corpo.turnstile, ipDe(req)))) return json({ erro: "confirme que você não é um robô" }, 403);
      let casal;
      try {
        casal = await rpc("criar_conta", usuario, senha, casalRaw, email);
      } catch (e) {
        const m = e.message || "";
        if (m.includes("usuario_existe")) return json({ erro: "esse usuário já existe" }, 409);
        if (m.includes("email_existe")) return json({ erro: "esse e-mail já está em outra conta" }, 409);
        if (m.includes("email_invalido")) return json({ erro: "e-mail inválido" }, 400);
        if (m.includes("usuario_curto")) return json({ erro: "o usuário precisa ter ao menos 3 letras" }, 400);
        if (m.includes("senha_curta")) return json({ erro: "a senha precisa ter ao menos 8 caracteres" }, 400);
        if (m.includes("casal_invalido")) return json({ erro: "código do casal não encontrado" }, 404);
        throw e;
      }
      // já entra logado
      const entrada = await rpc("login_usuario", usuario, senha, origemResumida(req));
      return json({ casal, ...(entrada || {}) });
    }

    if (op === "juntar") {
      const alvo = String(corpo.casal ?? "").trim();
      if (!usuario || !senha) return json({ erro: "informe usuário e senha" }, 400);
      if (!UUID_RE.test(alvo)) return json({ erro: "código do casal inválido" }, 400);
      const r = await rpc("juntar_ao_casal", usuario, senha, alvo, origemResumida(req));
      if (r?.erro === "muitas_tentativas") return json({ erro: "muitas tentativas; espere alguns minutos" }, 429);
      if (r?.erro === "casal_invalido") return json({ erro: "código do casal não encontrado" }, 404);
      if (r?.erro) return json({ erro: "senha incorreta" }, 401);
      return json({ ...r, membros: await membros(String(r.casal)), semEmail: await semEmail(String(r.casal)) });
    }

    if (op === "trocar_senha") {
      const nova = String(corpo.nova ?? "");
      if (!usuario || !senha || !nova) return json({ erro: "preencha todos os campos" }, 400);
      const r = await rpc("trocar_senha", usuario, senha, nova, origemResumida(req));
      if (r?.erro === "senha_curta") return json({ erro: "a senha nova precisa ter ao menos 8 caracteres" }, 400);
      if (r?.erro === "muitas_tentativas") return json({ erro: "muitas tentativas; espere alguns minutos" }, 429);
      if (r?.erro) return json({ erro: "senha atual incorreta" }, 401);
      return json(r);
    }

    // ---------- recuperação de senha (sem sessão) ----------

    if (op === "pedir_recuperacao") {
      const ident = String(corpo.identificacao ?? "").trim().slice(0, 120);
      if (!ident) return json({ erro: "informe seu usuário ou e-mail" }, 400);
      if (!(await turnstileOk(corpo.turnstile, ipDe(req)))) return json({ erro: "confirme que você não é um robô" }, 403);
      const r = await rpc("pedir_recuperacao", ident, origemResumida(req));
      if (r?.erro === "muitas_tentativas") return json({ erro: "muitos pedidos; tente de novo em uma hora" }, 429);
      // sem conta ou sem e-mail: a resposta é a mesma, para não revelar nada
      if (!r?.token) return json({ ok: true });
      const link = `${APP_URL}/#recuperar=${r.token}`;
      if (MAIL_DEBUG) return json({ ok: true, linkDebug: link });
      try {
        const { html, texto } = emailRecuperacao(r.usuario, link);
        await enviarEmail(r.email, "Criar senha nova — Nosso Casamento", html, texto);
      } catch (e) {
        console.error("e-mail de recuperação:", e.message);
        return json({ erro: e.status === 503 ? "o envio de e-mail ainda não está configurado" : "não foi possível enviar o e-mail agora" }, e.status || 502);
      }
      return json({ ok: true });
    }

    if (op === "redefinir_senha") {
      const tokenRec = String(corpo.codigo ?? "").trim();
      const nova = String(corpo.nova ?? "");
      if (!(await turnstileOk(corpo.turnstile, ipDe(req)))) return json({ erro: "confirme que você não é um robô" }, 403);
      const r = await rpc("redefinir_senha", tokenRec, nova);
      if (r?.erro === "senha_curta") return json({ erro: "a senha precisa ter ao menos 8 caracteres" }, 400);
      if (r?.erro) return json({ erro: "este link não vale mais; peça outro" }, 410);
      return json({ ok: true, usuario: r.usuario });
    }

    // ---------- página do convite ----------
    //
    // Únicas operações que respondem sem sessão. Cada uma devolve o mínimo:
    // nada de telefone, nada de lista inteira, e o código do casal não sai
    // daqui — a página é identificada por um apelido público.
    if (typeof op === "string" && op.startsWith("convite_")) {
      const origem = origemResumida(req);
      const liberado = await rpc("limite_convite", origem);
      if (liberado === false) return json({ erro: "muitos acessos; tente de novo em alguns minutos" }, 429);

      if (op === "convite_info") {
        const r = await rpc("convite_info", String(corpo.slug ?? "").slice(0, 80));
        if (!r) return json({ erro: "convite não encontrado" }, 404);
        return json(r);
      }
      if (op === "convite_convidado") {
        const r = await rpc("convite_convidado", String(corpo.codigo ?? "").slice(0, 20));
        if (!r) return json({ erro: "convite não encontrado" }, 404);
        return json(r);
      }
      if (op === "convite_buscar") {
        const r = await rpc("convite_buscar", String(corpo.slug ?? "").slice(0, 80), String(corpo.termo ?? "").slice(0, 60), origem);
        if (r && r.erro === "termo_curto") return json({ erro: "digite ao menos 3 letras do nome" }, 400);
        return json({ achados: r });
      }
      if (op === "convite_confirmar") {
        const r = await rpc("convite_confirmar",
          String(corpo.codigo ?? "").slice(0, 20), corpo.vai === true, Number(corpo.pessoas) || 1, String(corpo.recado ?? "").slice(0, 500));
        if (!r || r.erro) return json({ erro: "convite não encontrado" }, 404);
        // o id do casal serve só para avisar os noivos; não vai ao convidado
        const { casal_id, ...publico } = r;
        if (typeof casal_id === "string") avisarMudanca(casal_id, new Date().toISOString());
        return json(publico);
      }
      return json({ erro: "operação desconhecida" }, 400);
    }

    // daqui para baixo, tudo exige sessão
    const sess = await sessao(corpo);
    if (sess.erro) return json({ erro: sess.erro }, sess.status);
    const renovado = sess.token ? { token: sess.token } : {};

    if (op === "membros") return json({ membros: await membros(sess.casal), semEmail: await semEmail(sess.casal), ...renovado });

    // o par cadastra o e-mail de recuperação de quem ainda não tem (uma vez);
    // trocar um e-mail que já existe é só pela própria conta (definir_email)
    if (op === "definir_email_do_par") {
      if (!sess.usuario) return json({ erro: "entre de novo para continuar" }, 401);
      const alvo = String(corpo.alvo ?? "").trim().slice(0, 80);
      const r = await rpc("definir_email_do_par", sess.usuario, alvo, String(corpo.email ?? "").trim().slice(0, 120));
      if (r?.erro === "email_invalido") return json({ erro: "e-mail inválido" }, 400);
      if (r?.erro === "email_existe") return json({ erro: "esse e-mail já está em outra conta" }, 409);
      if (r?.erro === "ja_tem_email") return json({ erro: "essa conta já tem e-mail; só o dono dela pode trocar" }, 409);
      if (r?.erro) return json({ erro: "esse usuário não está neste casamento" }, 404);
      return json({ ok: true, usuario: r.usuario, email: r.email, ...renovado });
    }

    if (op === "minha_conta") {
      const conta = sess.usuario ? await rpc("minha_conta", sess.usuario) : null;
      return json({ usuario: sess.usuario, email: conta?.email || "", ...renovado });
    }

    if (op === "definir_email") {
      if (!sess.usuario) return json({ erro: "entre de novo para continuar" }, 401);
      const r = await rpc("definir_email", sess.usuario, String(corpo.email ?? "").trim().slice(0, 120));
      if (r?.erro === "email_invalido") return json({ erro: "e-mail inválido" }, 400);
      if (r?.erro === "email_existe") return json({ erro: "esse e-mail já está em outra conta" }, 409);
      if (r?.erro) return json({ erro: "não foi possível salvar" }, 400);
      return json({ ok: true, email: r.email, ...renovado });
    }

    if (op === "sair_de_todos") {
      await rpc("revogar_sessoes", sess.casal);
      return json({ ok: true });
    }

    // foto da página do convite, em alta: fica fora do estado sincronizado
    if (op === "foto_convite") {
      const foto = typeof corpo.foto === "string" ? corpo.foto : "";
      const r = await rpc("definir_foto_convite", sess.casal, foto);
      if (r?.erro === "foto_invalida") return json({ erro: "a foto não serve (formato ou tamanho)" }, 400);
      return json({ ok: true, tamanho: r?.tamanho ?? 0, ...renovado });
    }

    if (op === "bilhete_eventos") return json({ bilhete: bilheteEventos(sess.casal), ...renovado });

    if (op === "estado") {
      const r = await rpc("ler_estado", sess.casal);
      if (!r) return json({ erro: "código não encontrado" }, 404);
      return json({ ...r, ...renovado });
    }

    if (op === "salvar") {
      // Versões antigas do app mandavam o cadastro inteiro guardado no celular
      // ao abrir, e a cópia velha passava por cima do que o outro aparelho
      // tinha mudado. Elas continuam lendo, mas não gravam mais.
      const versao = parseInt(String(corpo.versao ?? ""), 10) || 0;
      const minima = parseInt(await ajuste("versao_minima_gravacao", "30"), 10) || 0;
      if (versao < minima) return json({ erro: "esta versão do app não grava mais; atualize para continuar", atualizar: true }, 426);

      const estado = corpo.estado;
      if (typeof estado !== "object" || estado === null) return json({ erro: "estado inválido" }, 400);
      if (JSON.stringify(estado).length > ESTADO_MAX_BYTES) return json({ erro: "estado grande demais" }, 413);
      let r;
      try {
        r = await rpc("salvar_estado", sess.casal, JSON.stringify(estado));
      } catch (e) {
        if ((e.message || "").includes("casal_invalido")) return json({ erro: "código não encontrado" }, 404);
        throw e;
      }
      avisarMudanca(sess.casal, r?.atualizado_em);
      return json({ ok: true, ...r, ...renovado });
    }

    return json({ erro: "operação desconhecida" }, 400);
  } catch (e) {
    console.error(`erro em ${op}:`, e.message);
    return json({ erro: "falha no servidor" }, 500);
  }
}

// ---------- arranque ----------

async function arrancar() {
  for (let tentativa = 1; ; tentativa++) {
    try {
      await migrar();
      await carregarSegredo();
      break;
    } catch (e) {
      if (tentativa >= 20) throw e;
      console.error(`banco ainda não respondeu (${tentativa}):`, e.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  await escutarBanco();
  const servidor = http.createServer((req, res) => {
    tratar(req, res).catch((e) => {
      console.error("erro inesperado:", e);
      try { res.writeHead(500, { "Content-Type": "application/json" }); res.end('{"erro":"falha no servidor"}'); } catch {}
    });
  });
  servidor.keepAliveTimeout = 65_000;
  servidor.listen(PORTA, "0.0.0.0", () => console.log(`API no ar na porta ${PORTA}`));
  const encerrar = () => {
    console.log("encerrando…");
    for (const conjunto of ouvintes.values()) for (const res of conjunto) { try { res.end(); } catch {} }
    servidor.close(() => pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", encerrar);
  process.on("SIGINT", encerrar);
}

arrancar().catch((e) => {
  console.error("não foi possível iniciar:", e.message);
  process.exit(1);
});

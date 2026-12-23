/* ============================================================
   Convite — página pública para os convidados
   Conversa só com as operações "convite_*" da API, que respondem
   sem sessão. Nada aqui dá acesso ao aplicativo dos noivos.
   ============================================================ */

(() => {
  "use strict";

  const API_URL = "https://api-production-43ecdcb3.up.railway.app/api";
  // apelido público do casamento; o código do casal nunca aparece por aqui
  const APELIDO = "rayane-e-lucas";

  const $ = (s) => document.querySelector(s);

  let convite = null;   // dados da página
  let convidado = null; // família identificada
  let vaiComparecer = null;
  let pessoas = 1;
  let monogramaCasal = ""; // iniciais do casal, só para o cunho do lacre

  async function api(corpo) {
    // text/plain evita o pedido de permissão prévia do navegador
    const resp = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify(corpo),
    });
    let dados = null;
    try { dados = await resp.json(); } catch {}
    if (!resp.ok) {
      const erro = new Error((dados && dados.erro) || "HTTP " + resp.status);
      erro.aviso = dados && dados.erro;
      erro.status = resp.status;
      throw erro;
    }
    return dados;
  }

  let avisoTimer;
  function aviso(texto) {
    const el = $("#aviso");
    el.textContent = texto;
    el.classList.add("mostra");
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => el.classList.remove("mostra"), 2600);
  }

  const escapar = (t) => {
    const d = document.createElement("div");
    d.textContent = t;
    return d.innerHTML;
  };

  /* ---------- data e contagem ---------- */

  const dataDoCasamento = () => (convite && convite.data ? new Date(convite.data) : null);

  function porExtenso(d) {
    return d.toLocaleDateString("pt-BR", {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    });
  }

  // troca o número só quando muda; dias, horas e minutos pulsam ao mudar
  function mostrarNumero(id, valor, pulsar) {
    const el = $(id);
    if (el.textContent === valor) return;
    el.textContent = valor;
    if (!pulsar) return;
    el.classList.remove("pulsa");
    void el.offsetWidth; // reinicia a animação
    el.classList.add("pulsa");
  }

  function atualizarContagem() {
    const alvo = dataDoCasamento();
    if (!alvo || isNaN(alvo)) return;
    let resta = alvo - new Date();
    if (resta <= 0) {
      $("#contagem").hidden = true;
      return;
    }
    const dias = Math.floor(resta / 864e5);
    resta -= dias * 864e5;
    const horas = Math.floor(resta / 36e5);
    resta -= horas * 36e5;
    const min = Math.floor(resta / 6e4);
    resta -= min * 6e4;
    const seg = Math.floor(resta / 1e3);
    mostrarNumero("#cd-dias", String(dias), true);
    mostrarNumero("#cd-horas", String(horas).padStart(2, "0"), true);
    mostrarNumero("#cd-min", String(min).padStart(2, "0"), true);
    mostrarNumero("#cd-seg", String(seg).padStart(2, "0"), false);
    $("#contagem").hidden = false;
  }

  /* ---------- chave Pix ---------- */

  function cpfValido(d) {
    if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
    const digito = (n) => {
      let soma = 0;
      for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
      const resto = (soma * 10) % 11;
      return resto === 10 ? 0 : resto;
    };
    return digito(9) === Number(d[9]) && digito(10) === Number(d[10]);
  }

  // Mostra a chave do jeito que a pessoa reconhece: CPF com pontos e traço,
  // CNPJ com barra, telefone com DDD. E-mail e chave aleatória ficam como
  // estão. Devolve { tipo, texto }.
  function formatarPix(chave) {
    const c = String(chave || "").trim();
    if (!c) return { tipo: "", texto: "" };
    if (c.includes("@")) return { tipo: "E-mail", texto: c };
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) return { tipo: "Chave aleatória", texto: c };
    // só vale formatar o que é número (com ou sem pontuação já digitada)
    if (/[^\d\s().+\-\/]/.test(c)) return { tipo: "Chave Pix", texto: c };
    const d = c.replace(/\D/g, "");
    if (d.length === 14) return { tipo: "CNPJ", texto: `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` };
    if (d.length === 13 && d.startsWith("55")) return { tipo: "Celular", texto: `+55 (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}` };
    if (d.length === 12 && d.startsWith("55")) return { tipo: "Telefone", texto: `+55 (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}` };
    if (d.length === 11 && cpfValido(d)) return { tipo: "CPF", texto: `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` };
    if (d.length === 11) return { tipo: "Celular", texto: `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` };
    if (d.length === 10) return { tipo: "Telefone", texto: `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` };
    return { tipo: "Chave Pix", texto: c };
  }
  let pixFormatado = { tipo: "", texto: "" };

  // Arquivo de calendário gerado aqui mesmo, sem servidor: funciona no
  // iPhone e no Android, e entra na agenda com lembrete do próprio celular.
  function montarAgenda() {
    const alvo = dataDoCasamento();
    const botao = $("#btn-agenda");
    if (!alvo || isNaN(alvo)) {
      botao.hidden = true;
      return;
    }
    const carimbo = (d) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
    const fim = new Date(alvo.getTime() + 5 * 36e5);
    const titulo = `Casamento de ${convite.noiva} e ${convite.noivo}`;
    const onde = [convite.local, convite.endereco].filter(Boolean).join(" - ");
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nosso Casamento//PT-BR",
      "BEGIN:VEVENT",
      "UID:" + APELIDO + "@nossocasamento",
      "DTSTAMP:" + carimbo(new Date()),
      "DTSTART:" + carimbo(alvo),
      "DTEND:" + carimbo(fim),
      "SUMMARY:" + titulo,
      onde ? "LOCATION:" + onde : "",
      "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY",
      "DESCRIPTION:" + titulo, "END:VALARM",
      "END:VEVENT", "END:VCALENDAR",
    ].filter(Boolean).join("\r\n");
    botao.href = "data:text/calendar;charset=utf-8," + encodeURIComponent(ics);
    botao.hidden = false;
  }

  /* ---------- montagem da página ---------- */

  function montar(paraNome) {
    const nomes = [convite.noiva, convite.noivo].filter(Boolean).join(" & ");
    const capaNomes = $("#capa-nomes");
    if (convite.titulo) {
      capaNomes.textContent = convite.titulo;
    } else if (convite.noiva && convite.noivo) {
      // os dois nomes um sobre o outro, com o "&" em dourado no meio
      capaNomes.innerHTML =
        `<span class="nome">${escapar(convite.noiva)}</span>` +
        `<span class="e">&amp;</span>` +
        `<span class="nome">${escapar(convite.noivo)}</span>`;
    } else {
      capaNomes.textContent = nomes || "Nosso Casamento";
    }
    $("#rodape-nomes").textContent = nomes;
    const dataRodape = dataDoCasamento();
    $("#rodape-fina").textContent = dataRodape && !isNaN(dataRodape)
      ? `${String(dataRodape.getDate()).padStart(2, "0")} · ${String(dataRodape.getMonth() + 1).padStart(2, "0")} · ${dataRodape.getFullYear()}`
      : "";
    const iniciais = [convite.noiva, convite.noivo].filter(Boolean).map((n) => n.trim()[0].toUpperCase());
    monogramaCasal = iniciais.length === 2 ? `${iniciais[0]}&${iniciais[1]}` : "";
    document.title = (nomes || "Nosso Casamento") + " — Convite";

    if (convite.foto) {
      $("#capa-img").src = convite.foto;
      $("#capa-img").alt = "Foto de " + nomes;
      $("#foto-cheia-img").src = convite.foto;
      $("#foto-cheia-img").alt = "Foto de " + nomes;
      $("#capa-foto").hidden = false;
      $("#fecho-img").src = convite.foto;
      $("#foto-fecho").hidden = false;
    }

    const alvo = dataDoCasamento();
    if (alvo && !isNaN(alvo)) {
      // dia grande, mês em itálico e ano, como numa papelaria
      const semana = alvo.toLocaleDateString("pt-BR", { weekday: "long" });
      const mes = alvo.toLocaleDateString("pt-BR", { month: "long" });
      const hora = alvo.getMinutes() === 0
        ? `${alvo.getHours()}h`
        : alvo.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      $("#capa-data").innerHTML =
        `<span class="data-semana">${escapar(semana)}</span>` +
        `<span class="data-linha"><b>${alvo.getDate()}</b><i>${escapar(mes)}</i><em>${alvo.getFullYear()}</em></span>` +
        `<span class="data-hora">às ${escapar(hora)}</span>`;
      atualizarContagem();
      setInterval(atualizarContagem, 1000);
    }
    $("#capa-mensagem").textContent = convite.mensagem || "";

    if (convite.prazo) {
      const [a, m, d] = convite.prazo.split("-");
      $("#rsvp-prazo").textContent = `Por favor, confirme até ${d}/${m}/${a}`;
      $("#rsvp-prazo").hidden = false;
    }

    // local
    if (convite.local || convite.endereco) {
      $("#local-nome").textContent = convite.local || "";
      $("#local-endereco").textContent = convite.endereco || "";
      if (convite.mapa) {
        $("#btn-mapa").href = convite.mapa;
        $("#btn-mapa").hidden = false;
      }
      $("#secao-local").hidden = false;
    }
    montarAgenda();

    // presentes
    if (convite.presentesLink || convite.pixChave || convite.presentesTexto) {
      $("#presentes-texto").textContent = convite.presentesTexto || "";
      if (convite.presentesLink) {
        $("#btn-presentes").href = convite.presentesLink;
        $("#btn-presentes").hidden = false;
      }
      if (convite.pixChave) {
        pixFormatado = formatarPix(convite.pixChave);
        $("#pix-chave").innerHTML =
          (pixFormatado.tipo ? `<small>${escapar(pixFormatado.tipo)}</small>` : "") + escapar(pixFormatado.texto);
        $("#pix-nome").textContent = convite.pixNome ? "Em nome de " + convite.pixNome : "";
        $("#bloco-pix").hidden = false;
      }
      $("#secao-presentes").hidden = false;
    }

    // traje
    if (convite.traje) {
      $("#traje-texto").textContent = convite.traje;
      $("#secao-traje").hidden = false;
    }

    // atalhos da capa: só para as seções que existem
    $("#atalho-local").hidden = $("#secao-local").hidden;
    $("#atalho-presentes").hidden = $("#secao-presentes").hidden;

    $("#carregando").hidden = true;
    revelarSecoes();
    // na primeira abertura da aba, o convite chega fechado num envelope
    let jaAbriu = false;
    try { jaAbriu = sessionStorage.getItem("convite-aberto") === "1"; } catch {}
    if (jaAbriu) $("#pagina").hidden = false;
    else mostrarEnvelope(nomes, paraNome);
  }

  /* ---------- envelope ---------- */

  /* ---------- o lacre de cera, com relevo calculado ---------- */

  // Em vez de um desenho chapado, a cera ganha um mapa de altura (borda em
  // domo, centro cunhado, anel e monograma em relevo) e é iluminada ponto
  // a ponto por uma luz do alto à esquerda, com meio-tom, brilho pequeno,
  // grão fino e sombra projetada no papel. Roda uma vez, ao abrir.
  function desenharLacre(canvas, monograma) {
    const T = canvas.width;
    const cx = T / 2, cy = T / 2 - 6;
    const R = T * 0.34, Rc = R * 0.64;
    const raio = (a) => R * (1 + 0.075 * Math.sin(8 * a + 0.9) + 0.03 * Math.sin(3 * a + 2.4) + 0.018 * Math.sin(5 * a + 4.1) + 0.008 * Math.sin(17 * a + 1.3));
    const lim = (v, a, b) => Math.min(b, Math.max(a, v));
    const suave = (v) => v * v * (3 - 2 * v);

    // relevo do anel e das letras, desenhado num canvas auxiliar e lido como máscara
    const aux = document.createElement("canvas");
    aux.width = T; aux.height = T;
    const g = aux.getContext("2d");
    g.fillStyle = "#000";
    g.fillRect(0, 0, T, T);
    g.filter = "blur(2.5px)";
    g.strokeStyle = "#fff";
    g.lineWidth = T * 0.011;
    g.beginPath(); g.arc(cx, cy, Rc * 0.82, 0, Math.PI * 2); g.stroke();
    g.filter = "none";
    const relevo = g.getImageData(0, 0, T, T).data;
    // as letras, numa máscara própria: dão relevo e também recebem a cor da tinta
    g.fillStyle = "#000";
    g.fillRect(0, 0, T, T);
    g.filter = "blur(1.2px)";
    g.fillStyle = "#fff";
    // o monograma na caligráfica: cada sinal desenhado por si, com respiro
    // entre eles e o "&" menor que as iniciais. O corpo é calculado para a
    // tinta caber dentro do anel do cunho — nunca comprimir as letras.
    const partes = Array.from(monograma);
    const larguraMax = Rc * 0.82 * 2 * 0.9;
    const fonte = (tam) => `400 ${tam}px "Great Vibes", "Playfair Display", cursive`;
    let corpo = T * 0.27;
    const medir = () => {
      let total = 0;
      const medidas = partes.map((ch, k) => {
        g.font = fonte(ch === "&" ? corpo * 0.7 : corpo);
        const m = g.measureText(ch);
        const esq = m.actualBoundingBoxLeft, dir = m.actualBoundingBoxRight;
        total += esq + dir + (k ? corpo * 0.02 : 0);
        return { esq, dir, sobe: m.actualBoundingBoxAscent, desce: m.actualBoundingBoxDescent };
      });
      return { medidas, total };
    };
    let medida = medir();
    if (medida.total > larguraMax) { corpo *= larguraMax / medida.total; medida = medir(); }
    // as iniciais dividem a mesma linha de base; o "&" fica centrado na altura delas
    const iniciais = medida.medidas.filter((m, k) => partes[k] !== "&");
    const sobe = Math.max(...(iniciais.length ? iniciais : medida.medidas).map((m) => m.sobe));
    const desce = Math.max(...(iniciais.length ? iniciais : medida.medidas).map((m) => m.desce));
    const meio = cy + T * 0.012;
    const base = meio + (sobe - desce) / 2;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    let x = cx - medida.total / 2;
    partes.forEach((ch, k) => {
      const m = medida.medidas[k];
      g.font = fonte(ch === "&" ? corpo * 0.7 : corpo);
      const y = ch === "&" ? meio + (m.sobe - m.desce) / 2 : base;
      g.fillText(ch, x + m.esq, y);
      x += m.esq + m.dir + corpo * 0.02;
    });
    g.filter = "none";
    const letras = g.getImageData(0, 0, T, T).data;

    // mapa de altura (0 = papel, 1 = topo da cera) e máscara com antisserrilhado
    const H = new Float32Array(T * T);
    const M = new Float32Array(T * T);
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const i = y * T + x;
        const dx = x - cx, dy = y - cy;
        const d = Math.hypot(dx, dy);
        const Rb = raio(Math.atan2(dy, dx));
        const al = lim(0.5 - (d - Rb) / 1.5, 0, 1);
        M[i] = al;
        if (al <= 0) continue;
        let h;
        if (d > Rc) {
          // o aro: sobe em domo e desce de leve até a parede do cunho
          const t = (Rb - d) / (Rb - Rc);
          h = t < 0.45 ? Math.sin((t / 0.45) * Math.PI / 2) : 1 - 0.1 * ((t - 0.45) / 0.55);
        } else {
          // o centro cunhado: cai pela parede e fica plano
          h = 0.9 - 0.32 * suave(lim((Rc - d) / 7, 0, 1));
        }
        // cera que não é perfeitamente lisa
        h += 0.012 * Math.sin(x / 11 + y / 17) + 0.009 * Math.cos(x / 7 - y / 13);
        h += (relevo[i * 4] / 255) * 0.26 + (letras[i * 4] / 255) * 0.15;
        H[i] = h;
      }
    }

    // iluminação: Lambert + brilho de Blinn, ouro com grão
    const ESC = T * 0.075;
    const norm = (v) => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
    const L = norm([-0.55, -0.62, 0.56]);
    const Hv = norm([L[0], L[1], L[2] + 1]);
    const img = g.createImageData(T, T);
    const px = img.data;
    const at = (x, y) => H[lim(y, 0, T - 1) * T + lim(x, 0, T - 1)];
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const i = y * T + x;
        const al = M[i];
        if (al <= 0) continue;
        const hx = (at(x + 1, y) - at(x - 1, y)) * ESC / 2;
        const hy = (at(x, y + 1) - at(x, y - 1)) * ESC / 2;
        const n = norm([-hx, -hy, 1]);
        const dif = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
        const esp = Math.pow(Math.max(0, n[0] * Hv[0] + n[1] * Hv[1] + n[2] * Hv[2]), 42);
        const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const grao = (s - Math.floor(s) - 0.5) * 0.07;
        const luz = 0.28 + 0.8 * dif;
        // as letras levam tinta verde-oliva escura por cima da cera
        const k = Math.min(1, letras[i * 4] / 255 * 1.6);
        const cr = 0.82 + grao, cg = 0.63 + grao * 0.9, cb = 0.27 + grao * 0.5;
        const r = (cr + (0.22 - cr) * k) * luz + esp * (0.95 - 0.55 * k);
        const gr = (cg + (0.29 - cg) * k) * luz + esp * (0.88 - 0.5 * k);
        const b = (cb + (0.18 - cb) * k) * luz + esp * (0.62 - 0.35 * k);
        px[i * 4] = lim(r * 255, 0, 255);
        px[i * 4 + 1] = lim(gr * 255, 0, 255);
        px[i * 4 + 2] = lim(b * 255, 0, 255);
        px[i * 4 + 3] = al * 255;
      }
    }
    g.putImageData(img, 0, 0);

    // sombra projetada no papel, depois a cera por cima
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, T, T);
    ctx.save();
    ctx.filter = "blur(9px)";
    ctx.fillStyle = "rgba(20, 16, 4, 0.45)";
    ctx.beginPath();
    for (let k = 0; k <= 180; k++) {
      const a = (Math.PI * 2 * k) / 180;
      const r = raio(a) * 1.02;
      const X = cx + 6 + r * Math.cos(a), Y = cy + 13 + r * Math.sin(a);
      k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.drawImage(aux, 0, 0);
  }

  // paraNome: a família do link pessoal, escrita na capa fechada
  function mostrarEnvelope(nomes, paraNome) {
    const monograma = monogramaCasal || (nomes ? nomes[0].toUpperCase() : "");
    $("#env-selo").textContent = monograma;
    const tela = $("#selo-canvas");
    const desenhar = () => { try { desenharLacre(tela, monograma); } catch (e) { console.error("lacre:", e); } };
    // espera a fonte dos títulos, para as letras do cunho saírem nela
    if (document.fonts && document.fonts.load) {
      let feito = false;
      const uma = () => { if (!feito) { feito = true; desenhar(); } };
      document.fonts.load('400 100px "Great Vibes"').then(uma, uma);
      setTimeout(uma, 1500);
    } else {
      desenhar();
    }
    $("#env-nomes").textContent = nomes || "Nosso Casamento";
    $("#env-data").textContent = $("#rodape-fina").textContent;
    $("#env-para").textContent = paraNome ? "Para " + paraNome : "";
    $("#envelope").hidden = false;
  }

  let abrindoEnvelope = false;
  function abrirEnvelope() {
    if (abrindoEnvelope) return;
    abrindoEnvelope = true;
    try { sessionStorage.setItem("convite-aberto", "1"); } catch {}
    const tela = $("#envelope");
    const pagina = $("#pagina");
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      tela.hidden = true;
      pagina.hidden = false;
      return;
    }
    // o lacre some, o convite aparece por baixo e as portas deslizam para
    // os lados (começam aos 0,3 s e levam 1 s); depois a capa sai da frente
    tela.classList.add("abrindo");
    setTimeout(() => { pagina.hidden = false; }, 250);
    setTimeout(() => { tela.classList.add("saindo"); }, 1350);
    setTimeout(() => { tela.hidden = true; }, 1800);
  }
  $("#btn-abrir").addEventListener("click", abrirEnvelope);
  $("#envelope").addEventListener("click", abrirEnvelope);

  // as seções sobem suavemente conforme entram na tela
  function revelarSecoes() {
    const alvos = document.querySelectorAll(".secao, .foto-fecho, .rodape");
    if (!("IntersectionObserver" in window)) {
      alvos.forEach((el) => el.classList.add("visivel"));
      return;
    }
    const observador = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (e.isIntersecting) {
          e.target.classList.add("visivel");
          observador.unobserve(e.target);
        }
      }
    }, { rootMargin: "0px 0px -60px 0px" });
    alvos.forEach((el) => observador.observe(el));
  }

  /* ---------- identificar o convidado ---------- */

  function mostrarPasso(qual) {
    $("#passo-busca").hidden = qual !== "busca";
    $("#passo-resposta").hidden = qual !== "resposta";
    $("#passo-pronto").hidden = qual !== "pronto";
  }

  function abrirResposta(dados) {
    convidado = dados;
    $("#convidado-nome").textContent = dados.nome;
    // o número já conta com a própria pessoa: deixar isso claro
    $("#convidado-vagas").textContent =
      dados.pessoas === 1
        ? "Seu convite é para 1 pessoa"
        : `Seu convite é para até ${dados.pessoas} pessoas, contando com você`;

    // se já respondeu, começa com a resposta anterior preenchida
    vaiComparecer = dados.respondeu ? dados.confirmado : null;
    pessoas = dados.pessoasConfirmadas > 0 ? dados.pessoasConfirmadas : dados.pessoas;
    $("#recado").value = dados.recado || "";
    pintarEscolha();
    mostrarPasso("resposta");
  }

  function pintarEscolha() {
    $("#btn-vou").classList.toggle("escolhida", vaiComparecer === true);
    $("#btn-nao-vou").classList.toggle("escolhida", vaiComparecer === false);
    $("#detalhe-sim").hidden = vaiComparecer !== true;
    $("#pessoas").textContent = pessoas;
    $("#menos").disabled = pessoas <= 1;
    $("#mais").disabled = !convidado || pessoas >= convidado.pessoas;
    $("#btn-enviar").disabled = vaiComparecer === null;
  }

  async function buscar() {
    const termo = $("#busca").value.trim();
    const erro = $("#busca-erro");
    erro.textContent = "";
    $("#achados").innerHTML = "";
    if (termo.length < 3) {
      erro.textContent = "Digite ao menos 3 letras do seu nome.";
      return;
    }
    const btn = $("#btn-buscar");
    btn.disabled = true;
    try {
      const r = await api({ op: "convite_buscar", slug: APELIDO, termo });
      const achados = r.achados || [];
      if (!achados.length) {
        erro.textContent = "Não encontramos esse nome. Tente como está no convite, ou fale com os noivos.";
        return;
      }
      $("#achados").innerHTML = achados
        .map(
          (a) => `<li><button type="button" data-codigo="${escapar(a.codigo)}">
            <span class="nome">${escapar(a.nome)}</span>
            <span class="vagas">${a.pessoas === 1 ? "1 pessoa" : a.pessoas + " pessoas"}</span>
          </button></li>`
        )
        .join("");
    } catch (e) {
      erro.textContent = e.aviso || "Não foi possível buscar agora. Tente de novo.";
    } finally {
      btn.disabled = false;
    }
  }

  async function enviar() {
    if (vaiComparecer === null) return;
    const btn = $("#btn-enviar");
    const erro = $("#resposta-erro");
    erro.textContent = "";
    btn.disabled = true;
    try {
      await api({
        op: "convite_confirmar",
        codigo: convidado.codigo,
        vai: vaiComparecer,
        pessoas: vaiComparecer ? pessoas : 0,
        recado: $("#recado").value.trim(),
      });
      convidado.respondeu = true;
      convidado.respondidoEm = new Date().toISOString();
      convidado.confirmado = vaiComparecer;
      convidado.pessoasConfirmadas = vaiComparecer ? pessoas : 0;
      convidado.recado = $("#recado").value.trim();
      mostrarPronto(false);
    } catch (e) {
      erro.textContent = e.aviso || "Não foi possível enviar agora. Tente de novo.";
      btn.disabled = false;
    }
  }

  // Depois de enviar — ou ao abrir o link de novo (anterior = true): mostra
  // a resposta que ficou gravada, com a data e o recado.
  function mostrarPronto(anterior) {
    const quando = convidado && convidado.respondidoEm ? new Date(convidado.respondidoEm) : null;
    const data = quando && !isNaN(quando)
      ? quando.toLocaleDateString("pt-BR", { day: "numeric", month: "long" })
      : "";
    const nome = convidado ? convidado.nome.split(" ")[0] : "";
    $("#pronto-super").textContent = anterior ? `${nome}, você já respondeu` : "Resposta enviada";
    $("#pronto-icone").dataset.tipo = vaiComparecer ? "sim" : "nao";
    if (vaiComparecer) {
      $("#pronto-titulo").textContent = "Presença confirmada!";
      $("#pronto-texto").textContent =
        (pessoas === 1 ? "Anotamos 1 pessoa" : `Anotamos ${pessoas} pessoas`) +
        (anterior && data ? `, em ${data}` : "") +
        ". Estamos ansiosos para ver " + (pessoas === 1 ? "você!" : "vocês!");
    } else {
      $("#pronto-titulo").textContent = anterior ? "Você avisou que não poderá ir" : "Obrigado por avisar";
      $("#pronto-texto").textContent =
        (anterior && data ? `Resposta registrada em ${data}. ` : "") +
        "Vamos sentir sua falta. Obrigado pelo carinho!";
    }
    const recado = convidado && convidado.recado ? convidado.recado.trim() : "";
    $("#pronto-recado").textContent = recado ? `“${recado}”` : "";
    $("#pronto-recado").hidden = !recado;
    mostrarPasso("pronto");
  }

  /* ---------- eventos ---------- */

  $("#btn-buscar").addEventListener("click", buscar);
  $("#busca").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); buscar(); }
  });

  $("#achados").addEventListener("click", async (e) => {
    const botao = e.target.closest("[data-codigo]");
    if (!botao) return;
    try {
      const dados = await api({ op: "convite_convidado", codigo: botao.dataset.codigo });
      abrirResposta(dados);
    } catch {
      aviso("Não foi possível abrir agora");
    }
  });

  $("#btn-vou").addEventListener("click", () => {
    vaiComparecer = true;
    if (convidado && pessoas > convidado.pessoas) pessoas = convidado.pessoas;
    pintarEscolha();
  });
  $("#btn-nao-vou").addEventListener("click", () => {
    vaiComparecer = false;
    pintarEscolha();
  });
  $("#menos").addEventListener("click", () => {
    pessoas = Math.max(1, pessoas - 1);
    pintarEscolha();
  });
  $("#mais").addEventListener("click", () => {
    pessoas = Math.min(convidado ? convidado.pessoas : 1, pessoas + 1);
    pintarEscolha();
  });
  $("#btn-enviar").addEventListener("click", enviar);
  $("#btn-voltar").addEventListener("click", () => {
    convidado = null;
    vaiComparecer = null;
    $("#busca").value = "";
    $("#achados").innerHTML = "";
    mostrarPasso("busca");
  });
  $("#btn-mudar").addEventListener("click", () => {
    $("#btn-enviar").disabled = false;
    mostrarPasso("resposta");
  });

  // a foto inteira, sem corte, ao tocar na capa
  $("#btn-foto").addEventListener("click", () => {
    $("#foto-cheia").hidden = false;
  });
  $("#foto-cheia").addEventListener("click", () => {
    $("#foto-cheia").hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") $("#foto-cheia").hidden = true;
  });

  // copia do jeito que está na tela (com a pontuação); os bancos aceitam
  $("#btn-copiar-pix").addEventListener("click", async () => {
    const chave = pixFormatado.texto || convite.pixChave || "";
    try {
      await navigator.clipboard.writeText(chave);
      aviso("Chave Pix copiada");
    } catch {
      aviso("Copie a chave: " + chave);
    }
  });

  /* ---------- versão nova publicada com a aba aberta ---------- */

  // O convite não tem service worker. Quando a aba volta para a frente
  // depois de um tempo, busca o próprio HTML (que nunca fica guardado) e
  // compara a versão carimbada no js; mudou, recarrega — a não ser que a
  // pessoa esteja no meio da resposta.
  const VERSAO_DAQUI = (/[?&]v=(\d+)/.exec((document.currentScript && document.currentScript.src) || "") || [])[1];
  let escondidoEm = 0;
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "hidden") { escondidoEm = Date.now(); return; }
    if (!VERSAO_DAQUI || !escondidoEm || Date.now() - escondidoEm < 60 * 1000) return;
    escondidoEm = 0;
    const ativo = document.activeElement;
    const respondendo = !$("#passo-resposta").hidden || (ativo && /^(INPUT|TEXTAREA)$/.test(ativo.tagName));
    if (respondendo) return;
    try {
      const resposta = await fetch(location.pathname, { cache: "no-store" });
      const nova = (/convite\.js\?v=(\d+)/.exec(await resposta.text()) || [])[1];
      if (nova && nova !== VERSAO_DAQUI) location.reload();
    } catch {}
  });

  /* ---------- início ---------- */

  function semConvite(texto) {
    $("#carregando").hidden = true;
    $("#aviso-texto").textContent = texto;
    $("#aviso-vazio").hidden = false;
  }

  (async function iniciar() {
    try {
      convite = await api({ op: "convite_info", slug: APELIDO });
    } catch {
      semConvite("Não foi possível carregar agora. Tente de novo em instantes.");
      return;
    }
    if (!convite || !convite.publicado) {
      semConvite("Este convite ainda não foi publicado pelos noivos.");
      return;
    }
    // link pessoal: o endereço traz o código da família. Ela é buscada
    // antes de montar, para o envelope já vir com o nome escrito.
    const codigo = (location.hash || "").replace("#", "").trim();
    let familia = null;
    if (codigo) {
      try { familia = await api({ op: "convite_convidado", codigo }); } catch {}
    }
    montar(familia ? familia.nome : "");

    if (familia) {
      abrirResposta(familia);
      if (familia.respondeu) {
        vaiComparecer = familia.confirmado;
        pessoas = familia.pessoasConfirmadas > 0 ? familia.pessoasConfirmadas : 1;
        mostrarPronto(true);
      }
      return;
    }
    if (codigo) aviso("Não encontramos esse convite; procure pelo nome");
    mostrarPasso("busca");
  })();
})();

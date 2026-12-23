// Sobe o número de versão do app (sw.js e js/app.js) antes de publicar e
// carimba a mesma versão nas URLs do css e do js do convite, para o
// navegador do convidado nunca juntar um HTML novo com um arquivo velho.
// Uso: node scripts/subir-versao.mjs
import { readFileSync, writeFileSync } from "node:fs";

const sw = readFileSync("sw.js", "utf8");
const app = readFileSync("js/app.js", "utf8");
const convite = readFileSync("convite/index.html", "utf8");

const atual = Number(/const VERSAO = "(\d+)"/.exec(sw)?.[1]);
if (!Number.isFinite(atual)) throw new Error("não achei a VERSAO em sw.js");
const nova = atual + 1;

const carimbado = convite.replace(/(convite\.(?:css|js))\?v=\d+/g, `$1?v=${nova}`);
if (carimbado === convite) throw new Error("não achei convite.css?v= e convite.js?v= em convite/index.html");

writeFileSync("sw.js", sw.replace(/const VERSAO = "\d+"/, `const VERSAO = "${nova}"`));
writeFileSync("js/app.js", app.replace(/const VERSAO_APP = "\d+"/, `const VERSAO_APP = "${nova}"`));
writeFileSync("convite/index.html", carimbado);

console.log(`versão ${atual} → ${nova}`);

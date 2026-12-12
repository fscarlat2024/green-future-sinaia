// Leaga un bot Telegram de site: node tools/bot-telegram.mjs bistro   (sau: spa)
// 1) In Telegram, la @BotFather: /newbot -> nume -> utilizator care se termina in "bot" -> copiezi tokenul.
// 2) Rulezi scriptul si lipesti tokenul. Pune secretele pe worker, seteaza webhook-ul si afiseaza codul de acces.
// Personalul deschide botul si trimite codul ca mesaj. Ruleaza din nou ca sa schimbi codul (cei intrati raman).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import readline from "node:readline/promises";

const KIND = process.argv[2];
const CFG = {
  spa: { prefix: "SPA_TG", path: "/api/tg/spa", desc: "Programările la piscina, spa-ul și sala Green Future Sinaia, pentru personal." },
  bistro: { prefix: "BISTRO_TG", path: "/api/tg/bistro", desc: "Comenzile Attitude Bistro din apartamentele Green Future Sinaia, pentru personal." },
}[KIND];
if (!CFG) { console.error("Folosire: node tools/bot-telegram.mjs bistro   (sau spa)"); process.exit(1); }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const token = (await rl.question("Tokenul de la BotFather: ")).trim();
rl.close();
if (!/^\d+:[\w-]{30,}$/.test(token)) { console.error("Tokenul nu arata corect (ex. 123456:ABC...)."); process.exit(1); }
const tg = async (m, body) => (await fetch(`https://api.telegram.org/bot${token}/${m}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })).json();
const me = await tg("getMe");
if (!me.ok) { console.error("Telegram nu recunoaste tokenul:", me.description); process.exit(1); }

const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const code = (n) => [...randomBytes(n)].map((b) => abc[b % abc.length]).join("");
const secret = randomBytes(24).toString("hex");
const join = code(12);
const diag = code(24);
const put = (name, value) => execFileSync("npx", ["wrangler", "secret", "put", name], { input: value, stdio: ["pipe", "inherit", "inherit"], shell: true });
put(`${CFG.prefix}_TOKEN`, token);
put(`${CFG.prefix}_SECRET`, secret);
put(`${CFG.prefix}_JOIN`, join);
put(`${CFG.prefix}_DIAG`, diag);

const wh = await tg("setWebhook", { url: `https://greenfuturesinaia.com${CFG.path}`, secret_token: secret, allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
if (!wh.ok) { console.error("Webhook:", wh.description); process.exit(1); }
await tg("setMyDescription", { description: CFG.desc });

console.log(`\nGata: @${me.result.username} e legat de site.`);
console.log(`Codul de acces pentru personal: ${join}`);
console.log(`Fiecare deschide https://t.me/${me.result.username}, apasa Start si trimite codul ca mesaj.`);
console.log("Nu posta codul public.");

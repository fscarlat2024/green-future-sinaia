// Leaga botul Telegram al piscinei de site.
// 1) In Telegram, la @BotFather: /newbot -> nume si utilizator -> copiezi tokenul.
// 2) Aici: node tools/bot-spa.mjs   (lipesti tokenul cand il cere)
// Pune trei secrete pe worker (SPA_TG_TOKEN, SPA_TG_SECRET, SPA_TG_JOIN), seteaza webhook-ul
// si scrie linkul de intrare pentru personal. Ruleaza-l din nou cu --cod-nou ca sa schimbi codul de acces.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import readline from "node:readline/promises";

const SITE = "https://greenfuturesinaia.com";
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const token = (await rl.question("Tokenul de la BotFather: ")).trim();
rl.close();
if (!/^\d+:[\w-]{30,}$/.test(token)) { console.error("Tokenul nu arata corect (ex. 123456:ABC...)."); process.exit(1); }

const tg = async (m, body) => (await fetch(`https://api.telegram.org/bot${token}/${m}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })).json();
const me = await tg("getMe");
if (!me.ok) { console.error("Telegram nu recunoaste tokenul:", me.description); process.exit(1); }

const secret = randomBytes(24).toString("hex");
const join = randomBytes(9).toString("base64url");
const put = (name, value) => execFileSync("npx", ["wrangler", "secret", "put", name], { input: value, stdio: ["pipe", "inherit", "inherit"], shell: true });
put("SPA_TG_TOKEN", token);
put("SPA_TG_SECRET", secret);
put("SPA_TG_JOIN", join);

const wh = await tg("setWebhook", { url: `${SITE}/api/tg/spa`, secret_token: secret, allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
if (!wh.ok) { console.error("Webhook:", wh.description); process.exit(1); }
await tg("setMyCommands", { commands: [{ command: "azi", description: "Programările de azi" }, { command: "maine", description: "Programările de mâine" }, { command: "deconfirmat", description: "Spa: de confirmat" }, { command: "stop", description: "Nu mai primi anunțuri" }] });
await tg("setMyDescription", { description: "Programările la piscina, spa-ul și sala Green Future Sinaia, pentru personal." });

console.log(`\nGata: @${me.result.username} e legat de site.`);
console.log("Linkul pentru personal (fiecare il deschide o data si apasa Start):");
console.log(`  https://t.me/${me.result.username}?start=${join}`);
console.log("Nu-l posta public: oricine are linkul vede programarile.");

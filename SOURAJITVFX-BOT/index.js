/**
 * SOURAJITVFX WhatsApp Bot
 * Pair code + QR web panel, YouTube / Instagram / GitHub / AI / Ephoto APIs,
 * 250+ working commands. Owner: SOURAJIT SARKAR
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");
const express = require("express");
const axios = require("axios");
const pino = require("pino");
const QRCode = require("qrcode");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadContentFromMessage,
  generateProfilePicture,
  Browsers,
  delay,
} = require("@whiskeysockets/baileys");

process.on("unhandledRejection", (r) => console.error("[UNHANDLED REJECTION]", r));
process.on("uncaughtException", (e) => console.error("[UNCAUGHT EXCEPTION]", e));

const PORT = process.env.PORT || 8000;
const START_TIME = Date.now();
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const AUTH_BASE_DIR = path.join(DATA_DIR, "auth");
const DB_FILE = path.join(DATA_DIR, "db.json");
const ASSETS_DIR = path.join(__dirname, "assets");
const PUBLIC_DIR = path.join(__dirname, "public");
const TMP_DIR = path.join(os.tmpdir(), "sourajitvfx");
const API = process.env.API_BASE || "https://api.drextrash.online";

const VALID_MENU_STYLES = ["big", "small", "normal", "image", "text", "video", "document", "card", "payment", "button"];

function ensureDir(d) {
  try { fs.mkdirSync(d, { recursive: true }); } catch (e) { console.error("[DIR]", e.message); }
}
[DATA_DIR, AUTH_BASE_DIR, ASSETS_DIR, TMP_DIR].forEach(ensureDir);

// ---------------- CONFIG + PERSISTED DB ----------------
const config = {
  botName: process.env.BOT_NAME || "SOURAJITVFX",
  ownerName: process.env.OWNER_NAME || "SOURAJIT SARKAR",
  ownerNumbers: [(process.env.OWNER_NUMBER || "916909950582") + "@s.whatsapp.net"],
  sudoList: [(process.env.OWNER_NUMBER || "916909950582") + "@s.whatsapp.net"],
  mode: "public",
  prefix: process.env.PREFIX || ".",
  platform: process.env.PLATFORM || "KOYEB",
  defaultPairNumber: "91",
  defaultQrSession: "qr_main",
  menuStyle: "big",
  packName: "SOURAJITVFX",
  packAuthor: "SOURAJIT",
  vars: {},
};

// settings that are saved to disk
const db = {
  toggles: { autostatusview: false, alwaysonline: false, autoreaction: false, autostatussender: true, chatbot: false, welcome: true, goodbye: true, autodl: false, bgmbot: false, mention: true },
  groups: {},      // chatId -> { antilink, antibot, antiword, antifake, antiadd, antipromote, antidemote, antidelete, antiviewonce, pdm, autodevadmin, enabled, words:[], fakeprefix:[] }
  filters: {},     // "chat:<jid>:word" or "global:word" -> reply
  schedules: [],
  stickcmd: {},    // sha256 -> command
  disabled: [],    // disabled commands
  bgm: {},         // keyword -> song query
  warns: {},
};
function loadDb() {
  try {
    const raw = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    Object.assign(db.toggles, raw.toggles || {});
    for (const k of ["groups", "filters", "stickcmd", "bgm", "warns"]) Object.assign(db[k], raw[k] || {});
    db.schedules = raw.schedules || [];
    db.disabled = raw.disabled || [];
    if (raw.config) {
      for (const k of ["menuStyle", "mode", "prefix", "packName", "packAuthor"]) if (raw.config[k]) config[k] = raw.config[k];
      if (Array.isArray(raw.config.sudoList)) config.sudoList = [...new Set([...config.sudoList, ...raw.config.sudoList])];
      Object.assign(config.vars, raw.config.vars || {});
    }
  } catch (_) {}
}
let saveTimer = null;
function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const { menuStyle, mode, prefix, packName, packAuthor, sudoList, vars } = config;
      fs.writeFileSync(DB_FILE, JSON.stringify({ ...db, config: { menuStyle, mode, prefix, packName, packAuthor, sudoList, vars } }, null, 1));
    } catch (e) { console.error("[DB SAVE]", e.message); }
  }, 400);
}
loadDb();

const state = {
  status: "starting",
  activeNumber: null,
  sessions: new Map(),
  pdfPages: new Map(),
  statusCache: new Map(),
  latestStatus: null,
  msgStore: new Map(),
  msgCount: new Map(),
  lastError: null,
};

const STATUS_SENDER_TRIGGERS = new Set(["send", "sendme", "giv", "de", "giveme", "give"]);

// ---------------- COMMAND REGISTRY ----------------
const CMDS = new Map();      // name -> { name, category, fn, sudo, group, usage }
const CAT_ORDER = [];
function def(category, names, opts, fn) {
  if (typeof opts === "function") { fn = opts; opts = {}; }
  if (!CAT_ORDER.includes(category)) CAT_ORDER.push(category);
  for (const n of [].concat(names)) CMDS.set(n, { name: n, category, fn, ...opts });
}
function categories() {
  const out = {};
  for (const c of CAT_ORDER) out[c] = [];
  for (const [n, v] of CMDS) if (!v.hidden) out[v.category].push(n);
  for (const c of CAT_ORDER) out[c].sort();
  return out;
}

// ---------------- HELPERS ----------------
const cleanNumber = (v) => String(v || "").replace(/\D/g, "");
const numOf = (jid) => cleanNumber(String(jid || "").split("@")[0].split(":")[0]);
function toJid(v) {
  if (!v) return "";
  return String(v).includes("@") ? v : `${cleanNumber(v)}@s.whatsapp.net`;
}
function normalizeSessionKey(raw, mode = "pair") {
  const s = String(raw || "").trim();
  if (mode === "qr") {
    const safe = s.replace(/[^a-zA-Z0-9_-]/g, "") || config.defaultQrSession;
    return safe.startsWith("qr_") ? safe : `qr_${safe}`;
  }
  return cleanNumber(s) || config.defaultPairNumber;
}
function getSessionDir(key) {
  const dir = path.join(AUTH_BASE_DIR, String(key).replace(/[^a-zA-Z0-9_-]/g, ""));
  ensureDir(dir);
  return dir;
}
function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
function getISTDateTime(tz = "Asia/Kolkata") {
  const now = new Date();
  return {
    date: now.toLocaleDateString("en-GB", { timeZone: tz }),
    time: now.toLocaleTimeString("en-US", { timeZone: tz, hour12: true }).toUpperCase(),
    hm: now.toLocaleTimeString("en-GB", { timeZone: tz, hour12: false }).slice(0, 5),
  };
}
function toSmallCaps(str = "") {
  const map = { a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ", j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ", s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ" };
  return String(str).toLowerCase().split("").map((c) => map[c] || c).join("");
}
function grp(chatId) {
  if (!db.groups[chatId]) db.groups[chatId] = { enabled: true, words: [] };
  return db.groups[chatId];
}
function unwrap(msg) {
  let c = msg;
  for (let i = 0; i < 5 && c; i++) {
    const n = c.ephemeralMessage?.message || c.viewOnceMessage?.message || c.viewOnceMessageV2?.message || c.viewOnceMessageV2Extension?.message || c.documentWithCaptionMessage?.message || c.editedMessage?.message?.protocolMessage?.editedMessage;
    if (!n) break;
    c = n;
  }
  return c;
}
function getText(inner) {
  return inner?.conversation || inner?.extendedTextMessage?.text || inner?.imageMessage?.caption || inner?.videoMessage?.caption || inner?.documentMessage?.caption || inner?.buttonsResponseMessage?.selectedButtonId || inner?.listResponseMessage?.singleSelectReply?.selectedRowId || "";
}
function getCtx(inner) {
  if (!inner) return null;
  for (const k of Object.keys(inner)) if (inner[k]?.contextInfo) return inner[k].contextInfo;
  return null;
}
function mediaTypeOf(msg) {
  const x = unwrap(msg) || {};
  for (const t of ["imageMessage", "videoMessage", "audioMessage", "stickerMessage", "documentMessage"]) if (x[t]) return { type: t.replace("Message", ""), node: x[t] };
  return null;
}
async function downloadNode(node, type) {
  const stream = await downloadContentFromMessage(node, type);
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}
const tmpFile = (ext) => path.join(TMP_DIR, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);
const rm = (...f) => f.forEach((x) => { try { fs.unlinkSync(x); } catch (_) {} });

// ---------------- API + MEDIA HELPERS ----------------
async function apiGet(p, params = {}, timeout = 90000) {
  let lastErr;
  for (let i = 0; i < 2; i++) {
    try {
      const { data } = await axios.get(API + p, { params, timeout, headers: { "User-Agent": "SOURAJITVFX-BOT/2.0" } });
      if (data && data.status === false) throw new Error(data.message || data.error || "API returned status:false");
      return data?.result ?? data;
    } catch (e) {
      lastErr = e;
      if (e.response?.status && e.response.status < 500) break;
      await delay(800);
    }
  }
  throw new Error(lastErr?.response?.data?.message || lastErr?.message || "API request failed");
}
async function fetchBuffer(url, timeout = 180000) {
  const { data } = await axios.get(url, { responseType: "arraybuffer", timeout, maxContentLength: 200 * 1024 * 1024, headers: { "User-Agent": "Mozilla/5.0" } });
  return Buffer.from(data);
}
const MAX_VIDEO = 60 * 1024 * 1024;
async function sendMediaUrl(sock, chatId, kind, url, m, extra = {}) {
  let buf;
  try { buf = await fetchBuffer(url); } catch (_) { buf = null; }
  const src = buf || { url };
  if (kind === "video" && buf && buf.length > MAX_VIDEO) kind = "document";
  const fileName = extra.fileName || `${config.botName}_${Date.now()}`;
  if (kind === "audio") return sock.sendMessage(chatId, { audio: src, mimetype: "audio/mpeg", ptt: false }, { quoted: m });
  if (kind === "document") return sock.sendMessage(chatId, { document: src, mimetype: extra.mimetype || "application/octet-stream", fileName: extra.fileName || fileName + ".mp4", caption: extra.caption }, { quoted: m });
  return sock.sendMessage(chatId, { [kind]: src, caption: extra.caption || "", mimetype: extra.mimetype }, { quoted: m });
}
function pickUrl(r, keys = ["download_url", "media_url", "url", "video", "image", "audio"]) {
  if (!r) return null;
  if (typeof r === "string" && /^https?:/.test(r)) return r;
  if (Array.isArray(r)) { for (const x of r) { const u = pickUrl(x, keys); if (u) return u; } return null; }
  if (typeof r === "object") {
    for (const k of keys) if (typeof r[k] === "string" && /^https?:/.test(r[k])) return r[k];
    for (const v of Object.values(r)) if (v && typeof v === "object") { const u = pickUrl(v, keys); if (u) return u; }
  }
  return null;
}
const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || "").trim());
const YT_RE = /(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)[\w-]{6,}/i;

function run(cmd, args, opts = {}) {
  return new Promise((res, rej) => execFile(cmd, args, { maxBuffer: 1024 * 1024 * 50, timeout: 180000, ...opts }, (e, so, se) => (e ? rej(new Error((se || e.message).toString().slice(-300))) : res(so))));
}
async function ffmpeg(buf, inExt, args, outExt, extraIn = []) {
  const i = tmpFile(inExt), o = tmpFile(outExt);
  fs.writeFileSync(i, buf);
  try {
    await run("ffmpeg", ["-y", ...extraIn, "-i", i, ...args, o]);
    return fs.readFileSync(o);
  } finally { rm(i, o); }
}

async function getMedia(ctx, wanted = null) {
  const { m } = ctx;
  if (m.__media) return wanted && !wanted.includes(m.__media.type) ? null : m.__media; // used by test/selftest
  const inner = unwrap(m.message);
  const cands = [];
  if (mediaTypeOf(inner)) cands.push(mediaTypeOf(inner));
  const ci = getCtx(inner);
  if (ci?.quotedMessage && mediaTypeOf(ci.quotedMessage)) cands.unshift(mediaTypeOf(ci.quotedMessage));
  const hit = cands.find((c) => !wanted || wanted.includes(c.type));
  if (!hit) return null;
  const buf = await downloadNode(hit.node, hit.type);
  return { buf, type: hit.type, node: hit.node };
}
function getQuotedText(m) {
  const ci = getCtx(unwrap(m.message));
  const q = unwrap(ci?.quotedMessage);
  return q ? getText(q) : "";
}
function getTarget(m) {
  const ci = getCtx(unwrap(m.message));
  return ci?.mentionedJid?.[0] || ci?.participant || null;
}

async function toWebp(buf, isVideo) {
  const vf = "scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000";
  const args = ["-vf", isVideo ? `fps=15,${vf}` : vf, "-vcodec", "libwebp", "-lossless", "0", "-compression_level", "6", "-q:v", "50", "-loop", "0", "-preset", "default", "-an"];
  if (isVideo) args.unshift("-t", "8");
  return ffmpeg(buf, isVideo ? "mp4" : "png", args, "webp");
}
async function addExif(webp, pack, author) {
  try {
    const webpmux = require("node-webpmux");
    const img = new webpmux.Image();
    await img.load(webp);
    const json = Buffer.from(JSON.stringify({ "sticker-pack-id": "sourajitvfx-" + Date.now(), "sticker-pack-name": pack, "sticker-pack-publisher": author, emojis: ["⚡"] }), "utf8");
    const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    head.writeUIntLE(json.length, 14, 4);
    img.exif = Buffer.concat([head, json]);
    return await img.save(null);
  } catch (e) { return webp; }
}
async function makeSticker(buf, isVideo, pack = config.packName, author = config.packAuthor) {
  return addExif(await toWebp(buf, isVideo), pack, author);
}

// ---------------- PERMISSIONS ----------------
function isSudo(sock, m) {
  if (m.key.fromMe) return true;
  const sj = m.key.participant || m.key.remoteJid || "";
  const sn = numOf(sj);
  const alt = numOf(m.key.participantAlt || m.key.remoteJidAlt || "");
  const bots = [numOf(sock?.user?.id), numOf(sock?.user?.lid)].filter(Boolean);
  if ((sn && bots.includes(sn)) || (alt && bots.includes(alt))) return true;
  const list = config.sudoList.map(numOf);
  return list.includes(sn) || (alt && list.includes(alt));
}
const metaCache = new Map();
async function getMeta(sock, chatId, fresh = false) {
  const c = metaCache.get(chatId);
  if (c && !fresh && Date.now() - c.t < 30000) return c.meta;
  const meta = await sock.groupMetadata(chatId);
  metaCache.set(chatId, { t: Date.now(), meta });
  return meta;
}
function pMatch(p, jid) {
  const n = numOf(jid);
  if (!n) return false;
  return [p.id, p.jid, p.phoneNumber, p.lid].some((x) => x && numOf(x) === n);
}
function isAdminIn(meta, jid) {
  const p = meta.participants.find((x) => pMatch(x, jid));
  return !!p && (p.admin === "admin" || p.admin === "superadmin");
}
async function groupCheck(ctx, needBotAdmin = true) {
  const { sock, chatId, isGroup, sender, reply, sudo } = ctx;
  if (!isGroup) { await reply("⚠️ This command works only in groups."); return null; }
  const meta = await getMeta(sock, chatId);
  if (!sudo && !isAdminIn(meta, sender)) { await reply("🚫 Only group admins can use this command."); return null; }
  if (needBotAdmin && !isAdminIn(meta, sock.user.id) && !(sock.user.lid && isAdminIn(meta, sock.user.lid))) { await reply("⚠️ Make the bot an *admin* first."); return null; }
  return meta;
}
const onoff = (arg, cur) => (arg === "on" || arg === "true" ? true : arg === "off" || arg === "false" ? false : !cur);

// ---------------- MENU ----------------
function buildMenu(style, only = null) {
  const { date, time } = getISTDateTime();
  const up = formatUptime(Date.now() - START_TIME);
  const P = config.prefix;
  let cats = categories();
  if (only) {
    const key = Object.keys(cats).find((k) => k.toLowerCase().replace(/\s+/g, "") === only.toLowerCase().replace(/\s+/g, ""));
    if (!key) return null;
    cats = { [key]: cats[key] };
  }
  const total = CMDS.size;
  const L = (c) => `\`${P}${c}\``;
  const tip = `💡 ${P}menu <category> • ${P}help <cmd> • ${P}setmenu ${VALID_MENU_STYLES.join("|")}`;
  let s = "";
  if (style === "small") {
    s = `⚡ *${config.botName}* (SMALL)\nOwner: ${config.ownerName} | Prefix: \`${P}\` | Up: ${up}\n\n`;
    for (const [c, l] of Object.entries(cats)) s += `*${c}:* ${l.map(L).join(", ")}\n\n`;
    return (s + tip).trim();
  }
  if (style === "normal" || style === "text") {
    s = `${config.botName} (${style.toUpperCase()} MENU)\nOwner: ${config.ownerName} | Mode: ${config.mode} | Prefix: ${P}\nDate: ${date} | Time: ${time} | Uptime: ${up} | Commands: ${total}\n\n`;
    for (const [c, l] of Object.entries(cats)) s += `${c}\n${l.map((x) => P + x).join(" ")}\n\n`;
    return (s + tip).trim();
  }
  if (style === "card") {
    s = `🃏 *${config.botName} • CARD MENU*\n┏━━━━━━━━━━━━━━━━━━━━━━┓\n┃ 👤 Owner    : *${config.ownerName}*\n┃ 🧩 Commands : *${total}*\n┃ 🕒 Time     : *${time}*\n┃ ⏱️ Uptime   : *${up}*\n┗━━━━━━━━━━━━━━━━━━━━━━┛\n\n`;
    for (const [c, l] of Object.entries(cats)) s += `┌─〔 *${c}* 〕\n│ ${l.map(L).join(" • ")}\n└──────────────────\n\n`;
    return (s + tip).trim();
  }
  if (style === "payment") {
    s = `💳 *${config.botName} • COMMAND MENU*\n━━━━━━━━━━━━━━━━━━━━━━\n◈ *ᴏᴡɴᴇʀ* : ${config.ownerName}\n◈ *ᴘʟᴀᴛꜰᴏʀᴍ* : ${toSmallCaps(config.platform)}\n◈ *ᴅᴀᴛᴇ* : ${date} | *ᴛɪᴍᴇ* : ${time}\n◈ *ᴜᴘᴛɪᴍᴇ* : ${up} | *ᴄᴍᴅꜱ* : ${total}\n━━━━━━━━━━━━━━━━━━━━━━\n\n`;
    for (const [c, l] of Object.entries(cats)) s += `❖ *${c}*\n${l.map(L).join(", ")}\n\n`;
    return (s + tip).trim();
  }
  if (style === "button") {
    s = `🎛️ *${config.botName}* (BUTTON STYLE)\n━━━━━━━━━━━━━━━━━━━━━━\n🔘 *Quick:* [ ${L("menu")} ] [ ${L("settings")} ] [ ${L("ping")} ] [ ${L("alive")} ] [ ${L("play")} ]\n━━━━━━━━━━━━━━━━━━━━━━\n\n`;
    for (const [c, l] of Object.entries(cats)) s += `❖ *${c}*\n${l.map((x) => `[ ${L(x)} ]`).join(" ")}\n\n`;
    return (s + tip).trim();
  }
  s = `⚡ *${config.botName}* ⚡\n━━━━━━━━━━━━━━━━━━━━━━\n◈ *ᴏᴡɴᴇʀ*    : ${config.ownerName}\n◈ *ᴍᴏᴅᴇ*     : ${toSmallCaps(config.mode)}\n◈ *ᴘʀᴇꜰɪx*   : \`${P}\`\n◈ *ᴘʟᴀᴛꜰᴏʀᴍ* : ${toSmallCaps(config.platform)}\n◈ *ᴅᴀᴛᴇ*     : ${date}\n◈ *ᴛɪᴍᴇ*     : ${time}\n◈ *ᴜᴘᴛɪᴍᴇ*   : ${up}\n◈ *ᴄᴏᴍᴍᴀɴᴅꜱ* : ${total}\n━━━━━━━━━━━━━━━━━━━━━━\n\n`;
  for (const [c, l] of Object.entries(cats)) {
    s += `╭───〔 *${c}* 〕───╮\n`;
    for (const x of l) s += `│ ◦ \`${P}${x}\`\n`;
    s += `╰────────────────────╯\n\n`;
  }
  return (s + tip).trim();
}
const BANNER = path.join(ASSETS_DIR, "sourajitvfx-banner.png");
const MENU_VIDEO = path.join(ASSETS_DIR, "sourajitvfx-menu.mp4");

async function sendStyledMenu(sock, chatId, m, style = config.menuStyle, only = null) {
  style = (style || "big").toLowerCase();
  const textStyle = ["image", "video", "document"].includes(style) ? "big" : style;
  const text = buildMenu(textStyle, only);
  if (!text) return sock.sendMessage(chatId, { text: `⚠️ Unknown category. Use: ${Object.keys(categories()).join(", ")}` }, { quoted: m });
  const q = { quoted: m };
  try {
    if (style === "image" && fs.existsSync(BANNER)) return await sock.sendMessage(chatId, { image: fs.readFileSync(BANNER), caption: text }, q);
    if (style === "video" && fs.existsSync(MENU_VIDEO)) return await sock.sendMessage(chatId, { video: fs.readFileSync(MENU_VIDEO), caption: text, gifPlayback: true }, q);
    if (style === "video" && fs.existsSync(BANNER)) return await sock.sendMessage(chatId, { image: fs.readFileSync(BANNER), caption: text }, q);
    if (style === "document") return await sock.sendMessage(chatId, { document: Buffer.from(text, "utf8"), mimetype: "text/plain", fileName: `${config.botName}-MENU.txt`, caption: `📄 *${config.botName} Menu*` }, q);
  } catch (e) { console.error("[MENU]", e.message); }
  return sock.sendMessage(chatId, { text }, q);
}
function settingsText() {
  const t = db.toggles, o = (b) => (b ? "ON" : "OFF");
  return `⚙️ *${config.botName} SETTINGS*\n━━━━━━━━━━━━━━━━━━━━━━\n◈ Menu style : \`${config.menuStyle.toUpperCase()}\`\n◈ Mode : *${config.mode.toUpperCase()}*\n◈ Auto status view : *${o(t.autostatusview)}*\n◈ Always online : *${o(t.alwaysonline)}*\n◈ Auto react : *${o(t.autoreaction)}*\n◈ Auto status sender : *${o(t.autostatussender)}*\n◈ Chatbot : *${o(t.chatbot)}*\n◈ Auto downloader : *${o(t.autodl)}*\n◈ Welcome / Goodbye : *${o(t.welcome)} / ${o(t.goodbye)}*\n━━━━━━━━━━━━━━━━━━━━━━\n• \`${config.prefix}setmenu <style>\`\n• \`${config.prefix}settings <name> on|off\`\n  names: autostatusview alwaysonline autoreact autostatussender chatbot autodl welcome goodbye`;
}

// =====================================================
// COMMANDS
// =====================================================
const EPHOTO_EFFECTS = ["glitchtext","writetext","advancedglow","typographytext","pixelglitch","neonglitch","flagtext","flag3dtext","deletingtext","blackpinkstyle","glowingtext","underwatertext","logomaker","cartoonstyle","papercutstyle","watercolortext","effectclouds","blackpinklogo","gradienttext","summerbeach","luxurygold","multicoloredneon","sandsummer","galaxywallpaper","1917style","makingneon","royaltext","freecreate","galaxystyle","lighteffects"];
const P_ = () => config.prefix;

// ---------- MISC ----------
def("MISC", ["menu", "list"], { usage: "menu [category|style]" }, async (c) => {
  const a = (c.args[0] || "").toLowerCase();
  if (VALID_MENU_STYLES.includes(a)) return sendStyledMenu(c.sock, c.chatId, c.m, a);
  return sendStyledMenu(c.sock, c.chatId, c.m, config.menuStyle, a || null);
});
def("MISC", "help", { usage: "help <command>" }, async (c) => {
  const n = (c.args[0] || "").toLowerCase().replace(config.prefix, "");
  const d = CMDS.get(n);
  if (!d) return c.reply(`Usage: \`${P_()}help <command>\`\nTotal commands: *${CMDS.size}* (\`${P_()}menu\`)`);
  return c.reply(`📖 *${P_()}${d.name}*\n• Category: ${d.category}\n• Usage: \`${P_()}${d.usage || d.name}\`\n• Access: ${d.sudo ? "Owner / Sudo" : d.group ? "Group admins" : "Everyone"}\n• Status: ${db.disabled.includes(d.name) ? "disabled" : "enabled"}`);
});
def("MISC", "ping", async (c) => { const t = Date.now(); const r = await c.reply("⚡ Pinging..."); return c.reply(`🏓 *Pong!* ${Date.now() - t}ms`); });
def("MISC", "runtime", (c) => c.reply(`⏱️ *Runtime:* \`${formatUptime(Date.now() - START_TIME)}\``));
def("MISC", ["repo", "sc"], (c) => c.reply(`📦 *${config.botName}*\n• Owner: ${config.ownerName}\n• Platform: ${config.platform}\n• Commands: ${CMDS.size}\n• Panel: Pair code + QR web page\n• Contact: wa.me/${numOf(config.ownerNumbers[0])}`));
def("MISC", "jid", (c) => c.reply(`🆔 *Chat:* \`${c.chatId}\`\n👤 *User:* \`${getTarget(c.m) || c.sender}\``));
def("MISC", "wame", (c) => c.reply(`🔗 https://wa.me/${numOf(getTarget(c.m) || c.sender)}`));
def("MISC", "whois", async (c) => {
  const t = getTarget(c.m) || c.sender;
  let about = "", pp = null;
  try { about = (await c.sock.fetchStatus(t))?.status || ""; } catch (_) {}
  try { pp = await c.sock.profilePictureUrl(t, "image"); } catch (_) {}
  const text = `🪪 *User Info*\n• JID: \`${t}\`\n• Number: +${numOf(t)}\n• About: ${about || "-"}\n• Role: ${config.sudoList.some((s) => numOf(s) === numOf(t)) ? "SUDO / Owner" : "Member"}`;
  return pp ? c.sock.sendMessage(c.chatId, { image: { url: pp }, caption: text }, { quoted: c.m }) : c.reply(text);
});
def("MISC", "save", async (c) => {
  const md = await getMedia(c);
  const me = c.sock.user.id.split(":")[0] + "@s.whatsapp.net";
  const target = c.sudo ? me : c.chatId;
  if (md) {
    const k = md.type;
    await c.sock.sendMessage(target, { [k]: md.buf, caption: md.node.caption || "", mimetype: md.node.mimetype }, k === "sticker" ? {} : {});
    return c.reply("💾 Saved.");
  }
  const t = getQuotedText(c.m);
  if (t) { await c.sock.sendMessage(target, { text: t }); return c.reply("💾 Saved."); }
  return c.reply("⚠️ Reply to a status / photo / video / audio / text with `" + P_() + "save`.");
});
def("MISC", "bgmbot", { usage: "bgmbot on|off" }, (c) => { db.toggles.bgmbot = onoff(c.args[0]?.toLowerCase(), db.toggles.bgmbot); saveDb(); return c.reply(`🎵 BGM bot: *${db.toggles.bgmbot ? "ON" : "OFF"}* (when a message equals a keyword, the song plays). Add keywords with \`${P_()}bgmbox add <keyword> <song name>\``); });
def("MISC", "bgmbox", { usage: "bgmbox add <keyword> <song>|del <keyword>|list" }, async (c) => {
  const [op, kw, ...rest] = c.args;
  if (op === "add" && kw && rest.length) { db.bgm[kw.toLowerCase()] = rest.join(" "); saveDb(); return c.reply(`✅ BGM keyword *${kw}* → ${rest.join(" ")}`); }
  if (op === "del" && kw) { delete db.bgm[kw.toLowerCase()]; saveDb(); return c.reply("🗑️ Removed."); }
  const l = Object.entries(db.bgm);
  return c.reply(l.length ? "🎶 *BGM list*\n" + l.map(([k, v]) => `• ${k} → ${v}`).join("\n") : `No BGM keywords. Use \`${P_()}bgmbox add hi Faded\``);
});

// ---------- APP (owner only) ----------
def("APP", "mode", { sudo: true, usage: "mode public|private" }, (c) => {
  const n = c.args[0]?.toLowerCase();
  if (!["public", "private"].includes(n)) return c.reply(`⚙️ Mode: *${config.mode}*\nUse \`${P_()}mode public|private\``);
  config.mode = n; saveDb(); return c.reply(`✅ Mode: *${n.toUpperCase()}*`);
});
def("APP", "platform", (c) => c.reply(`🖥️ *Platform:* ${config.platform}\n*Node:* ${process.version}\n*RAM:* ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`));
def("APP", "restart", { sudo: true }, async (c) => { await c.reply("♻️ Restarting..."); setTimeout(() => process.exit(0), 800); });
def("APP", "update", { sudo: true }, (c) => c.reply(`✅ *${config.botName}* v2.0 — ${CMDS.size} commands active. Redeploy your repo to update code.`));
def("APP", "setvar", { sudo: true, usage: "setvar KEY value" }, (c) => {
  const [k, ...v] = c.args; if (!k || !v.length) return c.reply(`Usage: \`${P_()}setvar KEY VALUE\``);
  config.vars[k.toUpperCase()] = v.join(" "); saveDb(); return c.reply(`✅ \`${k.toUpperCase()}\` = \`${v.join(" ")}\``);
});
def("APP", "getvar", { sudo: true }, (c) => { const k = c.args[0]?.toUpperCase(); if (!k) return c.reply(`Usage: \`${P_()}getvar KEY\``); return c.reply(`📌 \`${k}\` = \`${config.vars[k] ?? "NOT_SET"}\``); });
def("APP", "delvar", { sudo: true }, (c) => { const k = c.args[0]?.toUpperCase(); if (!k || !(k in config.vars)) return c.reply("⚠️ Variable not found."); delete config.vars[k]; saveDb(); return c.reply(`🗑️ Deleted \`${k}\``); });
def("APP", "getallvars", { sudo: true }, (c) => { const e = Object.entries(config.vars); return c.reply(e.length ? "📋 *Vars*\n" + e.map(([k, v]) => `• ${k}: \`${v}\``).join("\n") : "📋 No variables set."); });
def("APP", "setsudo", { sudo: true, usage: "setsudo <number>|reply" }, (c) => {
  const num = numOf(getTarget(c.m)) || cleanNumber(c.args.join(""));
  if (!num) return c.reply(`Usage: \`${P_()}setsudo 919876543210\` or reply/mention`);
  const j = num + "@s.whatsapp.net"; if (!config.sudoList.includes(j)) config.sudoList.push(j); saveDb(); return c.reply(`✅ +${num} added to SUDO.`);
});
def("APP", "delsudo", { sudo: true }, (c) => {
  const num = numOf(getTarget(c.m)) || cleanNumber(c.args.join(""));
  if (!num) return c.reply(`Usage: \`${P_()}delsudo 919876543210\``);
  if (config.ownerNumbers.some((o) => numOf(o) === num)) return c.reply("🚫 Cannot remove the owner.");
  config.sudoList = config.sudoList.filter((s) => numOf(s) !== num); saveDb(); return c.reply(`🗑️ +${num} removed from SUDO.`);
});
def("APP", "getsudo", { sudo: true }, (c) => c.reply("👑 *SUDO users*\n" + config.sudoList.map((s) => `• +${numOf(s)}`).join("\n")));

// ---------- AI ----------
async function askGpt(prompt) {
  const r = await apiGet("/ai/gpt", { prompt });
  return typeof r === "string" ? r : r.response || r.answer || JSON.stringify(r);
}
def("AI", ["gpt", "ai", "ask"], { usage: "gpt <question>" }, async (c) => {
  const q = c.text || getQuotedText(c.m);
  if (!q) return c.reply(`Usage: \`${P_()}gpt your question\``);
  return c.reply("🤖 " + (await askGpt(q)));
});
def("AI", "chatbot", { sudo: true, usage: "chatbot on|off" }, (c) => { db.toggles.chatbot = onoff(c.args[0]?.toLowerCase(), db.toggles.chatbot); saveDb(); return c.reply(`🤖 AI chatbot: *${db.toggles.chatbot ? "ENABLED" : "DISABLED"}* (replies to private chats)`); });
def("AI", "img", { usage: "img <prompt>" }, async (c) => {
  if (!c.text) return c.reply(`Usage: \`${P_()}img a cat in space\``);
  const buf = await fetchBuffer("https://image.pollinations.ai/prompt/" + encodeURIComponent(c.text) + "?width=1024&height=1024&nologo=true", 120000);
  return c.sock.sendMessage(c.chatId, { image: buf, caption: `🖼️ ${c.text}` }, { quoted: c.m });
});
def("AI", "lyrics", { usage: "lyrics <song>" }, async (c) => {
  if (!c.text) return c.reply(`Usage: \`${P_()}lyrics faded\``);
  const r = await apiGet("/lyrics/search", { q: c.text });
  const list = (r.results || []).slice(0, 8);
  if (!list.length) return c.reply("❌ No results.");
  let out = `🎼 *Lyrics search:* ${c.text}\n\n` + list.map((x, i) => `${i + 1}. *${x.title}* — ${x.artist}${x.album ? ` (${x.album})` : ""}`).join("\n");
  try {
    const f = list[0];
    const { data } = await axios.get(`https://api.lyrics.ovh/v1/${encodeURIComponent(f.artist)}/${encodeURIComponent(f.title)}`, { timeout: 15000 });
    if (data?.lyrics) out += `\n\n━━━━━━━━━━━━\n🎤 *${f.title} — ${f.artist}*\n\n${String(data.lyrics).trim().slice(0, 3500)}`;
  } catch (_) {}
  const cover = list[0].cover;
  return cover ? c.sock.sendMessage(c.chatId, { image: { url: cover }, caption: out }, { quoted: c.m }) : c.reply(out);
});

// ---------- YOUTUBE ----------
async function ytSong(c, q, asDoc = false) {
  const r = await apiGet("/downloader/ytplay", { q });
  const info = `🎵 *${r.title}*\n👤 ${r.channel || "-"}\n⏱️ ${r.duration || "-"}  👁️ ${r.views ?? "-"}\n🔗 ${r.youtube_url || ""}`;
  if (r.thumbnail) await c.sock.sendMessage(c.chatId, { image: { url: r.thumbnail }, caption: info }, { quoted: c.m }).catch(() => {});
  else await c.reply(info);
  if (!r.download_url) throw new Error("No audio link from API");
  return sendMediaUrl(c.sock, c.chatId, asDoc ? "document" : "audio", r.download_url, c.m, { fileName: `${r.title}.mp3`, mimetype: "audio/mpeg" });
}
async function ytVid(c, q) {
  const r = await apiGet("/downloader/ytvideo", { q });
  if (!r.download_url) throw new Error("No video link from API");
  return sendMediaUrl(c.sock, c.chatId, "video", r.download_url, c.m, { caption: `🎬 *${r.title}*\n👤 ${r.channel || "-"} • ⏱️ ${r.duration || "-"}`, fileName: `${r.title}.mp4`, mimetype: "video/mp4" });
}
const needQ = (c, w) => (c.text || getQuotedText(c.m) || (c.reply(`Usage: \`${P_()}${c.cmd} ${w}\``), null));
def("YOUTUBE", ["play", "song"], { usage: "play <song name>" }, async (c) => { const q = needQ(c, "song name"); if (q) return ytSong(c, q); });
def("YOUTUBE", "yta", { usage: "yta <youtube url>" }, async (c) => { const q = needQ(c, "youtube link"); if (q) return ytSong(c, q); });
def("YOUTUBE", ["video", "ytv", "ytmp4"], { usage: "video <name or youtube url>" }, async (c) => { const q = needQ(c, "video name or link"); if (q) return ytVid(c, q); });
def("YOUTUBE", "yts", { usage: "yts <query>" }, async (c) => {
  const q = needQ(c, "query"); if (!q) return;
  const yts = require("yt-search");
  const r = await yts(q);
  const v = (r.videos || []).slice(0, 10);
  if (!v.length) return c.reply("❌ No results.");
  return c.reply(`🔎 *YouTube:* ${q}\n\n` + v.map((x, i) => `${i + 1}. *${x.title}*\n   ⏱️ ${x.timestamp} • 👁️ ${x.views}\n   ${x.url}`).join("\n\n") + `\n\nUse \`${P_()}yta <url>\` or \`${P_()}ytv <url>\``);
});
def("YOUTUBE", "autodl", { sudo: true, usage: "autodl on|off" }, (c) => { db.toggles.autodl = onoff(c.args[0]?.toLowerCase(), db.toggles.autodl); saveDb(); return c.reply(`📥 Auto downloader (YouTube / Instagram links): *${db.toggles.autodl ? "ON" : "OFF"}*`); });
def("YOUTUBE", ["ytlogin", "ytlogout"], (c) => c.reply("✅ No YouTube login is needed — downloads run through the built-in API."));

// ---------- DOWNLOADER ----------
function sendDlResult(c, r) {
  const u = pickUrl(r);
  if (!u) throw new Error("No media found for that link");
  const isImg = r?.type === "image" || /\.(jpe?g|png|webp)(\?|$)/i.test(u);
  return sendMediaUrl(c.sock, c.chatId, isImg ? "image" : "video", u, c.m, { caption: `✅ ${config.botName}` });
}
function dlCmd(names, ep, label) {
  def("DOWNLOADER", names, { usage: `${[].concat(names)[0]} <${label} link>` }, async (c) => {
    const url = c.args.find(isUrl) || getQuotedText(c.m).split(/\s+/).find(isUrl);
    if (!url) return c.reply(`Usage: \`${P_()}${c.cmd} <${label} link>\``);
    await c.reply("⏳ Downloading...");
    return sendDlResult(c, await apiGet(ep, { url }));
  });
}
dlCmd(["insta", "ig", "instagram"], "/downloader/instagram", "instagram");
dlCmd("fb", "/downloader/facebook", "facebook");
dlCmd("ts", "/downloader/tiktok", "tiktok");
dlCmd("pintrest", "/downloader/pinterest", "pinterest");
dlCmd("terabox", "/downloader/terabox", "terabox");
def("DOWNLOADER", "gitclone", { usage: "gitclone <github repo url>" }, async (c) => {
  let url = c.args.find(isUrl);
  if (!url) return c.reply(`Usage: \`${P_()}gitclone https://github.com/user/repo\``);
  const r = await apiGet("/downloader/github", { url });
  await c.reply(`📦 *${r.user}/${r.repo}* — sending zip...`);
  return sendMediaUrl(c.sock, c.chatId, "document", r.zip_url, c.m, { fileName: r.filename || `${r.repo}.zip`, mimetype: "application/zip", caption: r.repo_url });
});
def("DOWNLOADER", "settings", { sudo: true, usage: "settings [name on|off]" }, async (c) => {
  const key = (c.args[0] || "").toLowerCase();
  if (!key) return c.reply(settingsText());
  const map = { autostatusview: "autostatusview", statusview: "autostatusview", alwaysonline: "alwaysonline", online: "alwaysonline", autoreact: "autoreaction", autoreaction: "autoreaction", autostatussender: "autostatussender", statussender: "autostatussender", chatbot: "chatbot", autodl: "autodl", welcome: "welcome", goodbye: "goodbye" };
  const k = map[key];
  if (!k) return c.reply(settingsText());
  db.toggles[k] = onoff(c.args[1]?.toLowerCase(), db.toggles[k]); saveDb();
  if (k === "alwaysonline" && db.toggles[k]) c.sock.sendPresenceUpdate("available").catch(() => {});
  return c.reply(`✅ *${k}* is now *${db.toggles[k] ? "ON" : "OFF"}*`);
});

// ---------- EPHOTO ----------
async function ephoto(c, effect, text) {
  if (!text) return c.reply(`Usage: \`${P_()}${effect} Sourajitvfx\``);
  await c.reply("🎨 Creating...");
  const r = await apiGet("/tools/ephoto", { effect, text });
  if (!r.image_url) throw new Error("No image returned");
  return c.sock.sendMessage(c.chatId, { image: { url: r.image_url }, caption: `🎨 *${r.effect || effect}* • ${r.category || ""}\n${config.botName}` }, { quoted: c.m });
}
def("EPHOTO", ["ephoto", "effects"], { usage: "ephoto <effect> <text>" }, async (c) => {
  if (c.args.length >= 2 && EPHOTO_EFFECTS.includes(c.args[0].toLowerCase())) return ephoto(c, c.args[0].toLowerCase(), c.args.slice(1).join(" "));
  let out = `🎨 *Ephoto effects (${EPHOTO_EFFECTS.length})*\nUse: \`${P_()}ephoto <effect> <text>\` or \`${P_()}<effect> <text>\`\n\n`;
  try {
    const r = await apiGet("/tools/ephoto/categories", {}, 20000);
    for (const g of r.categories) out += `*${g.category}*\n${g.effects.map((e) => P_() + e).join(" ")}\n\n`;
  } catch (_) { out += EPHOTO_EFFECTS.map((e) => P_() + e).join(" "); }
  return c.reply(out.trim());
});
for (const e of EPHOTO_EFFECTS) def("EPHOTO", e, { usage: `${e} <text>` }, (c) => ephoto(c, e, c.text));

// ---------- CONVERTERS ----------
const needMedia = async (c, types, hint) => {
  const md = await getMedia(c, types);
  if (!md) { await c.reply(`⚠️ Reply to ${hint} with \`${P_()}${c.cmd}\`.`); return null; }
  return md;
};
const sendAudio = (c, buf, ptt = false) => c.sock.sendMessage(c.chatId, { audio: buf, mimetype: "audio/mpeg", ptt }, { quoted: c.m });
function audioFx(names, filter, usage) {
  def("CONVERTERS", names, { usage }, async (c) => {
    const md = await needMedia(c, ["audio", "video"], "an audio / voice note / video");
    if (!md) return;
    let f = typeof filter === "function" ? filter(c) : filter;
    const out = await ffmpeg(md.buf, md.type === "video" ? "mp4" : "ogg", ["-vn", "-af", f, "-b:a", "128k"], "mp3");
    return sendAudio(c, out);
  });
}
audioFx("bass", "bass=g=22,volume=1.2", "bass");
audioFx("blow", "bass=g=30,acrusher=level_in=4:level_out=6:bits=8:mode=log:aa=1,volume=1.4", "blow");
audioFx("deep", "asetrate=44100*0.78,aresample=44100,bass=g=8", "deep");
audioFx("fat", "asetrate=44100*0.88,aresample=44100,bass=g=12", "fat");
audioFx("fast", "atempo=1.5", "fast");
audioFx("slow", "atempo=0.75", "slow");
audioFx("nightcore", "asetrate=44100*1.25,aresample=44100", "nightcore");
audioFx("squirrel", "asetrate=44100*1.7,aresample=44100", "squirrel");
audioFx("mixify", "aecho=0.8:0.9:1000:0.3,bass=g=10,stereotools=mlev=0.9", "mixify");
audioFx("speed", (c) => { let x = parseFloat(c.args[0]) || 1.5; x = Math.min(4, Math.max(0.5, x)); return `atempo=${x}`; }, "speed <0.5-4>");
def("CONVERTERS", "reverse", async (c) => {
  const md = await needMedia(c, ["audio", "video"], "an audio or video"); if (!md) return;
  if (md.type === "audio") return sendAudio(c, await ffmpeg(md.buf, "ogg", ["-af", "areverse"], "mp3"));
  const out = await ffmpeg(md.buf, "mp4", ["-vf", "reverse", "-af", "areverse", "-preset", "veryfast"], "mp4");
  return c.sock.sendMessage(c.chatId, { video: out }, { quoted: c.m });
});
def("CONVERTERS", "mp3", async (c) => {
  const md = await needMedia(c, ["audio", "video", "document"], "a video / audio"); if (!md) return;
  return sendAudio(c, await ffmpeg(md.buf, md.type === "audio" ? "ogg" : "mp4", ["-vn", "-b:a", "128k"], "mp3"));
});
def("CONVERTERS", "mp4", async (c) => {
  const md = await needMedia(c, ["video", "sticker", "document"], "a gif / video / animated sticker"); if (!md) return;
  const out = await ffmpeg(md.buf, md.type === "sticker" ? "webp" : "mp4", ["-movflags", "faststart", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-preset", "veryfast"], "mp4");
  return c.sock.sendMessage(c.chatId, { video: out }, { quoted: c.m });
});
def("CONVERTERS", "gif", async (c) => {
  const md = await needMedia(c, ["video", "sticker"], "a video"); if (!md) return;
  const out = await ffmpeg(md.buf, md.type === "sticker" ? "webp" : "mp4", ["-an", "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-preset", "veryfast"], "mp4");
  return c.sock.sendMessage(c.chatId, { video: out, gifPlayback: true }, { quoted: c.m });
});
def("CONVERTERS", "photo", async (c) => {
  const md = await needMedia(c, ["sticker"], "a sticker"); if (!md) return;
  return c.sock.sendMessage(c.chatId, { image: await ffmpeg(md.buf, "webp", ["-frames:v", "1"], "png") }, { quoted: c.m });
});
def("CONVERTERS", "sticker", { usage: "sticker [pack|author]" }, async (c) => {
  const md = await needMedia(c, ["image", "video", "sticker"], "an image / video"); if (!md) return;
  const [pk, au] = c.text.split("|").map((x) => x.trim());
  const out = md.type === "sticker" ? await addExif(md.buf, pk || config.packName, au || config.packAuthor) : await makeSticker(md.buf, md.type === "video", pk || config.packName, au || config.packAuthor);
  return c.sock.sendMessage(c.chatId, { sticker: out }, { quoted: c.m });
});
def("CONVERTERS", "take", { usage: "take <pack>|<author>" }, async (c) => {
  const md = await needMedia(c, ["sticker"], "a sticker"); if (!md) return;
  const [pk, au] = (c.text || `${config.packName}|${c.senderNum}`).split("|").map((x) => x.trim());
  return c.sock.sendMessage(c.chatId, { sticker: await addExif(md.buf, pk, au || config.packAuthor) }, { quoted: c.m });
});
async function audioToVideo(c, vfilter) {
  const md = await needMedia(c, ["audio"], "an audio"); if (!md) return;
  const i = tmpFile("ogg"), o = tmpFile("mp4"); fs.writeFileSync(i, md.buf);
  try {
    const args = vfilter
      ? ["-y", "-i", i, "-filter_complex", vfilter, "-map", "[v]", "-map", "0:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-preset", "veryfast", "-shortest", o]
      : ["-y", "-f", "lavfi", "-i", "color=c=black:s=640x360:r=15", "-i", i, "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-preset", "veryfast", o];
    await run("ffmpeg", args);
    return c.sock.sendMessage(c.chatId, { video: fs.readFileSync(o) }, { quoted: c.m });
  } finally { rm(i, o); }
}
def("CONVERTERS", "black", (c) => audioToVideo(c, null));
def("CONVERTERS", "rotate", { usage: "rotate [90|180|270]" }, async (c) => {
  const md = await needMedia(c, ["image", "video"], "an image / video"); if (!md) return;
  const d = { 90: "transpose=1", 180: "transpose=1,transpose=1", 270: "transpose=2" }[c.args[0]] || "transpose=1";
  if (md.type === "image") return c.sock.sendMessage(c.chatId, { image: await ffmpeg(md.buf, "jpg", ["-vf", d], "jpg") }, { quoted: c.m });
  return c.sock.sendMessage(c.chatId, { video: await ffmpeg(md.buf, "mp4", ["-vf", d, "-preset", "veryfast"], "mp4") }, { quoted: c.m });
});
def("CONVERTERS", "trim", { usage: "trim <start> <end>  e.g. trim 5 20" }, async (c) => {
  const [a, b] = c.args;
  if (!a || !b) return c.reply(`Usage: \`${P_()}trim 5 20\` (seconds) while replying to audio/video`);
  const md = await needMedia(c, ["audio", "video"], "an audio / video"); if (!md) return;
  const args = ["-ss", a, "-to", b];
  if (md.type === "audio") return sendAudio(c, await ffmpeg(md.buf, "ogg", [...args, "-b:a", "128k"], "mp3"));
  return c.sock.sendMessage(c.chatId, { video: await ffmpeg(md.buf, "mp4", [...args, "-preset", "veryfast"], "mp4") }, { quoted: c.m });
});
def("CONVERTERS", "vv", async (c) => {
  const ci = getCtx(unwrap(c.m.message));
  const q = ci?.quotedMessage;
  const md = q && mediaTypeOf(q);
  if (!md) return c.reply(`⚠️ Reply to a view-once photo / video / voice with \`${P_()}vv\``);
  const buf = await downloadNode(md.node, md.type);
  return c.sock.sendMessage(c.chatId, { [md.type]: buf, caption: md.node.caption || "", mimetype: md.node.mimetype }, { quoted: c.m });
});
def("CONVERTERS", "url", async (c) => {
  const md = await needMedia(c, null, "a photo / video / audio / file"); if (!md) return;
  const form = new FormData();
  form.append("reqtype", "fileupload");
  form.append("fileToUpload", new Blob([md.buf]), `file_${Date.now()}.${(md.node.mimetype || "bin").split("/")[1]?.split(";")[0] || "bin"}`);
  const { data } = await axios.post("https://catbox.moe/user/api.php", form, { timeout: 120000 });
  if (!/^https?:/.test(String(data))) throw new Error("Upload failed");
  return c.reply(`🔗 ${String(data).trim()}`);
});
const TTS = async (c) => {
  const t = c.text || getQuotedText(c.m);
  if (!t) return c.reply(`Usage: \`${P_()}${c.cmd} hello world\` (add language first: \`${P_()}${c.cmd} hi namaste\`)`);
  let lang = "en", txt = t;
  const f = t.split(" ")[0].toLowerCase();
  if (/^[a-z]{2}(-[a-z]{2})?$/i.test(f) && t.includes(" ")) { lang = f; txt = t.slice(f.length).trim(); }
  const buf = await fetchBuffer(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(txt.slice(0, 200))}`, 30000);
  return sendAudio(c, buf, true);
};
def("CONVERTERS", "tts", { usage: "tts [lang] <text>" }, TTS);
def("CONVERTERS", "say", { usage: "say [lang] <text>" }, TTS);
const FANCY = {
  bold: [0x1d5d4, 0x1d5ee, 0x1d7ec], script: [0x1d4d0, 0x1d4ea, 0x1d7ce], mono: [0x1d670, 0x1d68a, 0x1d7f6], double: [0x1d538, 0x1d552, 0x1d7d8],
};
const fancyMap = (s, [U, L, D]) => [...s].map((ch) => { const k = ch.charCodeAt(0); return k >= 65 && k <= 90 ? String.fromCodePoint(U + k - 65) : k >= 97 && k <= 122 ? String.fromCodePoint(L + k - 97) : k >= 48 && k <= 57 ? String.fromCodePoint(D + k - 48) : ch; }).join("");
def("CONVERTERS", "fancy", { usage: "fancy <text>" }, (c) => {
  const t = c.text || getQuotedText(c.m); if (!t) return c.reply(`Usage: \`${P_()}fancy your text\``);
  return c.reply([...Object.entries(FANCY).map(([k, v]) => `${k}: ${fancyMap(t, v)}`), `smallcaps: ${toSmallCaps(t)}`, `flip: ${[...t].reverse().join("")}`, `spaced: ${[...t].join(" ")}`].join("\n"));
});
def("CONVERTERS", "rep", { usage: "rep <times 1-10> <text>" }, (c) => {
  const n = Math.min(10, Math.max(1, parseInt(c.args[0]) || 0)); const t = c.args.slice(1).join(" ");
  if (!n || !t) return c.reply(`Usage: \`${P_()}rep 3 hello\``);
  return c.reply(Array(n).fill(t).join("\n"));
});

// ---------- PDF ----------
def("PDF CONVERTERS", "addtext", { usage: "addtext <text>" }, (c) => {
  const t = c.text || getQuotedText(c.m); if (!t) return c.reply(`Usage: \`${P_()}addtext your text\``);
  const l = state.pdfPages.get(c.sender) || []; l.push({ type: "text", content: t }); state.pdfPages.set(c.sender, l);
  return c.reply(`📄 Text page added (${l.length} queued). Send \`${P_()}pdf\` to build.`);
});
def("PDF CONVERTERS", "addimg", async (c) => {
  const md = await needMedia(c, ["image"], "an image"); if (!md) return;
  const l = state.pdfPages.get(c.sender) || []; l.push({ type: "image", content: md.buf }); state.pdfPages.set(c.sender, l);
  return c.reply(`🖼️ Image added (${l.length} queued). Send \`${P_()}pdf\` to build.`);
});
def("PDF CONVERTERS", "clearpdf", (c) => { state.pdfPages.delete(c.sender); return c.reply("🧹 PDF queue cleared."); });
def("PDF CONVERTERS", "pdf", { usage: "pdf [file name]" }, async (c) => {
  const l = state.pdfPages.get(c.sender) || [];
  if (!l.length) return c.reply(`⚠️ Queue empty. Use \`${P_()}addtext\` / \`${P_()}addimg\` first.`);
  const PDFDocument = require("pdfkit");
  const doc = new PDFDocument({ autoFirstPage: false, margin: 50 });
  const chunks = []; doc.on("data", (d) => chunks.push(d));
  const done = new Promise((r) => doc.on("end", r));
  for (const p of l) {
    doc.addPage();
    if (p.type === "text") doc.fontSize(14).text(p.content, { align: "left" });
    else { try { doc.image(await ffmpeg(p.content, "jpg", ["-frames:v", "1"], "png"), { fit: [495, 740], align: "center", valign: "center" }); } catch (_) { doc.text("[image error]"); } }
  }
  doc.end(); await done;
  state.pdfPages.delete(c.sender);
  const name = (c.text || "SOURAJITVFX").replace(/[^\w-]/g, "_");
  return c.sock.sendMessage(c.chatId, { document: Buffer.concat(chunks), mimetype: "application/pdf", fileName: name + ".pdf" }, { quoted: c.m });
});

// ---------- SCHEDULE (daily, IST) ----------
const schedCmd = (c) => {
  const [t, ...rest] = c.args; const text = rest.join(" ");
  if (!/^\d{1,2}:\d{2}$/.test(t || "") || !text) return c.reply(`Usage: \`${P_()}${c.cmd} 18:00 Good evening!\` (24h IST, repeats daily)`);
  const [h, mi] = t.split(":").map(Number);
  if (h > 23 || mi > 59) return c.reply("⚠️ Invalid time.");
  const id = (db.schedules.reduce((a, s) => Math.max(a, s.id), 0)) + 1;
  db.schedules.push({ id, chatId: c.chatId, time: `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`, text, last: "" }); saveDb();
  return c.reply(`⏰ Schedule *#${id}* saved: ${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")} IST → "${text}"`);
};
def("SCHEDULE", ["schedule", "setschedule"], { sudo: true, usage: "schedule HH:MM text" }, schedCmd);
def("SCHEDULE", "getschedule", { sudo: true }, (c) => { const l = db.schedules.filter((s) => s.chatId === c.chatId); return c.reply(l.length ? "🗓️ *Schedules*\n" + l.map((s) => `#${s.id} ${s.time} — ${s.text}`).join("\n") : "📭 No schedules in this chat."); });
def("SCHEDULE", ["delschedule", "deleteschedule"], { sudo: true, usage: "delschedule <id>" }, (c) => {
  const id = Number(c.args[0]); const n = db.schedules.length;
  db.schedules = db.schedules.filter((s) => !(s.id === id && s.chatId === c.chatId)); saveDb();
  return c.reply(n === db.schedules.length ? "⚠️ Schedule not found." : `🗑️ Schedule #${id} removed.`);
});
function runSchedules(sock) {
  const { hm, date } = getISTDateTime();
  for (const s of db.schedules) if (s.time === hm && s.last !== date) { s.last = date; saveDb(); sock.sendMessage(s.chatId, { text: s.text }).catch(() => {}); }
}

// ---------- UTILITY (filters) ----------
const fkey = (c, w, g) => (g ? `global:${w}` : `chat:${c.chatId}:${w}`);
const addFilter = (g) => (c) => { const [w, ...r] = c.args; if (!w || !r.length) return c.reply(`Usage: \`${P_()}${c.cmd} keyword reply text\``); db.filters[fkey(c, w.toLowerCase(), g)] = r.join(" "); saveDb(); return c.reply(`✅ Filter *${w}* added${g ? " (all chats)" : ""}.`); };
const delFilter = (g) => (c) => { const w = c.args[0]?.toLowerCase(); if (!w) return c.reply(`Usage: \`${P_()}${c.cmd} keyword\``); const had = delete db.filters[fkey(c, w, g)]; saveDb(); return c.reply(`🗑️ Filter *${w}* removed.`); };
const listFilters = (g) => (c) => { const pre = g ? "global:" : `chat:${c.chatId}:`; const l = Object.entries(db.filters).filter(([k]) => k.startsWith(pre)); return c.reply(l.length ? `🔍 *${g ? "Global" : "Chat"} filters*\n` + l.map(([k, v]) => `• ${k.slice(pre.length)} → ${v}`).join("\n") : "📭 No filters."); };
const clearFilters = (g) => (c) => { const pre = g ? "global:" : `chat:${c.chatId}:`; for (const k of Object.keys(db.filters)) if (k.startsWith(pre)) delete db.filters[k]; saveDb(); return c.reply("🧹 Filters cleared."); };
def("UTILITY", "filter", { sudo: true, usage: "filter word reply" }, addFilter(false));
def("UTILITY", "gfilter", { sudo: true, usage: "gfilter word reply (all chats)" }, addFilter(true));
def("UTILITY", "cfilter", { sudo: true, usage: "cfilter  (list chat filters)" }, listFilters(false));
def("UTILITY", "dfilter", { sudo: true, usage: "dfilter  (list global filters)" }, listFilters(true));
def("UTILITY", "stop", { sudo: true, usage: "stop word" }, delFilter(false));
def("UTILITY", "gstop", { sudo: true, usage: "gstop word" }, delFilter(true));
def("UTILITY", "cstop", { sudo: true, usage: "cstop (clear chat filters)" }, clearFilters(false));
def("UTILITY", "dstop", { sudo: true, usage: "dstop (clear global filters)" }, clearFilters(true));
const sha = (m) => { const s = unwrap(getCtx(unwrap(m.message))?.quotedMessage)?.stickerMessage; return s?.fileSha256 ? Buffer.from(s.fileSha256).toString("base64") : null; };
def("UTILITY", "stickcmd", { sudo: true, usage: "stickcmd <command> (reply to sticker)" }, (c) => {
  const k = sha(c.m), t = c.args[0]?.toLowerCase();
  if (!k || !t || !CMDS.has(t)) return c.reply(`Usage: reply to a sticker with \`${P_()}stickcmd menu\``);
  db.stickcmd[k] = t; saveDb(); return c.reply(`🎨 Sticker → \`${P_()}${t}\``);
});
def("UTILITY", "unstick", { sudo: true }, (c) => { const k = sha(c.m); if (!k || !db.stickcmd[k]) return c.reply("⚠️ Reply to a mapped sticker."); delete db.stickcmd[k]; saveDb(); return c.reply("🗑️ Sticker command removed."); });
def("UTILITY", "getstick", { sudo: true }, (c) => { const l = Object.values(db.stickcmd); return c.reply(l.length ? "🎨 *Sticker commands*\n" + l.map((x) => `• ${P_()}${x}`).join("\n") : "📭 None."); });

// ---------- TOOLS ----------
def("TOOLS", "alive", (c) => { const { date, time } = getISTDateTime(); return c.reply(`🟢 *${config.botName} is alive!*\n• Owner: ${config.ownerName}\n• Uptime: ${formatUptime(Date.now() - START_TIME)}\n• Commands: ${CMDS.size}\n• ${date} | ${time}`); });
const toggleCmd = (name, key, label) => def("TOOLS", name, { sudo: true, usage: `${name} on|off` }, (c) => {
  db.toggles[key] = onoff(c.args[0]?.toLowerCase(), db.toggles[key]); saveDb();
  if (key === "alwaysonline" && db.toggles[key]) c.sock.sendPresenceUpdate("available").catch(() => {});
  return c.reply(`${label} is now *${db.toggles[key] ? "ON" : "OFF"}*`);
});
toggleCmd("alwaysonline", "alwaysonline", "🟢 Always online");
toggleCmd("autostatussender", "autostatussender", "📤 Auto status sender");
toggleCmd("autostatusview", "autostatusview", "👁️ Auto status view");
toggleCmd("autoreaction", "autoreaction", "⚡ Auto reaction");
def("TOOLS", "setmenu", { sudo: true, usage: "setmenu <style>" }, async (c) => {
  const ch = c.args[0]?.toLowerCase();
  if (!VALID_MENU_STYLES.includes(ch)) return c.reply(`🎨 Current: *${config.menuStyle.toUpperCase()}*\nAvailable: \`${VALID_MENU_STYLES.join(" | ")}\`\nUse \`${P_()}setmenu <style>\``);
  config.menuStyle = ch; saveDb(); await c.reply(`✅ Menu style: *${ch.toUpperCase()}*`);
  return sendStyledMenu(c.sock, c.chatId, c.m, ch);
});
def("TOOLS", ["setcmd"], { sudo: true, usage: "setcmd <command> (reply to sticker)" }, (c) => CMDS.get("stickcmd").fn(c));
def("TOOLS", "delcmd", { sudo: true, usage: "delcmd (reply to sticker)" }, (c) => CMDS.get("unstick").fn(c));
def("TOOLS", "listcmd", (c) => { const x = categories(); return c.reply(`📜 *${CMDS.size} commands*\n` + Object.entries(x).map(([k, v]) => `• ${k}: ${v.length}`).join("\n") + `\n\nSee \`${P_()}menu\``); });
def("TOOLS", "time", { usage: "time [Timezone e.g. Asia/Tokyo]" }, (c) => {
  const tz = c.args[0] || "Asia/Kolkata";
  try { const { date, time } = getISTDateTime(tz); return c.reply(`🕒 *${tz}*\n${date} • ${time}`); } catch (_) { return c.reply("⚠️ Invalid timezone. Example: `Asia/Kolkata`, `America/New_York`"); }
});
def("TOOLS", "trt", { usage: "trt <lang> <text> (or reply)" }, async (c) => {
  let lang = "en", t = c.text;
  if (c.args[0] && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(c.args[0])) { lang = c.args[0]; t = c.args.slice(1).join(" "); }
  t = t || getQuotedText(c.m);
  if (!t) return c.reply(`Usage: \`${P_()}trt hi Hello\` or reply to a message with \`${P_()}trt hi\``);
  const { data } = await axios.get("https://translate.googleapis.com/translate_a/single", { params: { client: "gtx", sl: "auto", tl: lang, dt: "t", q: t }, timeout: 20000 });
  return c.reply(`🌐 *${lang}*\n${data[0].map((x) => x[0]).join("")}`);
});
def("TOOLS", "quoted", async (c) => {
  const ci = getCtx(unwrap(c.m.message));
  const q = unwrap(ci?.quotedMessage);
  const inner = getCtx(q)?.quotedMessage;
  if (!inner) return c.reply("⚠️ Reply to a message that itself is a reply.");
  const md = mediaTypeOf(inner);
  if (md) return c.sock.sendMessage(c.chatId, { [md.type]: await downloadNode(md.node, md.type), caption: md.node.caption || "" }, { quoted: c.m });
  return c.reply(getText(unwrap(inner)) || "⚠️ Unsupported message.");
});
def("TOOLS", "mention", { usage: "mention on|off  /  mention @user" }, async (c) => {
  const t = getTarget(c.m);
  const a = c.args[0]?.toLowerCase();
  if (a === "on" || a === "off") { db.toggles.mention = a === "on"; saveDb(); return c.reply(`📣 Reply when bot is mentioned: *${a.toUpperCase()}*`); }
  const who = t || c.sender;
  return c.sock.sendMessage(c.chatId, { text: `📣 @${numOf(who)} ${c.args.filter((x) => !x.startsWith("@")).join(" ")}`.trim(), mentions: [who] }, { quoted: c.m });
});
const vidFx = (names, args, usage, forceAudioFilter) => def("TOOLS", names, { usage }, async (c) => {
  const md = await needMedia(c, ["video", "image"], "a video"); if (!md) return;
  const out = await ffmpeg(md.buf, md.type === "image" ? "jpg" : "mp4", typeof args === "function" ? args(md) : args, "mp4");
  return c.sock.sendMessage(c.chatId, { video: out }, { quoted: c.m });
});
const FINAL = ["-pix_fmt", "yuv420p", "-preset", "veryfast"];
vidFx("slowmo", ["-filter_complex", "[0:v]setpts=2.0*PTS[v];[0:a]atempo=0.5[a]", "-map", "[v]", "-map", "[a]?", ...FINAL].filter(Boolean), "slowmo");
vidFx("interp", ["-vf", "minterpolate=fps=60:mi_mode=blend,scale=trunc(iw/2)*2:trunc(ih/2)*2", ...FINAL], "interp");
vidFx("quartered", ["-filter_complex", "[0:v]scale=320:-2,split=4[a][b][c][d];[a][b]hstack[t];[c][d]hstack[u];[t][u]vstack[v]", "-map", "[v]", "-map", "0:a?", ...FINAL], "quartered");
vidFx("vmix", ["-filter_complex", "[0:v]split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0[v]", "-map", "[v]", ...FINAL], "vmix");
def("TOOLS", "avmix", (c) => audioToVideo(c, "[0:a]showwaves=s=640x360:mode=cline:colors=0x00f5d4:rate=15,format=yuv420p[v]"));

// ---------- SUDO ----------
const sudoDef = (n, fn, usage) => def("SUDO", n, { sudo: true, usage }, fn);
sudoDef("block", async (c) => { const j = toJid(getTarget(c.m) || c.args.join("")) || (c.isGroup ? null : c.chatId); if (!j) return c.reply(`Usage: \`${P_()}block 9198...\``); await c.sock.updateBlockStatus(j, "block"); return c.reply(`✅ Blocked +${numOf(j)}`); }, "block <number>");
sudoDef("unblock", async (c) => { const j = toJid(getTarget(c.m) || c.args.join("")) || (c.isGroup ? null : c.chatId); if (!j) return c.reply(`Usage: \`${P_()}unblock 9198...\``); await c.sock.updateBlockStatus(j, "unblock"); return c.reply(`✅ Unblocked +${numOf(j)}`); }, "unblock <number>");
sudoDef("setbio", async (c) => { if (!c.text) return c.reply(`Usage: \`${P_()}setbio text\``); await c.sock.updateProfileStatus(c.text); return c.reply("✅ Bio updated."); }, "setbio <text>");
sudoDef("setname", async (c) => { if (!c.text) return c.reply(`Usage: \`${P_()}setname name\``); await c.sock.updateProfileName(c.text); return c.reply("✅ Name updated."); }, "setname <name>");
sudoDef("join", async (c) => {
  const code = (c.args.join(" ") || getQuotedText(c.m)).match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/)?.[1];
  if (!code) return c.reply(`Usage: \`${P_()}join https://chat.whatsapp.com/xxxx\``);
  await c.sock.groupAcceptInvite(code); return c.reply("✅ Joined the group.");
}, "join <invite link>");
sudoDef("mee", async (c) => {
  const me = c.sock.user.id.split(":")[0] + "@s.whatsapp.net"; let pp = null, about = "";
  try { pp = await c.sock.profilePictureUrl(me, "image"); } catch (_) {}
  try { about = (await c.sock.fetchStatus(me))?.status || ""; } catch (_) {}
  const t = `🤖 *${c.sock.user.name || config.botName}*\n• +${numOf(me)}\n• About: ${about || "-"}\n• Mode: ${config.mode}`;
  return pp ? c.sock.sendMessage(c.chatId, { image: { url: pp }, caption: t }, { quoted: c.m }) : c.reply(t);
}, "mee");
sudoDef(["plugin", "plugins"], (c) => {
  const [op, n] = c.args;
  if (op && n && ["on", "off"].includes(op)) { return c.reply("Use: `" + P_() + "plugin <command> on|off`"); }
  const t = c.args[0]?.toLowerCase();
  if (t && CMDS.has(t) && ["on", "off"].includes(c.args[1]?.toLowerCase())) {
    if (["plugin", "plugins", "menu", "help"].includes(t)) return c.reply("🚫 Cannot disable this command.");
    db.disabled = db.disabled.filter((x) => x !== t); if (c.args[1].toLowerCase() === "off") db.disabled.push(t); saveDb();
    return c.reply(`🔌 *${t}* → ${c.args[1].toUpperCase()}`);
  }
  return c.reply(`🔌 *Plugins:* ${CMDS.size} • Disabled: ${db.disabled.join(", ") || "none"}\nUse \`${P_()}plugin <command> on|off\` — see \`${P_()}menu\``);
}, "plugin <command> on|off");
sudoDef("remove", (c) => { const t = c.args[0]?.toLowerCase(); if (!t || !CMDS.has(t) || ["plugin", "plugins", "menu", "help", "remove"].includes(t)) return c.reply(`Usage: \`${P_()}remove <command>\` (disables a command; re-enable with ${P_()}plugin <cmd> on)`); if (!db.disabled.includes(t)) db.disabled.push(t); saveDb(); return c.reply(`🗑️ *${t}* disabled.`); }, "remove <command>");
async function setPicture(c, jid, full) {
  const md = await needMedia(c, ["image"], "an image"); if (!md) return false;
  if (full) {
    const { Jimp } = require("jimp");
    const img = await Jimp.read(md.buf); const s = Math.max(img.width, img.height);
    const canvas = new Jimp({ width: s, height: s, color: 0x000000ff }); canvas.composite(img, (s - img.width) / 2, (s - img.height) / 2);
    await c.sock.updateProfilePicture(jid, await canvas.getBuffer("image/jpeg"));
  } else await c.sock.updateProfilePicture(jid, md.buf);
  return true;
}
sudoDef("fullpp", async (c) => { if (await setPicture(c, c.sock.user.id.split(":")[0] + "@s.whatsapp.net", true)) return c.reply("✅ Profile picture updated (full size)."); }, "fullpp (reply to image)");

// ---------- WHATSAPP ----------
def("WHATSAPP", "setpp", { sudo: true, usage: "setpp (reply to image)" }, async (c) => { if (await setPicture(c, c.sock.user.id.split(":")[0] + "@s.whatsapp.net", false)) return c.reply("✅ Profile picture updated."); });
def("WHATSAPP", "mypp", async (c) => {
  const me = c.sock.user.id.split(":")[0] + "@s.whatsapp.net";
  try { return await c.sock.sendMessage(c.chatId, { image: { url: await c.sock.profilePictureUrl(me, "image") }, caption: "🖼️ My profile picture" }, { quoted: c.m }); } catch (_) { return c.reply("⚠️ No profile picture found."); }
});
def("WHATSAPP", "mystatus", async (c) => { const me = c.sock.user.id.split(":")[0] + "@s.whatsapp.net"; const s = await c.sock.fetchStatus(me); return c.reply(`📝 *About:* ${s?.status || "-"}`); });
def("WHATSAPP", "setstatus", { sudo: true, usage: "setstatus <text> | reply to media" }, async (c) => {
  const md = await getMedia(c, ["image", "video"]);
  const list = (await Promise.all(config.sudoList.map(toJid))).filter(Boolean);
  const me = c.sock.user.id.split(":")[0] + "@s.whatsapp.net";
  const opts = { statusJidList: [...new Set([me, ...list])] };
  if (md) await c.sock.sendMessage("status@broadcast", { [md.type]: md.buf, caption: c.text || md.node.caption || "" }, opts);
  else if (c.text) await c.sock.sendMessage("status@broadcast", { text: c.text, backgroundColor: "#0b0f1d", font: 2 }, opts);
  else return c.reply(`Usage: \`${P_()}setstatus text\` or reply to image/video`);
  return c.reply("✅ Status posted.");
});
def("WHATSAPP", "caption", { usage: "caption <text> (reply to media)" }, async (c) => {
  const md = await needMedia(c, ["image", "video"], "an image / video"); if (!md) return;
  return c.sock.sendMessage(c.chatId, { [md.type]: md.buf, caption: c.text }, { quoted: c.m });
});
def("WHATSAPP", "forward", { sudo: true, usage: "forward <number|group jid> (reply to message)" }, async (c) => {
  const ci = getCtx(unwrap(c.m.message)); const q = ci?.quotedMessage; const to = toJid(c.args[0]);
  if (!q || !to) return c.reply(`Usage: reply to a message: \`${P_()}forward 9198xxxxxxxx\``);
  await c.sock.sendMessage(to, { forward: { key: { remoteJid: c.chatId, id: ci.stanzaId, fromMe: false, participant: ci.participant }, message: q } });
  return c.reply("✅ Forwarded.");
});
const lastMsg = (c) => [{ key: c.m.key, messageTimestamp: c.m.messageTimestamp }];
def("WHATSAPP", ["archive", "unarchive"], { sudo: true }, async (c) => { await c.sock.chatModify({ archive: c.cmd === "archive", lastMessages: lastMsg(c) }, c.chatId); return c.reply(`📥 Chat ${c.cmd}d.`); });
def("WHATSAPP", ["chatpin", "unpin"], { sudo: true }, async (c) => { await c.sock.chatModify({ pin: c.cmd === "chatpin" }, c.chatId); return c.reply(`📌 Chat ${c.cmd === "chatpin" ? "pinned" : "unpinned"}.`); });
def("WHATSAPP", "clear", { sudo: true }, async (c) => { await c.sock.chatModify({ delete: true, lastMessages: lastMsg(c) }, c.chatId); });
def("WHATSAPP", "msgpin", { sudo: true, usage: "msgpin (reply to message)" }, async (c) => {
  const ci = getCtx(unwrap(c.m.message)); if (!ci?.stanzaId) return c.reply("⚠️ Reply to the message to pin.");
  await c.sock.sendMessage(c.chatId, { pin: { remoteJid: c.chatId, fromMe: ci.participant ? numOf(ci.participant) === numOf(c.sock.user.id) : false, id: ci.stanzaId, participant: ci.participant }, type: 1, time: 604800 });
  return c.reply("📌 Message pinned (7 days).");
});
def("WHATSAPP", "getprivacy", { sudo: true }, async (c) => {
  const p = await c.sock.fetchPrivacySettings(true);
  return c.reply("🔐 *Privacy*\n" + Object.entries(p).map(([k, v]) => `• ${k}: ${v}`).join("\n"));
});
const privDef = (n, fn, opts, label) => def("WHATSAPP", n, { sudo: true, usage: `${n} ${opts.join("|")}` }, async (c) => {
  const v = c.args[0]?.toLowerCase();
  if (!opts.includes(v)) return c.reply(`Usage: \`${P_()}${n} ${opts.join("|")}\``);
  await c.sock[fn](v); return c.reply(`✅ ${label}: *${v}*`);
});
privDef("lastseen", "updateLastSeenPrivacy", ["all", "contacts", "contact_blacklist", "none"], "Last seen");
privDef("online", "updateOnlinePrivacy", ["all", "match_last_seen"], "Online");
privDef("readreceipt", "updateReadReceiptsPrivacy", ["all", "none"], "Read receipts");
def("WHATSAPP", "groupadd", { sudo: true, usage: "groupadd <number>" }, async (c) => {
  const meta = await groupCheck(c); if (!meta) return;
  const num = cleanNumber(c.args.join("")); if (!num) return c.reply(`Usage: \`${P_()}groupadd 9198xxxxxxxx\``);
  const r = await c.sock.groupParticipantsUpdate(c.chatId, [num + "@s.whatsapp.net"], "add");
  return c.reply(r?.[0]?.status === "200" ? `✅ Added +${num}` : `⚠️ Could not add +${num} (status ${r?.[0]?.status || "?"}).`);
});

// ---------- GROUP ----------
const tgt = (c) => { const t = getTarget(c.m); if (t) return t; const n = cleanNumber(c.args.join("")); return n.length > 6 ? n + "@s.whatsapp.net" : null; };
const mentionTxt = (j) => `@${numOf(j)}`;
const memberAct = (names, action, word) => def("GROUP", names, { group: true, usage: `${[].concat(names)[0]} @user|reply` }, async (c) => {
  const meta = await groupCheck(c); if (!meta) return;
  const t = tgt(c); if (!t) return c.reply(`⚠️ Mention or reply to a user: \`${P_()}${c.cmd} @user\``);
  const p = meta.participants.find((x) => pMatch(x, t)); const jid = p?.id || t;
  await c.sock.groupParticipantsUpdate(c.chatId, [jid], action); metaCache.delete(c.chatId);
  return c.sock.sendMessage(c.chatId, { text: `✅ ${mentionTxt(t)} ${word}.`, mentions: [jid] }, { quoted: c.m });
});
memberAct("kick", "remove", "removed");
memberAct("promote", "promote", "promoted to admin");
memberAct("demote", "demote", "demoted");
def("GROUP", "tagall", { group: true, usage: "tagall [message]" }, async (c) => {
  const meta = await groupCheck(c, false); if (!meta) return;
  const ids = meta.participants.map((p) => p.id);
  return c.sock.sendMessage(c.chatId, { text: `📢 *${c.text || "Attention everyone!"}*\n\n` + ids.map((j) => `◦ @${numOf(j)}`).join("\n"), mentions: ids }, { quoted: c.m });
});
def("GROUP", "tag", { group: true, usage: "tag [text] | reply to message" }, async (c) => {
  const meta = await groupCheck(c, false); if (!meta) return;
  const ids = meta.participants.map((p) => p.id);
  const md = await getMedia(c).catch(() => null);
  if (md && !c.text) return c.sock.sendMessage(c.chatId, { [md.type]: md.buf, caption: md.node.caption || "", mentions: ids, mimetype: md.node.mimetype });
  return c.sock.sendMessage(c.chatId, { text: c.text || getQuotedText(c.m) || "📢", mentions: ids });
});
const muteCmd = (names, setting, msg) => def("GROUP", names, { group: true }, async (c) => {
  const meta = await groupCheck(c); if (!meta) return;
  const t = c.args[0];
  if (/^\d{1,2}:\d{2}$/.test(t || "") && /^auto/.test(c.cmd)) {
    const g = grp(c.chatId); g[c.cmd === "automute" ? "automute" : "autounmute"] = t.padStart(5, "0"); saveDb();
    return c.reply(`⏰ *${c.cmd}* set for *${t}* IST daily.`);
  }
  if (/^auto/.test(c.cmd) && t === "off") { const g = grp(c.chatId); delete g[c.cmd]; saveDb(); return c.reply(`✅ ${c.cmd} disabled.`); }
  await c.sock.groupSettingUpdate(c.chatId, setting); return c.reply(msg);
});
muteCmd(["mute", "automute"], "announcement", "🔇 Group muted (admins only).");
muteCmd(["unmute", "autounmute"], "not_announcement", "🔊 Group unmuted.");
def("GROUP", "getmute", { group: true }, async (c) => { const meta = await groupCheck(c, false); if (!meta) return; const g = grp(c.chatId); return c.reply(`🔇 Group: *${meta.announce ? "MUTED (admins only)" : "OPEN"}*\n⏰ automute: ${g.automute || "off"} | autounmute: ${g.autounmute || "off"}`); });
def("GROUP", ["glock", "gunlock"], { group: true }, async (c) => {
  const meta = await groupCheck(c); if (!meta) return;
  await c.sock.groupSettingUpdate(c.chatId, c.cmd === "glock" ? "locked" : "unlocked");
  return c.reply(c.cmd === "glock" ? "🔒 Only admins can edit group info." : "🔓 Everyone can edit group info.");
});
def("GROUP", "gname", { group: true, usage: "gname <new name>" }, async (c) => { const meta = await groupCheck(c); if (!meta) return; if (!c.text) return c.reply(`Usage: \`${P_()}gname New Name\``); await c.sock.groupUpdateSubject(c.chatId, c.text); return c.reply(`✅ Group name: *${c.text}*`); });
def("GROUP", "gdesc", { group: true, usage: "gdesc <text>" }, async (c) => { const meta = await groupCheck(c); if (!meta) return; if (!c.text) return c.reply(`Usage: \`${P_()}gdesc text\``); await c.sock.groupUpdateDescription(c.chatId, c.text); return c.reply("✅ Description updated."); });
def("GROUP", "gpp", { group: true, usage: "gpp (reply to image)" }, async (c) => { const meta = await groupCheck(c); if (!meta) return; if (await setPicture(c, c.chatId, true)) return c.reply("✅ Group picture updated."); });
def("GROUP", "removegpp", { group: true }, async (c) => { const meta = await groupCheck(c); if (!meta) return; await c.sock.removeProfilePicture(c.chatId); return c.reply("✅ Group picture removed."); });
def("GROUP", ["invite", "revoke"], { group: true }, async (c) => {
  const meta = await groupCheck(c); if (!meta) return;
  const code = c.cmd === "revoke" ? await c.sock.groupRevokeInvite(c.chatId) : await c.sock.groupInviteCode(c.chatId);
  return c.reply(`🔗 ${c.cmd === "revoke" ? "New invite link" : "Invite link"}:\nhttps://chat.whatsapp.com/${code}`);
});
def("GROUP", "joinrequests", { group: true, usage: "joinrequests [approve|reject]" }, async (c) => {
  const meta = await groupCheck(c); if (!meta) return;
  const list = await c.sock.groupRequestParticipantsList(c.chatId);
  const op = c.args[0]?.toLowerCase();
  if (!list.length) return c.reply("📭 No pending join requests.");
  if (op === "approve" || op === "reject") { await c.sock.groupRequestParticipantsUpdate(c.chatId, list.map((x) => x.jid), op); return c.reply(`✅ ${op === "approve" ? "Approved" : "Rejected"} ${list.length} request(s).`); }
  return c.reply(`📥 *Pending (${list.length})*\n` + list.map((x) => `• +${numOf(x.jid)}`).join("\n") + `\n\n\`${P_()}joinrequests approve\` / \`reject\``);
});
def("GROUP", "leave", { sudo: true }, async (c) => { if (!c.isGroup) return c.reply("⚠️ Group only."); await c.reply("👋 Bye everyone!"); return c.sock.groupLeave(c.chatId); });
def("GROUP", "warn", { group: true, usage: "warn @user" }, async (c) => {
  const meta = await groupCheck(c, false); if (!meta) return;
  const t = tgt(c); if (!t) return c.reply("⚠️ Mention or reply to a user.");
  const k = `${c.chatId}:${numOf(t)}`; db.warns[k] = (db.warns[k] || 0) + 1; saveDb();
  if (db.warns[k] >= 3) { delete db.warns[k]; saveDb(); try { await c.sock.groupParticipantsUpdate(c.chatId, [t], "remove"); return c.reply(`🚫 ${mentionTxt(t)} reached 3 warnings and was removed.`); } catch (_) { return c.reply("⚠️ 3 warnings — make me admin to remove."); } }
  return c.sock.sendMessage(c.chatId, { text: `⚠️ ${mentionTxt(t)} warned (${db.warns[k]}/3)`, mentions: [t] }, { quoted: c.m });
});
def("GROUP", "getwarn", { group: true }, async (c) => { const t = tgt(c) || c.sender; return c.reply(`📊 Warnings for +${numOf(t)}: *${db.warns[`${c.chatId}:${numOf(t)}`] || 0}/3*`); });
def("GROUP", "resetwarn", { group: true }, async (c) => { const meta = await groupCheck(c, false); if (!meta) return; const t = tgt(c) || c.sender; delete db.warns[`${c.chatId}:${numOf(t)}`]; saveDb(); return c.reply(`✅ Warnings reset for +${numOf(t)}.`); });
def("GROUP", "inactive", { group: true, usage: "inactive  (members with no messages since bot start)" }, async (c) => {
  const meta = await groupCheck(c, false); if (!meta) return;
  const q = meta.participants.filter((p) => !state.msgCount.get(`${c.chatId}:${numOf(p.id)}`));
  if (!q.length) return c.reply("✅ Everyone has been active.");
  return c.sock.sendMessage(c.chatId, { text: `😴 *Inactive members (${q.length})*\n` + q.slice(0, 80).map((p) => `◦ @${numOf(p.id)}`).join("\n"), mentions: q.slice(0, 80).map((p) => p.id) }, { quoted: c.m });
});

// ---------- MANAGE ----------
const manage = (name, info) => def("MANAGE", name, { group: true, usage: `${name} on|off` }, async (c) => {
  const meta = await groupCheck(c, false); if (!meta) return;
  const g = grp(c.chatId); g[name] = onoff(c.args[0]?.toLowerCase(), g[name]); saveDb();
  return c.reply(`🛡️ *${name}* ${g[name] ? "ENABLED ✅" : "DISABLED ❌"}\n_${info}_`);
});
manage("antilink", "deletes links from non-admins and warns");
manage("antibot", "removes other bots' messages senders");
manage("antidelete", "re-sends messages that get deleted");
manage("antiviewonce", "reveals view-once media");
manage("antifake", "removes members whose number doesn't start with allowed country codes");
manage("antiadd", "removes members added by non-admins");
manage("antipromote", "reverts promotions made by non-sudo");
manage("antidemote", "reverts demotions made by non-sudo");
manage("pdm", "announces promote / demote events");
manage("autodevadmin", "auto-promotes sudo users when they join");
def("MANAGE", "antiword", { group: true, usage: "antiword on|off|add <w>|del <w>|list" }, async (c) => {
  const meta = await groupCheck(c, false); if (!meta) return;
  const g = grp(c.chatId); g.words = g.words || []; const [op, ...r] = c.args; const w = r.join(" ").toLowerCase();
  if (op === "add" && w) { g.words.push(w); g.antiword = true; saveDb(); return c.reply(`✅ Word *${w}* banned. antiword ON.`); }
  if (op === "del" && w) { g.words = g.words.filter((x) => x !== w); saveDb(); return c.reply("🗑️ Removed."); }
  if (op === "list") return c.reply(g.words.length ? "🚫 *Banned words*\n" + g.words.map((x) => `• ${x}`).join("\n") : "📭 None.");
  g.antiword = onoff(op?.toLowerCase(), g.antiword); saveDb(); return c.reply(`🛡️ antiword ${g.antiword ? "ENABLED ✅" : "DISABLED ❌"}\nAdd words: \`${P_()}antiword add <word>\``);
});
def("MANAGE", "gaccess", { sudo: true, usage: "gaccess on|off  (bot responds in this group)" }, (c) => { if (!c.isGroup) return c.reply("⚠️ Group only."); const g = grp(c.chatId); g.enabled = onoff(c.args[0]?.toLowerCase(), g.enabled); saveDb(); return c.reply(`🔑 Bot access in this group: *${g.enabled ? "ON" : "OFF (only sudo can use)"}*`); });
const gb = (n, key) => def("MANAGE", n, { group: true, usage: `${n} on|off` }, async (c) => { const meta = await groupCheck(c, false); if (!meta) return; const g = grp(c.chatId); const cur = g[key] ?? db.toggles[key]; g[key] = onoff(c.args[0]?.toLowerCase(), cur); saveDb(); return c.reply(`👋 ${n} message: *${g[key] ? "ON" : "OFF"}*`); });
gb("welcome", "welcome"); gb("goodbye", "goodbye");
def("MANAGE", "toggle", { sudo: true, usage: "toggle <command>" }, (c) => {
  const t = c.args[0]?.toLowerCase(); if (!t || !CMDS.has(t) || ["toggle", "menu", "plugin", "plugins", "help"].includes(t)) return c.reply(`Usage: \`${P_()}toggle <command>\``);
  const off = db.disabled.includes(t); db.disabled = off ? db.disabled.filter((x) => x !== t) : [...db.disabled, t]; saveDb();
  return c.reply(`🔘 *${t}* is now *${off ? "ENABLED" : "DISABLED"}*`);
});

// =====================================================
// DISPATCH + EVENTS
// =====================================================
async function runCommand(sock, m, cmdName, args) {
  const d = CMDS.get(cmdName);
  if (!d || db.disabled.includes(cmdName)) return false;
  const chatId = m.key.remoteJid;
  const isGroup = chatId.endsWith("@g.us");
  const sudo = isSudo(sock, m);
  if (config.mode === "private" && !sudo) return false;
  if (isGroup && !sudo && grp(chatId).enabled === false) return false;
  const sender = m.key.participant || (m.key.fromMe ? sock.user.id : chatId);
  const reply = (text) => sock.sendMessage(chatId, { text }, { quoted: m });
  if (d.sudo && !sudo) { await reply("🚫 This command is for the *owner / sudo* only."); return true; }
  const ctx = { sock, m, chatId, isGroup, sender, senderNum: numOf(sender), args, text: args.join(" "), reply, cmd: cmdName, sudo };
  try { await d.fn(ctx); }
  catch (e) {
    console.error(`[CMD ${cmdName}]`, e.message);
    await reply(`❌ *${cmdName}* failed: ${String(e.message || e).slice(0, 200)}`).catch(() => {});
  }
  return true;
}

async function handleStatusSender(sock, m, rawText) {
  if (!db.toggles.autostatussender) return false;
  if (!STATUS_SENDER_TRIGGERS.has(rawText.trim().split(/\s+/)[0]?.toLowerCase())) return false;
  const chatId = m.key.remoteJid;
  const ctx = getCtx(unwrap(m.message));
  const target = ctx?.quotedMessage || (ctx?.stanzaId && state.statusCache.get(ctx.stanzaId)?.message) || state.latestStatus?.message || null;
  if (!target) { await sock.sendMessage(chatId, { text: "📲 *Status Sender:* reply to a status (photo / video / voice / text) with `send`, `giv`, `de`, `giveme`." }, { quoted: m }); return true; }
  const msg = unwrap(target); const md = mediaTypeOf(msg);
  try {
    if (md && md.type !== "sticker" && md.type !== "document") {
      const buf = await downloadNode(md.node, md.type);
      const body = md.type === "audio" ? { audio: buf, mimetype: md.node.mimetype || "audio/ogg; codecs=opus", ptt: !!md.node.ptt } : { [md.type]: buf, caption: md.node.caption || `${config.botName} status` };
      await sock.sendMessage(chatId, body, { quoted: m }); return true;
    }
    const t = getText(msg);
    if (t.trim()) { await sock.sendMessage(chatId, { text: `📝 *Status:*\n${t.trim()}` }, { quoted: m }); return true; }
  } catch (e) { console.error("[STATUS SENDER]", e.message); }
  await sock.sendMessage(chatId, { text: "⚠️ Could not process that status." }, { quoted: m });
  return true;
}

const LINK_RE = /(https?:\/\/|chat\.whatsapp\.com\/|www\.)\S+/i;
async function groupGuards(sock, m, text, inner, sudo) {
  const chatId = m.key.remoteJid; const g = db.groups[chatId]; if (!g || m.key.fromMe || sudo) return false;
  const sender = m.key.participant; let meta;
  const botAdmin = async () => { meta = meta || await getMeta(sock, chatId); return isAdminIn(meta, sock.user.id) || (sock.user.lid && isAdminIn(meta, sock.user.lid)); };
  const senderAdmin = async () => { meta = meta || await getMeta(sock, chatId); return isAdminIn(meta, sender); };
  const del = () => sock.sendMessage(chatId, { delete: m.key }).catch(() => {});
  if (g.antiviewonce && (m.message?.viewOnceMessage || m.message?.viewOnceMessageV2 || m.message?.viewOnceMessageV2Extension)) {
    const md = mediaTypeOf(inner); if (md) sock.sendMessage(chatId, { [md.type]: await downloadNode(md.node, md.type), caption: `👁️ Anti view-once • @${numOf(sender)}`, mentions: [sender] }, { quoted: m }).catch(() => {});
  }
  if (g.antilink && LINK_RE.test(text) && !(await senderAdmin())) {
    if (await botAdmin()) await del();
    const k = `${chatId}:${numOf(sender)}`; db.warns[k] = (db.warns[k] || 0) + 1; saveDb();
    if (db.warns[k] >= 3) { delete db.warns[k]; sock.groupParticipantsUpdate(chatId, [sender], "remove").catch(() => {}); }
    sock.sendMessage(chatId, { text: `🔗 @${numOf(sender)} links are not allowed (${Math.min(3, db.warns[k] || 3)}/3)`, mentions: [sender] }).catch(() => {});
    return true;
  }
  if (g.antiword && g.words?.length && g.words.some((w) => text.toLowerCase().includes(w)) && !(await senderAdmin())) {
    if (await botAdmin()) await del();
    sock.sendMessage(chatId, { text: `🚫 @${numOf(sender)} banned word detected.`, mentions: [sender] }).catch(() => {});
    return true;
  }
  if (g.antibot && /^(BAE5|3EB0)/.test(m.key.id || "") && (m.key.id || "").length !== 32 && !(await senderAdmin())) {
    if (await botAdmin()) { await del(); sock.groupParticipantsUpdate(chatId, [sender], "remove").catch(() => {}); }
    return true;
  }
  return false;
}

async function onMessage(sock, m) {
  if (!m?.message) return;
  const chatId = m.key.remoteJid; if (!chatId) return;
  const inner = unwrap(m.message);
  const proto = m.message.protocolMessage;
  const text = getText(inner);

  if (m.key.id && !proto) {
    state.msgStore.set(m.key.id, m);
    if (state.msgStore.size > 600) state.msgStore.delete(state.msgStore.keys().next().value);
    if (chatId.endsWith("@g.us") && !m.key.fromMe) { const k = `${chatId}:${numOf(m.key.participant)}`; state.msgCount.set(k, (state.msgCount.get(k) || 0) + 1); }
  }
  if (chatId === "status@broadcast") {
    const e = { message: m.message, sender: m.key.participant, timestamp: Date.now() };
    if (m.key.id) { state.statusCache.set(m.key.id, e); if (state.statusCache.size > 300) state.statusCache.delete(state.statusCache.keys().next().value); }
    state.latestStatus = e;
    if (db.toggles.autostatusview && m.key.id) await sock.readMessages([m.key]).catch(() => {});
    return;
  }
  // anti delete
  if (proto?.type === 0 || proto?.type === "REVOKE") {
    const g = db.groups[chatId]; const orig = state.msgStore.get(proto.key?.id);
    if (orig && !orig.key.fromMe && (g?.antidelete || (!chatId.endsWith("@g.us") && db.toggles.antidelete))) {
      const oi = unwrap(orig.message); const md = mediaTypeOf(oi); const who = orig.key.participant || orig.key.remoteJid;
      const head = `🗑️ *Anti-delete* • @${numOf(who)}`;
      if (md) await sock.sendMessage(chatId, { [md.type]: await downloadNode(md.node, md.type), caption: head, mentions: [who] }).catch(() => {});
      else await sock.sendMessage(chatId, { text: `${head}\n\n${getText(oi)}`, mentions: [who] }).catch(() => {});
    }
    return;
  }
  if (db.toggles.alwaysonline) sock.sendPresenceUpdate("available", chatId).catch(() => {});
  const sudo = isSudo(sock, m);
  const isGroup = chatId.endsWith("@g.us");

  if (isGroup && (await groupGuards(sock, m, text, inner, sudo))) return;

  // sticker -> command
  const st = inner?.stickerMessage;
  if (st?.fileSha256) {
    const cmd = db.stickcmd[Buffer.from(st.fileSha256).toString("base64")];
    if (cmd) return void (await runCommand(sock, m, cmd, []));
  }
  if (text.trim() && (await handleStatusSender(sock, m, text))) return;
  if (db.toggles.autoreaction && !m.key.fromMe) sock.sendMessage(chatId, { react: { text: "⚡", key: m.key } }).catch(() => {});

  const P = config.prefix;
  const isCmd = text.startsWith(P);
  if (isCmd) {
    const [raw, ...args] = text.slice(P.length).trim().split(/\s+/);
    if (await runCommand(sock, m, (raw || "").toLowerCase(), args)) return;
  }
  if (m.key.fromMe) return;
  if (config.mode === "private" && !sudo) return;
  if (isGroup && !sudo && grp(chatId).enabled === false) return;

  const lt = text.trim().toLowerCase();
  if (lt) {
    const fr = db.filters[`chat:${chatId}:${lt}`] || db.filters[`global:${lt}`];
    if (fr) return void (await sock.sendMessage(chatId, { text: fr }, { quoted: m }).catch(() => {}));
    if (db.toggles.bgmbot && db.bgm[lt]) {
      const fake = { sock, m, chatId, reply: (t) => sock.sendMessage(chatId, { text: t }, { quoted: m }), text: db.bgm[lt], cmd: "play", args: [], sudo };
      return void (await ytSong(fake, db.bgm[lt]).catch(() => {}));
    }
  }
  if (db.toggles.autodl && text) {
    const u = text.match(/https?:\/\/\S+/)?.[0];
    if (u) {
      const c = { sock, m, chatId, reply: (t) => sock.sendMessage(chatId, { text: t }, { quoted: m }), text: u, args: [u], cmd: "autodl", sudo };
      try { if (YT_RE.test(u)) return void (await ytVid(c, u)); if (/instagram\.com/i.test(u)) return void (await sendDlResult(c, await apiGet("/downloader/instagram", { url: u }))); } catch (e) { console.error("[AUTODL]", e.message); }
    }
  }
  const me = numOf(sock.user.id);
  const mentioned = getCtx(inner)?.mentionedJid?.some((j) => numOf(j) === me || numOf(j) === numOf(sock.user.lid));
  if (mentioned && db.toggles.mention && isGroup) return void (await sock.sendMessage(chatId, { text: `👋 I'm *${config.botName}*. Type \`${P}menu\` to see ${CMDS.size} commands.` }, { quoted: m }).catch(() => {}));
  if (db.toggles.chatbot && !isGroup && text.trim().length > 1 && !text.startsWith(P)) {
    try { await sock.sendPresenceUpdate("composing", chatId); await sock.sendMessage(chatId, { text: await askGpt(text) }, { quoted: m }); } catch (e) { console.error("[CHATBOT]", e.message); }
  }
}

async function onGroupUpdate(sock, ev) {
  const { id: chatId, participants, action, author } = ev;
  const g = grp(chatId);
  const list = participants.map((p) => (typeof p === "string" ? p : p.id || p.phoneNumber));
  const byBot = author && (numOf(author) === numOf(sock.user.id));
  const bySudo = author && config.sudoList.some((s) => numOf(s) === numOf(author));
  try {
    if (action === "add") {
      metaCache.delete(chatId);
      if (g.antifake) { const allow = (g.fakeprefix?.length ? g.fakeprefix : ["91"]); for (const p of list) if (!allow.some((a) => numOf(p).startsWith(a)) && !byBot) await sock.groupParticipantsUpdate(chatId, [p], "remove").catch(() => {}); }
      if (g.antiadd && author && !bySudo && !byBot) { const meta = await getMeta(sock, chatId, true); if (!isAdminIn(meta, author)) { await sock.groupParticipantsUpdate(chatId, list, "remove").catch(() => {}); return; } }
      if (g.autodevadmin) for (const p of list) if (config.sudoList.some((s) => numOf(s) === numOf(p))) await sock.groupParticipantsUpdate(chatId, [p], "promote").catch(() => {});
      if (g.welcome ?? db.toggles.welcome) {
        const meta = await getMeta(sock, chatId).catch(() => ({ subject: "the group" }));
        for (const p of list) {
          let pp = null; try { pp = await sock.profilePictureUrl(p, "image"); } catch (_) {}
          const cap = `👋 Welcome @${numOf(p)} to *${meta.subject}*!\n\nType \`${config.prefix}menu\` • ${config.botName}`;
          await sock.sendMessage(chatId, pp ? { image: { url: pp }, caption: cap, mentions: [p] } : { text: cap, mentions: [p] }).catch(() => {});
        }
      }
    } else if (action === "remove") {
      metaCache.delete(chatId);
      if (g.goodbye ?? db.toggles.goodbye) for (const p of list) await sock.sendMessage(chatId, { text: `👋 Goodbye @${numOf(p)}!`, mentions: [p] }).catch(() => {});
    } else if (action === "promote" || action === "demote") {
      metaCache.delete(chatId);
      if (g.pdm) await sock.sendMessage(chatId, { text: `🛡️ ${list.map((p) => "@" + numOf(p)).join(", ")} ${action === "promote" ? "promoted to admin" : "demoted"}${author ? " by @" + numOf(author) : ""}`, mentions: [...list, ...(author ? [author] : [])] }).catch(() => {});
      if (author && !byBot && !bySudo) {
        if (action === "promote" && g.antipromote) await sock.groupParticipantsUpdate(chatId, list, "demote").catch(() => {});
        if (action === "demote" && g.antidemote) await sock.groupParticipantsUpdate(chatId, list, "promote").catch(() => {});
      }
    }
  } catch (e) { console.error("[GROUP EVENT]", e.message); }
}

function anySock() { for (const s of state.sessions.values()) if (s.status === "connected" && s.sock) return s.sock; return null; }
setInterval(async () => {
  const sock = anySock(); if (!sock) return;
  runSchedules(sock);
  const { hm } = getISTDateTime();
  for (const [id, g] of Object.entries(db.groups)) {
    if (g.automute === hm && g.lastAuto !== "m" + hm) { g.lastAuto = "m" + hm; sock.groupSettingUpdate(id, "announcement").then(() => sock.sendMessage(id, { text: "🔇 Group auto-muted." })).catch(() => {}); }
    if (g.autounmute === hm && g.lastAuto !== "u" + hm) { g.lastAuto = "u" + hm; sock.groupSettingUpdate(id, "not_announcement").then(() => sock.sendMessage(id, { text: "🔊 Group auto-unmuted." })).catch(() => {}); }
  }
}, 30000).unref();

// =====================================================
// BAILEYS SESSION (PAIR CODE + QR)
// =====================================================
function resetAuthSession(key) {
  const dir = getSessionDir(key);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { console.error("[AUTH RESET]", e.message); }
  ensureDir(dir);
}
function killSock(s) {
  if (!s.sock) return;
  try { s.sock.ev.removeAllListeners(); s.sock.end(undefined); } catch (_) {}
  s.sock = null;
}

async function startBot(target = null, fresh = false, authMode = "pair") {
  const mode = authMode === "qr" ? "qr" : "pair";
  const key = normalizeSessionKey(target || (mode === "qr" ? config.defaultQrSession : config.defaultPairNumber), mode);
  const pairPhone = mode === "pair" ? cleanNumber(key) : "";
  state.activeNumber = key;
  let s = state.sessions.get(key);
  if (!s) {
    s = { key, phone: pairPhone || null, mode, sock: null, status: "starting", pairCode: null, qrDataUrl: null, error: null, startMsgSent: false, isStarting: false, pairRequested: false, retries: 0 };
    state.sessions.set(key, s);
  }
  s.mode = mode;
  if (pairPhone) s.phone = pairPhone;
  if (s.isStarting) return s;
  s.isStarting = true;
  try {
    if (fresh) { killSock(s); resetAuthSession(key); Object.assign(s, { pairCode: null, qrDataUrl: null, startMsgSent: false, pairRequested: false, error: null, retries: 0 }); }
    else killSock(s);
    const { state: auth, saveCreds } = await useMultiFileAuthState(getSessionDir(key));
    let version; try { ({ version } = await fetchLatestBaileysVersion()); } catch (_) {}
    const sock = makeWASocket({
      ...(version ? { version } : {}),
      logger: pino({ level: "silent" }),
      auth,
      browser: Browsers.ubuntu("Chrome"),
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 25000,
      getMessage: async (k) => state.msgStore.get(k.id)?.message || { conversation: "" },
    });
    s.sock = sock;
    sock.ev.on("creds.update", saveCreds);
    const registered = Boolean(sock.authState.creds.registered);

    const requestPair = async () => {
      if (mode !== "pair" || s.pairRequested || sock.authState.creds.registered || !pairPhone) return;
      s.pairRequested = true; s.status = "pairing";
      try {
        await delay(1500);
        const raw = await sock.requestPairingCode(pairPhone);
        s.pairCode = raw?.match(/.{1,4}/g)?.join("-") || raw; s.error = null;
        console.log(`[PAIR CODE] ${pairPhone} => ${s.pairCode}`);
      } catch (e) { s.pairRequested = false; s.error = e.message; console.error(`[PAIR ERROR ${pairPhone}]`, e.message); }
    };
    if (registered) s.status = "connecting";
    else if (mode === "pair") setTimeout(requestPair, 1800);
    else s.status = "qr";

    sock.ev.on("connection.update", async (u) => {
      try {
        const { connection, lastDisconnect, qr } = u;
        if (qr && !sock.authState.creds.registered) {
          if (mode === "qr") {
            s.qrDataUrl = await QRCode.toDataURL(qr, { width: 300, margin: 2, color: { dark: "#05070f", light: "#ffffff" } });
            s.status = "qr"; s.error = null;
          } else if (!s.pairCode) await requestPair();
        }
        if (connection === "connecting" && !["pairing", "qr"].includes(s.status)) s.status = "connecting";
        if (connection === "open") {
          Object.assign(s, { status: "connected", error: null, pairCode: null, qrDataUrl: null, retries: 0 });
          console.log(`✅ ${config.botName} [${key}] connected`);
          if (!s.startMsgSent) {
            s.startMsgSent = true;
            const { date, time } = getISTDateTime();
            const t = `🚀 *${config.botName} connected!*\n━━━━━━━━━━━━━━━━━━━━━━\n◈ Owner: ${config.ownerName}\n◈ Mode: ${config.mode}\n◈ Prefix: \`${config.prefix}\`\n◈ Commands: ${CMDS.size}\n◈ ${date} | ${time}\n━━━━━━━━━━━━━━━━━━━━━━\nType \`${config.prefix}menu\``;
            const me = sock.user.id.split(":")[0] + "@s.whatsapp.net";
            for (const j of [...new Set([me, ...config.ownerNumbers])]) await sock.sendMessage(j, { text: t }).catch((e) => console.error("[START MSG]", e.message));
          }
        } else if (connection === "close") {
          const code = lastDisconnect?.error?.output?.statusCode;
          console.log(`⚠️ [${key}] closed (${code})`);
          s.status = "disconnected";
          killSock(s);
          if (code === DisconnectReason.loggedOut || code === 401) {
            resetAuthSession(key); Object.assign(s, { pairCode: null, qrDataUrl: null, pairRequested: false, error: "Logged out from WhatsApp. Generate a new code." });
            return;
          }
          if (code === 440) { s.error = "Session replaced by another login."; return; }
          s.pairRequested = false; s.retries++;
          const wait = code === DisconnectReason.restartRequired || code === 515 ? 500 : Math.min(30000, 2000 * s.retries);
          setTimeout(() => startBot(key, false, mode), wait);
        }
      } catch (e) { s.error = e.message; console.error("[CONN UPDATE]", e.message); }
    });
    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" && type !== "append") return;
      for (const m of messages || []) {
        if (type === "append" && !m.key.fromMe) continue;
        try { await onMessage(sock, m); } catch (e) { console.error("[MESSAGE]", e.message); }
      }
    });
    sock.ev.on("group-participants.update", (ev) => onGroupUpdate(sock, ev));
    sock.ev.on("groups.update", () => {});
    return s;
  } catch (e) {
    s.status = "disconnected"; s.error = e.message; console.error("[START BOT]", e.message);
    return s;
  } finally { s.isStarting = false; }
}

// =====================================================
// WEB SERVER (new panel in /public)
// =====================================================
const app = express();
app.use(express.json());
app.use(express.static(PUBLIC_DIR));
app.get(["/pair", "/qr"], (req, res) => res.redirect("/"));

app.get("/api/status", (req, res) => {
  const raw = req.query.session || req.query.number;
  const key = raw ? normalizeSessionKey(raw, String(raw).startsWith("qr_") ? "qr" : "pair") : null;
  const s = key ? state.sessions.get(key) : null;
  res.json({
    bot: config.botName, owner: config.ownerName, prefix: config.prefix, mode: config.mode,
    session: key, status: s ? s.status : "idle", pairCode: s?.pairCode || null, qrImage: s?.qrDataUrl || null, error: s?.error || null,
    commandsCount: CMDS.size, uptime: formatUptime(Date.now() - START_TIME),
    connectedSessions: [...state.sessions.values()].filter((x) => x.status === "connected").map((x) => x.key),
  });
});
app.get("/api/commands", (req, res) => {
  const cats = categories();
  res.json({ bot: config.botName, prefix: config.prefix, total: CMDS.size, categories: Object.entries(cats).map(([name, cmds]) => ({ name, count: cmds.length, commands: cmds.map((n) => ({ name: n, usage: CMDS.get(n).usage || n, access: CMDS.get(n).sudo ? "owner" : CMDS.get(n).group ? "admin" : "all" })) })) });
});
app.get("/healthz", (req, res) => res.json({ ok: true, uptime: formatUptime(Date.now() - START_TIME) }));

async function waitFor(s, cond, cycles) { for (let i = 0; i < cycles && !cond(s); i++) await delay(500); }
app.post("/api/pair", async (req, res) => {
  const num = cleanNumber(req.body?.number);
  if (num.length < 8) return res.status(400).json({ ok: false, error: "Enter a valid number with country code, e.g. 919876543210", status: "idle" });
  try {
    const old = state.sessions.get(num);
    if (old?.status === "connected" && !req.body?.force) return res.json({ ok: true, number: num, session: num, pairCode: null, status: "connected" });
    const s = await startBot(num, true, "pair");
    await waitFor(s, (x) => x.pairCode || x.status === "connected" || x.error, 24);
    res.json({ ok: !s.error || !!s.pairCode, number: num, session: s.key, pairCode: s.pairCode, status: s.status, error: s.pairCode ? null : s.error });
  } catch (e) { res.status(500).json({ ok: false, error: e.message, status: "error" }); }
});
app.post("/api/qr", async (req, res) => {
  const key = normalizeSessionKey(req.body?.session || config.defaultQrSession, "qr");
  try {
    const old = state.sessions.get(key);
    if (old?.status === "connected" && !req.body?.force) return res.json({ ok: true, session: key, qrImage: null, status: "connected" });
    const s = await startBot(key, true, "qr");
    await waitFor(s, (x) => x.qrDataUrl || x.status === "connected" || x.error, 30);
    res.json({ ok: true, session: s.key, qrImage: s.qrDataUrl, status: s.status, error: s.error });
  } catch (e) { res.status(500).json({ ok: false, error: e.message, status: "error" }); }
});
app.post("/api/logout", async (req, res) => {
  const raw = req.body?.session || req.body?.number; if (!raw) return res.status(400).json({ ok: false });
  const key = normalizeSessionKey(raw, String(raw).startsWith("qr_") ? "qr" : "pair");
  const s = state.sessions.get(key);
  if (s?.sock) { try { await s.sock.logout(); } catch (_) {} killSock(s); }
  resetAuthSession(key); state.sessions.delete(key);
  res.json({ ok: true });
});

function boot() {
  app.listen(PORT, "0.0.0.0", async () => {
    console.log(`🌐 ${config.botName} panel running on http://localhost:${PORT}  (${CMDS.size} commands)`);
    try {
      for (const e of fs.readdirSync(AUTH_BASE_DIR, { withFileTypes: true })) {
        if (e.isDirectory() && fs.existsSync(path.join(AUTH_BASE_DIR, e.name, "creds.json"))) await startBot(e.name, false, e.name.startsWith("qr_") ? "qr" : "pair");
      }
    } catch (_) {}
  });
}
if (require.main === module) boot();
module.exports = { CMDS, runCommand, categories, buildMenu, db, config, app, state, onMessage, EPHOTO_EFFECTS, apiGet };

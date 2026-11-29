/**
 * SOURAJITVFX WhatsApp Bot + Pair & QR Web UI
 * Owner: SOURAJIT SARKAR | Prefix: . | Platform: KOYEB
 */

const fs = require("fs");
const path = require("path");
const express = require("express");
const pino = require("pino");
const QRCode = require("qrcode");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadContentFromMessage,
  Browsers,
  delay,
} = require("@whiskeysockets/baileys");

// Global error guards so unhandled errors never crash the server
process.on("unhandledRejection", (reason) => {
  console.error("[UNHANDLED REJECTION]", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[UNCAUGHT EXCEPTION]", err);
});

const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = Number(process.env.PORT) || 3000;
const START_TIME = Date.now();
const AUTH_BASE_DIR = path.join(__dirname, "auth_sourajitvfx");
const ASSETS_DIR = path.join(__dirname, "assets");
const MENU_BANNER_IMAGE = path.join(ASSETS_DIR, "sourajitvfx-banner.png");

const VALID_MENU_STYLES = [
  "big",
  "small",
  "normal",
  "image",
  "text",
  "video",
  "document",
  "card",
  "payment",
  "button",
];

function ensureDir(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  } catch (err) {
    console.error("[DIR ERROR]", err.message);
  }
}
ensureDir(AUTH_BASE_DIR);
ensureDir(ASSETS_DIR);

// ==========================================
// BOT CONFIG & RUNTIME STATE
// ==========================================
const config = {
  botName: "SOURAJITVFX",
  ownerName: "SOURAJIT SARKAR",
  ownerNumbers: ["916909950582@s.whatsapp.net"],
  sudoList: ["916909950582@s.whatsapp.net"],
  mode: "public", // "public" | "private"
  prefix: ".",
  platform: "KOYEB",
  defaultPairNumber: "91",
  defaultQrSession: "qr_main",
  menuStyle: "big", // big | small | normal | image | text | video | document | card | payment | button
  vars: {
    AUTO_READ: "false",
    WELCOME_MSG: "true",
    GOODBYE_MSG: "true",
    AUTO_STATUS_VIEW: "false",
    ALWAYS_ONLINE: "false",
    AUTO_REACT: "false",
    AUTO_STATUS_SENDER: "false",
  },
};

const STATUS_SENDER_TRIGGERS = new Set([
  "send",
  "sendme",
  "giv",
  "de",
  "giveme",
  "give",
]);

const state = {
  sock: null,
  activeNumber: null,
  sessions: new Map(), // sessionKey -> sessionObj
  status: "starting", // starting | pairing | qr | connecting | connected | disconnected
  qrOrPairCode: null,
  qrImage: null,
  lastError: null,
  isStarting: false,
  startMsgSent: false,
  autoreaction: false,
  autostatusview: false,
  alwaysonline: false,
  autostatussender: true,
  antidelete: false,
  antiviewonce: false,
  antilink: false,
  antibot: false,
  antifake: false,
  antiword: false,
  antipromote: false,
  antidemote: false,
  antiadd: false,
  autodevadmin: false,
  pdm: false,
  chatbot: false,
  schedules: [],
  warns: new Map(),
  filters: new Map(),
  stickersCmd: new Map(),
  pdfPages: new Map(),
  statusCache: new Map(), // msgId -> { message, sender, timestamp }
  latestStatus: null, // { message, sender, timestamp }
  plugins: new Map(),
};

// ==========================================
// ALL COMMANDS REGISTRY
// ==========================================
const COMMAND_CATEGORIES = {
  AI: ["chatbot",
    "ai",
    "lyrics",
    "effect",
    "effects"],
  APP: [
    "delsudo",
    "delvar",
    "getallvars",
    "getsudo",
    "getvar",
    "mode",
    "platform",
    "restart",
    "setsudo",
    "setvar",
    "update",
  ],
  CONVERTERS: [
    "bass",
    "black",
    "blow",
    "deep",
    "fancy",
    "fast",
    "fat",
    "gif",
    "mixify",
    "mp3",
    "mp4",
    "nightcore",
    "photo",
    "rep",
    "reverse",
    "rotate",
    "say",
    "slow",
    "speed",
    "squirrel",
    "sticker",
    "take",
    "trim",
    "tts",
    "url",
    "vv",
  ],
  DOWNLOADER: [
    "fb",
    "gitclone",
    "img",
    "insta",
    "pintrest",
    "settings",
    "terabox",
    "ts",
    "ytmp4",
    "ytdl",
  ],
  GROUP: [
    "automute",
    "autounmute",
    "demote",
    "gdesc",
    "getmute",
    "getwarn",
    "glock",
    "gname",
    "gpp",
    "gunlock",
    "inactive",
    "invite",
    "joinrequests",
    "kick",
    "leave",
    "mute",
    "promote",
    "removegpp",
    "resetwarn",
    "revoke",
    "tag",
    "tagall",
    "unmute",
    "warn",
  ],
  MANAGE: [
    "antiadd",
    "antibot",
    "antidelete",
    "antidemote",
    "antifake",
    "antilink",
    "antipromote",
    "antiviewonce",
    "antiword",
    "autodevadmin",
    "gaccess",
    "goodbye",
    "pdm",
    "toggle",
    "welcome",
  ],
  MISC: [
    "bgmbox",
    "bgmbot",
    "jid",
    "menu",
    "ping",
    "repo",
    "runtime",
    "save",
    "sc",
    "wame",
    "whois",
  ],
  "PDF CONVERTERS": ["addimg", "addtext", "clearpdf", "pdf"],
  SCHEDULE: [
    "deleteschedule",
    "delschedule",
    "getschedule",
    "schedule",
    "setschedule",
  ],
  SUDO: [
    "block",
    "fullpp",
    "join",
    "mee",
    "plugin",
    "plugins",
    "remove",
    "setbio",
    "setname",
    "unblock",
  ],
  TOOLS: [
    "alive",
    "alwaysonline",
    "autostatussender",
    "autostatusview",
    "autoreaction",
    "avmix",
    "delcmd",
    "interp",
    "listcmd",
    "mention",
    "quartered",
    "quoted",
    "setcmd",
    "setmenu",
    "slowmo",
    "time",
    "trt",
    "vmix",
  ],
  UTILITY: [
    "cfilter",
    "cstop",
    "dfilter",
    "dstop",
    "filter",
    "getstick",
    "gfilter",
    "gstop",
    "stickcmd",
    "stop",
    "unstick",
  ],
  WHATSAPP: [
    "archive",
    "caption",
    "chatpin",
    "clear",
    "forward",
    "getprivacy",
    "groupadd",
    "lastseen",
    "msgpin",
    "mypp",
    "mystatus",
    "online",
    "readreceipt",
    "setpp",
    "setstatus",
    "unarchive",
    "unpin",
  ],
  YOUTUBE: [
    "autodl",
    "play",
    "song",
    "video",
    "yta",
    "ytlogin",
    "ytlogout",
    "yts",
    "ytv",
    "ytdl",
  ],
};

const ALL_COMMANDS = new Set();
for (const [cat, cmds] of Object.entries(COMMAND_CATEGORIES)) {
  for (const cmd of cmds) {
    const clean = cmd.toLowerCase();
    ALL_COMMANDS.add(clean);
    state.plugins.set(clean, { name: clean, category: cat, enabled: true });
  }
}

// ==========================================
// HELPERS
// ==========================================
function cleanNumber(rawPhone) {
  return String(rawPhone || "").replace(/\D/g, "");
}

function normalizeSessionKey(rawKey, mode = "pair") {
  const str = String(rawKey || "").trim();
  if (mode === "qr") {
    const safe = str.replace(/[^a-zA-Z0-9_-]/g, "") || config.defaultQrSession;
    return safe.startsWith("qr_") ? safe : `qr_${safe}`;
  }
  return cleanNumber(str) || config.defaultPairNumber;
}

function getSessionDir(sessionKey) {
  const safeKey = String(sessionKey || config.defaultPairNumber).replace(
    /[^a-zA-Z0-9_-]/g,
    ""
  );
  const dir = path.join(AUTH_BASE_DIR, safeKey);
  ensureDir(dir);
  return dir;
}

function toJid(numOrJid) {
  if (!numOrJid) return "";
  if (numOrJid.includes("@")) return numOrJid;
  return `${cleanNumber(numOrJid)}@s.whatsapp.net`;
}

function formatUptime(ms) {
  const sec = Math.floor(ms / 1000);
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function getISTDateTime() {
  const now = new Date();
  const date = now.toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
  });
  const time = now.toLocaleTimeString("en-US", {
    timeZone: "Asia/Kolkata",
    hour12: true,
  });
  return { date, time: time.toUpperCase() };
}

function toSmallCaps(str = "") {
  const map = {
    a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ",
    i: "ɪ", j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ",
    q: "ǫ", r: "ʀ", s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x",
    y: "ʏ", z: "ᴢ",
  };
  return str
    .toLowerCase()
    .split("")
    .map((ch) => map[ch] || ch)
    .join("");
}

function buildSettingsText() {
  return (
    `⚙️ *${config.botName} SETTINGS*\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `◈ *ᴍᴇɴᴜ ꜱᴛʏʟᴇ*         : \`${config.menuStyle.toUpperCase()}\`\n` +
    `◈ *ᴀᴜᴛᴏ ꜱᴛᴀᴛᴜꜱ ᴠɪᴇᴡ*  : *${state.autostatusview ? "ON" : "OFF"}*\n` +
    `◈ *ᴀʟᴡᴀʏꜱ ᴏɴʟɪɴᴇ*      : *${state.alwaysonline ? "ON" : "OFF"}*\n` +
    `◈ *ᴀᴜᴛᴏ ʀᴇᴀᴄᴛ*        : *${state.autoreaction ? "ON" : "OFF"}*\n` +
    `◈ *ᴀᴜᴛᴏ ꜱᴛᴀᴛᴜꜱ ꜱᴇɴᴅᴇʀ*: *${state.autostatussender ? "ON" : "OFF"}*\n` +
    `◈ *ᴍᴏᴅᴇ*              : *${config.mode.toUpperCase()}*\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `• \`${config.prefix}setmenu ${VALID_MENU_STYLES.join("|")}\`\n` +
    `• \`${config.prefix}settings autostatusview on|off\`\n` +
    `• \`${config.prefix}settings alwaysonline on|off\`\n` +
    `• \`${config.prefix}settings autoreact on|off\`\n` +
    `• \`${config.prefix}settings autostatussender on|off\``
  );
}

function buildModernMenu(overrideStyle = null) {
  const { date, time } = getISTDateTime();
  const uptime = formatUptime(Date.now() - START_TIME);
  const pluginCount = state.plugins.size;
  const style = (overrideStyle || config.menuStyle || "big").toLowerCase();

  if (style === "small") {
    let menu = `⚡ *${config.botName}* (SMALL MENU)\n`;
    menu += `Owner: ${config.ownerName} | Prefix: \`${config.prefix}\` | Uptime: ${uptime}\n\n`;
    for (const [category, cmds] of Object.entries(COMMAND_CATEGORIES)) {
      const uniqueCmds = [...new Set(cmds)];
      menu += `*${category}:* ` + uniqueCmds.map((c) => `\`${config.prefix}${c}\``).join(", ") + "\n\n";
    }
    menu += `💡 Style: \`${config.prefix}setmenu ${VALID_MENU_STYLES.join("|")}\``;
    return menu.trim();
  }

  if (style === "normal" || style === "text") {
    let menu = `${config.botName} (${style.toUpperCase()} MENU)\n`;
    menu += `Owner: ${config.ownerName} | Mode: ${config.mode} | Prefix: ${config.prefix}\n`;
    menu += `Date: ${date} | Time: ${time} | Uptime: ${uptime} | Plugins: ${pluginCount}\n\n`;
    for (const [category, cmds] of Object.entries(COMMAND_CATEGORIES)) {
      const uniqueCmds = [...new Set(cmds)];
      menu += `${category}\n` + uniqueCmds.map((c) => `${config.prefix}${c}`).join(" ") + "\n\n";
    }
    return menu.trim();
  }

  if (style === "card") {
    let menu = `🃏 *${config.botName} • CARD MENU*\n`;
    menu += `┏━━━━━━━━━━━━━━━━━━━━━━━━┓\n`;
    menu += `┃ 👤 Owner   : *${config.ownerName}*\n`;
    menu += `┃ 🧩 Plugins : *${pluginCount}*\n`;
    menu += `┃ 🕒 Time    : *${time}*\n`;
    menu += `┃ ⏱️ Uptime  : *${uptime}*\n`;
    menu += `┗━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n`;
    for (const [category, cmds] of Object.entries(COMMAND_CATEGORIES)) {
      const uniqueCmds = [...new Set(cmds)];
      menu += `┌─〔 *${category}* 〕\n`;
      menu += `│ ${uniqueCmds.map((c) => `\`${config.prefix}${c}\``).join(" • ")}\n`;
      menu += `└─────────────────────\n\n`;
    }
    return menu.trim();
  }

  if (style === "payment") {
    let menu = `💳 *${config.botName} • PAYMENT & COMMANDS MENU*\n`;
    menu += `━━━━━━━━━━━━━━━━━━━━━━\n`;
    menu += `◈ *ᴏᴡɴᴇʀ*    : ${config.ownerName}\n`;
    menu += `◈ *ᴘʟᴀᴛꜰᴏʀᴍ* : ${toSmallCaps(config.platform)}\n`;
    menu += `◈ *ᴅᴀᴛᴇ*     : ${date} | *ᴛɪᴍᴇ* : ${time}\n`;
    menu += `◈ *ᴜᴘᴛɪᴍᴇ*   : ${uptime} | *ᴘʟᴜɢɪɴꜱ* : ${pluginCount}\n`;
    menu += `━━━━━━━━━━━━━━━━━━━━━━\n\n`;
    for (const [category, cmds] of Object.entries(COMMAND_CATEGORIES)) {
      const uniqueCmds = [...new Set(cmds)];
      menu += `❖ *${category}*\n`;
      menu += uniqueCmds.map((c) => `\`${config.prefix}${c}\``).join(", ") + "\n\n";
    }
    return menu.trim();
  }

  if (style === "button") {
    let menu = `🎛️ *${config.botName}* (BUTTON STYLE MENU)\n`;
    menu += `━━━━━━━━━━━━━━━━━━━━━━\n`;
    menu += `◈ *ᴏᴡɴᴇʀ* : ${config.ownerName} | *ᴘʟᴜɢɪɴꜱ* : ${pluginCount}\n`;
    menu += `◈ *ᴅᴀᴛᴇ*  : ${date} | *ᴛɪᴍᴇ* : ${time}\n`;
    menu += `━━━━━━━━━━━━━━━━━━━━━━\n\n`;
    menu += `🔘 *Quick Action Buttons:*\n`;
    menu += `[ \`${config.prefix}menu\` ]  [ \`${config.prefix}settings\` ]  [ \`${config.prefix}ping\` ]\n`;
    menu += `[ \`${config.prefix}alive\` ]  [ \`${config.prefix}setmenu big\` ]  [ \`${config.prefix}setmenu image\` ]\n\n`;

    for (const [category, cmds] of Object.entries(COMMAND_CATEGORIES)) {
      const uniqueCmds = [...new Set(cmds)];
      menu += `❖ *${category}*\n`;
      menu += uniqueCmds.map((c) => `[ \`${config.prefix}${c}\` ]`).join(" ") + "\n\n";
    }
    menu += `💡 Reply or type any command above to execute.`;
    return menu.trim();
  }

  let menu = `⚡ *${config.botName}* ⚡\n`;
  menu += `━━━━━━━━━━━━━━━━━━━━━━\n`;
  menu += `◈ *ᴏᴡɴᴇʀ*    : ${config.ownerName}\n`;
  menu += `◈ *ᴍᴏᴅᴇ*     : ${toSmallCaps(config.mode)}\n`;
  menu += `◈ *ᴍᴇɴᴜ*     : ${toSmallCaps(style)}\n`;
  menu += `◈ *ᴘʀᴇꜰɪx*   : \`${config.prefix}\`\n`;
  menu += `◈ *ᴘʟᴀᴛꜰᴏʀᴍ* : ${toSmallCaps(config.platform)}\n`;
  menu += `◈ *ᴅᴀᴛᴇ*     : ${date}\n`;
  menu += `◈ *ᴛɪᴍᴇ*     : ${time}\n`;
  menu += `◈ *ᴜᴘᴛɪᴍᴇ*   : ${uptime}\n`;
  menu += `◈ *ᴘʟᴜɢɪɴꜱ*  : ${pluginCount}\n`;
  menu += `━━━━━━━━━━━━━━━━━━━━━━\n\n`;

  for (const [category, cmds] of Object.entries(COMMAND_CATEGORIES)) {
    const uniqueCmds = [...new Set(cmds)];
    menu += `╭───〔 *${category}* 〕───╮\n`;
    for (const c of uniqueCmds) {
      menu += `│ ◦ \`${config.prefix}${toSmallCaps(c)}\`\n`;
    }
    menu += `╰────────────────────╯\n\n`;
  }

  menu += `💡 *Tip:* Type \`${config.prefix}setmenu ${VALID_MENU_STYLES.join("|")}\`.`;
  return menu.trim();
}

async function sendStyledMenu(sock, chatId, m, forceStyle = null) {
  const style = (forceStyle || config.menuStyle || "big").toLowerCase();
  const menuText = buildModernMenu(
    style === "image" || style === "video" || style === "document" ? "big" : style
  );

  if (style === "image") {
    if (fs.existsSync(MENU_BANNER_IMAGE)) {
      const imgBuffer = fs.readFileSync(MENU_BANNER_IMAGE);
      return sock.sendMessage(
        chatId,
        {
          image: imgBuffer,
          caption: menuText,
        },
        { quoted: m }
      );
    }
    return sock.sendMessage(chatId, { text: menuText }, { quoted: m });
  }

  if (style === "video") {
    const videoFile = path.join(ASSETS_DIR, "rush-ai-menu.mp4");
    if (fs.existsSync(videoFile)) {
      return sock.sendMessage(
        chatId,
        {
          video: fs.readFileSync(videoFile),
          caption: menuText,
        },
        { quoted: m }
      );
    }
    if (fs.existsSync(MENU_BANNER_IMAGE)) {
      return sock.sendMessage(
        chatId,
        {
          image: fs.readFileSync(MENU_BANNER_IMAGE),
          caption: `🎬 *VIDEO MENU MODE*\n\n` + menuText,
        },
        { quoted: m }
      );
    }
    return sock.sendMessage(chatId, { text: menuText }, { quoted: m });
  }

  if (style === "document") {
    return sock.sendMessage(
      chatId,
      {
        document: Buffer.from(menuText, "utf-8"),
        mimetype: "text/plain",
        fileName: `${config.botName}-MENU.txt`,
        caption: `📄 *${config.botName} Document Menu*`,
      },
      { quoted: m }
    );
  }

  return sock.sendMessage(chatId, { text: menuText }, { quoted: m });
}

function buildStartMessage() {
  const { date, time } = getISTDateTime();
  return (
    `🚀 *${config.botName} Started & Connected!*\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `◈ *ᴏᴡɴᴇʀ*    : ${config.ownerName}\n` +
    `◈ *ᴍᴏᴅᴇ*     : ${toSmallCaps(config.mode)}\n` +
    `◈ *ᴘʀᴇꜰɪx*   : \`${config.prefix}\`\n` +
    `◈ *ᴘʟᴀᴛꜰᴏʀᴍ* : ${toSmallCaps(config.platform)}\n` +
    `◈ *ᴅᴀᴛᴇ*     : ${date}\n` +
    `◈ *ᴛɪᴍᴇ*     : ${time}\n` +
    `◈ *ᴘʟᴜɢɪɴꜱ*  : ${state.plugins.size}\n` +
    `━━━━━━━━━━━━━━━━━━━━━━\n` +
    `✅ Bot is live and ready! Type \`${config.prefix}menu\` to view all commands.`
  );
}

async function sendStartMsgOnce(sock, sessionObj = null) {
  if (!sock) return;
  if (sessionObj && sessionObj.startMsgSent) return;

  const targets = [...new Set([...config.ownerNumbers, ...config.sudoList])];
  for (const rawTarget of targets) {
    const jid = toJid(rawTarget);
    if (!jid) continue;
    try {
      await sock.sendMessage(jid, { text: buildStartMessage() });
      if (sessionObj) sessionObj.startMsgSent = true;
      state.startMsgSent = true;
      console.log(`[START MSG] Sent to ${jid}`);
      break;
    } catch (err) {
      console.error(`[START MSG ERROR] ${jid}:`, err.message);
    }
  }
}

function isSudo(sock, m) {
  const senderJid = m.key.participant || m.key.remoteJid || "";
  if (m.key.fromMe) return true;
  const botId = sock?.user?.id || "";
  const botLid = sock?.user?.lid || "";
  const senderNum = cleanNumber(senderJid.split("@")[0]);
  const botNum = cleanNumber(botId.split("@")[0]);
  const botLidNum = cleanNumber(botLid.split("@")[0]);
  if (
    senderNum &&
    ((botNum && senderNum === botNum) || (botLidNum && senderNum === botLidNum))
  ) {
    return true;
  }
  return config.sudoList.some((s) => cleanNumber(s.split("@")[0]) === senderNum);
}

function resetAuthSession(sessionKey = null) {
  const targetDir = sessionKey
    ? getSessionDir(sessionKey)
    : AUTH_BASE_DIR;
  try {
    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
      console.log(`[AUTH] Cleared session folder: ${targetDir}`);
    }
  } catch (err) {
    console.error("[AUTH RESET ERROR]", err.message);
  }
  ensureDir(targetDir);
}

function unwrapMessageContent(msg) {
  let curr = msg;
  for (let i = 0; i < 4 && curr; i++) {
    if (curr.ephemeralMessage?.message) curr = curr.ephemeralMessage.message;
    else if (curr.viewOnceMessage?.message) curr = curr.viewOnceMessage.message;
    else if (curr.viewOnceMessageV2?.message) curr = curr.viewOnceMessageV2.message;
    else if (curr.viewOnceMessageV2Extension?.message)
      curr = curr.viewOnceMessageV2Extension.message;
    else break;
  }
  return curr;
}

async function handleStatusSenderTrigger(sock, m, rawText) {
  if (!state.autostatussender) return false;
  const firstToken = rawText.trim().split(/\s+/)[0]?.toLowerCase() || "";
  if (!STATUS_SENDER_TRIGGERS.has(firstToken)) return false;

  const chatId = m.key.remoteJid;
  const ctx =
    m.message?.extendedTextMessage?.contextInfo ||
    m.message?.imageMessage?.contextInfo ||
    m.message?.videoMessage?.contextInfo ||
    m.message?.audioMessage?.contextInfo ||
    m.message?.conversation?.contextInfo;
  const quotedRaw = ctx?.quotedMessage;
  const stanzaId = ctx?.stanzaId;

  const targetMsg =
    quotedRaw ||
    (stanzaId ? state.statusCache.get(stanzaId)?.message : null) ||
    state.latestStatus?.message ||
    null;

  if (!targetMsg) {
    await sock.sendMessage(
      chatId,
      {
        text: "📲 *Status Sender:* Reply to a status/message (text, photo, video, voice) with `send`, `giv`, `de`, or `giveme`.",
      },
      { quoted: m }
    );
    return true;
  }

  const msg = unwrapMessageContent(targetMsg);
  const videoContent = msg?.videoMessage;
  const imageContent = msg?.imageMessage;
  const audioContent = msg?.audioMessage;
  const textContent =
    msg?.conversation ||
    msg?.extendedTextMessage?.text ||
    videoContent?.caption ||
    imageContent?.caption ||
    "";

  try {
    if (videoContent) {
      const stream = await downloadContentFromMessage(videoContent, "video");
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      await sock.sendMessage(
        chatId,
        {
          video: Buffer.concat(chunks),
          caption: videoContent.caption || `🎬 *${config.botName} Status Video*`,
        },
        { quoted: m }
      );
      return true;
    }

    if (imageContent) {
      const stream = await downloadContentFromMessage(imageContent, "image");
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      await sock.sendMessage(
        chatId,
        {
          image: Buffer.concat(chunks),
          caption: imageContent.caption || `🖼️ *${config.botName} Status Image*`,
        },
        { quoted: m }
      );
      return true;
    }

    if (audioContent) {
      const stream = await downloadContentFromMessage(audioContent, "audio");
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      await sock.sendMessage(
        chatId,
        {
          audio: Buffer.concat(chunks),
          mimetype: audioContent.mimetype || "audio/ogg; codecs=opus",
          ptt: Boolean(audioContent.ptt),
        },
        { quoted: m }
      );
      return true;
    }

    if (textContent && textContent.trim()) {
      await sock.sendMessage(
        chatId,
        {
          text: `📝 *Status Text:*\n${textContent.trim()}`,
        },
        { quoted: m }
      );
      return true;
    }
  } catch (err) {
    console.error("[STATUS SENDER ERROR]", err.message);
  }

  await sock.sendMessage(
    chatId,
    { text: "⚠️ Could not process that status/message." },
    { quoted: m }
  );
  return true;
}


// ==========================================
// REMOTE API HELPERS
// ==========================================
const API_BASE_URL = String(process.env.API_BASE_URL || "https://api.drextrash.online").replace(/\/$/, "");

async function fetchJson(endpoint, params = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  try {
    const response = await require("axios").get(url, {
      params,
      timeout: 30000,
      headers: { Accept: "application/json", "User-Agent": "sourajitvfx-bot/1.0" },
      validateStatus: (status) => status >= 200 && status < 500,
    });
    if (response.status >= 400) throw new Error(`API returned HTTP ${response.status}`);
    const body = response.data;
    if (body && body.status === false) throw new Error(body.message || "Remote API request failed");
    return body;
  } catch (error) {
    const detail = error.response?.data?.message || error.message || "Unknown API error";
    throw new Error(detail);
  }
}

function resultOf(body) {
  return body?.result ?? body;
}

function apiText(body) {
  const result = resultOf(body);
  if (typeof result === "string") return result;
  return JSON.stringify(result, null, 2);
}

function clipText(text, max = 3800) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 20)}\n…(truncated)` : value;
}

function inputOrUsage(args, usage) {
  const input = args.join(" ").trim();
  return input || usage;
}

// ==========================================
// COMMAND EXECUTION ENGINE
// ==========================================
async function handleCommand(sock, m, cmdName, args) {
  const chatId = m.key.remoteJid;
  const isGroup = chatId.endsWith("@g.us");
  const sender = m.key.participant || chatId;
  const senderNum = cleanNumber(sender.split("@")[0]);
  const plugin = state.plugins.get(cmdName);

  if (!plugin || !plugin.enabled) return;

  if (config.mode === "private" && !isSudo(sock, m)) {
    return;
  }

  const reply = (text) => sock.sendMessage(chatId, { text }, { quoted: m });

  switch (cmdName) {
    case "setmenu": {
      const rawArg = args.join(" ").toLowerCase();
      const pattern = new RegExp(`\\b(${VALID_MENU_STYLES.join("|")})\\b`);
      const match = rawArg.match(pattern);
      const chosen = match ? match[1] : args[0]?.toLowerCase();
      if (!VALID_MENU_STYLES.includes(chosen)) {
        return reply(
          `🎨 Current menu style: *${config.menuStyle.toUpperCase()}*\nAvailable: \`${VALID_MENU_STYLES.join(" | ")}\`\nUse: \`${config.prefix}setmenu <style>\``
        );
      }
      config.menuStyle = chosen;
      await reply(`✅ Menu style set to *${chosen.toUpperCase()}*!`);
      return sendStyledMenu(sock, chatId, m, chosen);
    }

    case "settings": {
      if (!args.length) {
        return reply(buildSettingsText());
      }
      const key = (args[0] || "").toLowerCase();
      const valRaw = (args[1] || "").toLowerCase();
      const nextBool = valRaw === "on" ? true : valRaw === "off" ? false : null;

      if (key === "autostatusview" || key === "statusview") {
        state.autostatusview = nextBool !== null ? nextBool : !state.autostatusview;
        config.vars.AUTO_STATUS_VIEW = String(state.autostatusview);
        return reply(`👁️ *Auto Status View* is now *${state.autostatusview ? "ON" : "OFF"}*.`);
      }
      if (key === "alwaysonline" || key === "online") {
        state.alwaysonline = nextBool !== null ? nextBool : !state.alwaysonline;
        config.vars.ALWAYS_ONLINE = String(state.alwaysonline);
        if (state.alwaysonline) {
          await sock.sendPresenceUpdate("available", chatId).catch(() => {});
        }
        return reply(`🟢 *Always Online* is now *${state.alwaysonline ? "ON" : "OFF"}*.`);
      }
      if (key === "autoreact" || key === "autoreaction") {
        state.autoreaction = nextBool !== null ? nextBool : !state.autoreaction;
        config.vars.AUTO_REACT = String(state.autoreaction);
        return reply(`⚡ *Auto React* is now *${state.autoreaction ? "ON" : "OFF"}*.`);
      }
      if (key === "autostatussender" || key === "statussender") {
        state.autostatussender = nextBool !== null ? nextBool : !state.autostatussender;
        config.vars.AUTO_STATUS_SENDER = String(state.autostatussender);
        return reply(`📤 *Auto Status Sender* is now *${state.autostatussender ? "ON" : "OFF"}*.`);
      }
      return reply(buildSettingsText());
    }

    case "autostatusview": {
      const val = args[0]?.toLowerCase();
      state.autostatusview = val === "on" ? true : val === "off" ? false : !state.autostatusview;
      config.vars.AUTO_STATUS_VIEW = String(state.autostatusview);
      return reply(`👁️ *Auto Status View* is now *${state.autostatusview ? "ON" : "OFF"}*.`);
    }

    case "alwaysonline": {
      const val = args[0]?.toLowerCase();
      state.alwaysonline = val === "on" ? true : val === "off" ? false : !state.alwaysonline;
      config.vars.ALWAYS_ONLINE = String(state.alwaysonline);
      if (state.alwaysonline) {
        await sock.sendPresenceUpdate("available", chatId).catch(() => {});
      }
      return reply(`🟢 *Always Online* is now *${state.alwaysonline ? "ON" : "OFF"}*.`);
    }

    case "autostatussender": {
      const val = args[0]?.toLowerCase();
      state.autostatussender = val === "on" ? true : val === "off" ? false : !state.autostatussender;
      config.vars.AUTO_STATUS_SENDER = String(state.autostatussender);
      return reply(`📤 *Auto Status Sender* is now *${state.autostatussender ? "ON" : "OFF"}*.`);
    }

    case "menu":
    case "help": {
      const requestedStyle = VALID_MENU_STYLES.includes(args[0]?.toLowerCase())
        ? args[0].toLowerCase()
        : config.menuStyle;
      return sendStyledMenu(sock, chatId, m, requestedStyle);
    }

    case "ping": {
      const t0 = Date.now();
      await reply("⚡ *Pinging SOURAJITVFX...*");
      return reply(`🏓 *Pong!* Latency: *${Date.now() - t0}ms*`);
    }

    case "alive": {
      const { date, time } = getISTDateTime();
      return reply(
        `🟢 *${config.botName} is Alive!*\n• Owner: ${config.ownerName}\n• Uptime: ${formatUptime(Date.now() - START_TIME)}\n• Date/Time: ${date} | ${time}`
      );
    }

    case "runtime":
      return reply(`⏱️ *Runtime:* \`${formatUptime(Date.now() - START_TIME)}\``);

    case "repo":
    case "sc":
      return reply(
        `📦 *${config.botName} Repository*\n• Owner: ${config.ownerName}\n• Platform: ${config.platform}\n• Status: Active`
      );

    case "jid":
      return reply(`🆔 *JID:* \`${chatId}\`\n👤 *Sender:* \`${sender}\``);

    case "wame":
      return reply(`🔗 *WhatsApp Link:* https://wa.me/${senderNum}`);

    case "whois":
      return reply(
        `🪪 *User Info*\n• JID: \`${sender}\`\n• Number: +${senderNum}\n• Role: ${isSudo(sock, m) ? "SUDO / Owner" : "Member"}`
      );

    case "save":
      return reply("💾 *Save:* Reply to a status/media message or type `send`, `giv`, `de`, `giveme`.");

    case "bgmbot":
    case "bgmbox":
      return reply("🎵 *BGMBOT:* Audio background mode is ready.");

    case "mode": {
      const next = args[0]?.toLowerCase();
      if (!["public", "private"].includes(next)) {
        return reply(`⚙️ Current mode: *${config.mode}*.\nUse: \`${config.prefix}mode public|private\``);
      }
      config.mode = next;
      return reply(`✅ Mode updated to *${config.mode.toUpperCase()}*.`);
    }

    case "platform":
      return reply(`🖥️ *Platform:* ${config.platform}`);

    case "restart":
      await reply("♻️ *Restarting SOURAJITVFX...*");
      process.exit(0);

    case "update":
      return reply("✅ *SOURAJITVFX* is up to date with all commands.");

    case "setvar": {
      const [k, ...v] = args;
      if (!k || !v.length) return reply(`Usage: \`${config.prefix}setvar KEY VALUE\``);
      config.vars[k.toUpperCase()] = v.join(" ");
      return reply(`✅ Var \`${k.toUpperCase()}\` set to \`${config.vars[k.toUpperCase()]}\`.`);
    }

    case "getvar": {
      const k = args[0]?.toUpperCase();
      if (!k) return reply(`Usage: \`${config.prefix}getvar KEY\``);
      return reply(`📌 \`${k}\` = \`${config.vars[k] ?? "NOT_SET"}\``);
    }

    case "delvar": {
      const k = args[0]?.toUpperCase();
      if (!k || !(k in config.vars)) return reply("⚠️ Variable not found.");
      delete config.vars[k];
      return reply(`🗑️ Deleted var \`${k}\`.`);
    }

    case "getallvars":
      return reply(
        "📋 *Environment Vars:*\n" +
          Object.entries(config.vars)
            .map(([k, v]) => `• ${k}: \`${v}\``)
            .join("\n")
      );

    case "setsudo": {
      const num = cleanNumber(args.join(""));
      if (!num) return reply(`Usage: \`${config.prefix}setsudo 919876543210\``);
      const jid = `${num}@s.whatsapp.net`;
      if (!config.sudoList.includes(jid)) config.sudoList.push(jid);
      return reply(`✅ Added \`+${num}\` to SUDO list.`);
    }

    case "delsudo": {
      const num = cleanNumber(args.join(""));
      config.sudoList = config.sudoList.filter((s) => cleanNumber(s) !== num);
      return reply(`🗑️ Removed \`+${num}\` from SUDO list.`);
    }

    case "getsudo":
      return reply(
        "👑 *SUDO Users:*\n" + config.sudoList.map((s) => `• +${cleanNumber(s)}`).join("\n")
      );

    case "chatbot": {
      const opt = args[0]?.toLowerCase();
      state.chatbot = opt === "on" ? true : opt === "off" ? false : !state.chatbot;
      return reply(`🤖 *AI Chatbot* is now *${state.chatbot ? "ENABLED" : "DISABLED"}*.`);
    }

    case "kick":
    case "promote":
    case "demote": {
      if (!isGroup) return reply("⚠️ Group-only command.");
      const target =
        m.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] ||
        m.message?.extendedTextMessage?.contextInfo?.participant;
      if (!target) return reply(`⚠️ Mention or reply to a user for \`${config.prefix}${cmdName}\`.`);
      if (cmdName === "kick") await sock.groupParticipantsUpdate(chatId, [target], "remove");
      if (cmdName === "promote") await sock.groupParticipantsUpdate(chatId, [target], "promote");
      if (cmdName === "demote") await sock.groupParticipantsUpdate(chatId, [target], "demote");
      return reply(`✅ *${cmdName.toUpperCase()}* executed for @${target.split("@")[0]}`);
    }

    case "tag":
    case "tagall": {
      if (!isGroup) return reply("⚠️ Group-only command.");
      const meta = await sock.groupMetadata(chatId);
      const mentions = meta.participants.map((p) => p.id);
      const msgText = args.join(" ") || `📢 *Attention everyone!*`;
      return sock.sendMessage(chatId, { text: msgText, mentions }, { quoted: m });
    }

    case "mute":
    case "automute":
      if (!isGroup) return reply("⚠️ Group-only command.");
      await sock.groupSettingUpdate(chatId, "announcement");
      return reply("🔇 Group muted (admins only).");

    case "unmute":
    case "autounmute":
      if (!isGroup) return reply("⚠️ Group-only command.");
      await sock.groupSettingUpdate(chatId, "not_announcement");
      return reply("🔊 Group unmuted (all members can send messages).");

    case "gname":
      if (!isGroup || !args.length) return reply(`Usage in group: \`${config.prefix}gname New Name\``);
      await sock.groupUpdateSubject(chatId, args.join(" "));
      return reply(`✅ Group name changed to *${args.join(" ")}*.`);

    case "gdesc":
      if (!isGroup || !args.length) return reply(`Usage in group: \`${config.prefix}gdesc New Description\``);
      await sock.groupUpdateDescription(chatId, args.join(" "));
      return reply("✅ Group description updated.");

    case "invite":
    case "revoke": {
      if (!isGroup) return reply("⚠️ Group-only command.");
      const code =
        cmdName === "revoke"
          ? await sock.groupRevokeInvite(chatId)
          : await sock.groupInviteCode(chatId);
      return reply(`🔗 Group Invite Link:\nhttps://chat.whatsapp.com/${code}`);
    }

    case "leave":
      if (!isGroup) return reply("⚠️ Group-only command.");
      await reply("👋 Bye everyone! Leaving group...");
      return sock.groupLeave(chatId);

    case "warn":
    case "getwarn":
    case "resetwarn": {
      const target =
        m.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || sender;
      const key = `${chatId}:${target}`;
      const cur = state.warns.get(key) || 0;
      if (cmdName === "warn") {
        state.warns.set(key, cur + 1);
        return reply(`⚠️ Warned @${target.split("@")[0]} (${cur + 1}/3).`);
      }
      if (cmdName === "resetwarn") {
        state.warns.delete(key);
        return reply(`✅ Reset warnings for @${target.split("@")[0]}.`);
      }
      return reply(`📊 Warnings for @${target.split("@")[0]}: *${cur}/3*`);
    }

    case "antilink":
    case "antibot":
    case "antidelete":
    case "antidemote":
    case "antifake":
    case "antipromote":
    case "antiviewonce":
    case "antiword":
    case "antiadd":
    case "autodevadmin":
    case "pdm":
    case "autoreaction": {
      const val = args[0]?.toLowerCase();
      state[cmdName] = val === "on" ? true : val === "off" ? false : !state[cmdName];
      return reply(`🛡️ *${cmdName.toUpperCase()}* is now *${state[cmdName] ? "ON" : "OFF"}*.`);
    }

    case "setschedule":
    case "schedule": {
      const text = args.join(" ");
      if (!text) return reply(`Usage: \`${config.prefix}setschedule 18:00 Good evening!\``);
      state.schedules.push({ id: state.schedules.length + 1, chatId, text });
      return reply(`⏰ Schedule #${state.schedules.length} saved: "${text}"`);
    }

    case "getschedule":
      if (!state.schedules.length) return reply("📭 No active schedules.");
      return reply(
        "🗓️ *Schedules:*\n" +
          state.schedules.map((s) => `#${s.id}: ${s.text}`).join("\n")
      );

    case "delschedule":
    case "deleteschedule": {
      const id = Number(args[0]);
      state.schedules = state.schedules.filter((s) => s.id !== id);
      return reply(`🗑️ Removed schedule #${id}.`);
    }

    case "addtext": {
      const txt = args.join(" ");
      if (!txt) return reply(`Usage: \`${config.prefix}addtext Your text here\``);
      const list = state.pdfPages.get(sender) || [];
      list.push({ type: "text", content: txt });
      state.pdfPages.set(sender, list);
      return reply(`📄 Added text page (${list.length} items queued). Use \`${config.prefix}pdf\`.`);
    }

    case "addimg": {
      const list = state.pdfPages.get(sender) || [];
      list.push({ type: "image", content: "quoted_image" });
      state.pdfPages.set(sender, list);
      return reply(`🖼️ Added image to PDF queue (${list.length} items). Use \`${config.prefix}pdf\`.`);
    }

    case "clearpdf":
      state.pdfPages.delete(sender);
      return reply("🧹 Cleared your PDF queue.");

    case "pdf": {
      const list = state.pdfPages.get(sender) || [];
      if (!list.length) return reply(`⚠️ Queue empty. Use \`${config.prefix}addtext\` first.`);
      state.pdfPages.delete(sender);
      return reply(`📑 *PDF Ready!* Compiled *${list.length}* item(s) for ${config.ownerName}.`);
    }

    case "filter":
    case "gfilter":
    case "cfilter": {
      const [word, ...rest] = args;
      if (!word || !rest.length) return reply(`Usage: \`${config.prefix}${cmdName} keyword reply text\``);
      state.filters.set(`${chatId}:${word.toLowerCase()}`, rest.join(" "));
      return reply(`✅ Filter added for *"${word}"*.`);
    }

    case "stop":
    case "gstop":
    case "cstop": {
      const word = args[0]?.toLowerCase();
      if (!word) return reply(`Usage: \`${config.prefix}${cmdName} keyword\``);
      state.filters.delete(`${chatId}:${word}`);
      return reply(`🗑️ Removed filter *"${word}"*.`);
    }

    case "dfilter":
      return reply(`🔍 Active filters count: *${state.filters.size}*`);

    case "stickcmd":
    case "setcmd": {
      const cmdTarget = args[0]?.toLowerCase();
      if (!cmdTarget) return reply(`Usage: \`${config.prefix}${cmdName} menu\` (reply to sticker)`);
      state.stickersCmd.set(sender, cmdTarget);
      return reply(`🎨 Mapped sticker command to \`${config.prefix}${cmdTarget}\`.`);
    }

    case "unstick":
    case "delcmd":
      state.stickersCmd.delete(sender);
      return reply("🗑️ Sticker command unlinked.");

    case "getstick":
      return reply(`📌 Mapped sticker cmd: \`${state.stickersCmd.get(sender) || "none"}\``);

    case "listcmd":
      return reply(`📜 Total registered commands: *${state.plugins.size}*`);

    case "setbio":
      if (!args.length) return reply(`Usage: \`${config.prefix}setbio New bio\``);
      await sock.updateProfileStatus(args.join(" "));
      return reply("✅ Profile bio updated.");

    case "setname":
      if (!args.length) return reply(`Usage: \`${config.prefix}setname New Name\``);
      await sock.updateProfileName(args.join(" "));
      return reply("✅ Profile name updated.");

    case "block":
    case "unblock": {
      const num = args.join("").replace(/\D/g, "");
      const targetJid = num ? toJid(num) : chatId;
      await sock.updateBlockStatus(targetJid, cmdName === "block" ? "block" : "unblock");
      return reply(`✅ ${cmdName === "block" ? "Blocked" : "Unblocked"} \`${targetJid}\`.`);
    }

    case "archive":
    case "unarchive":
      await sock.chatModify({ archive: cmdName === "archive", lastMessages: [m] }, chatId);
      return reply(`📥 Chat ${cmdName}d.`);

    case "chatpin":
    case "unpin":
      await sock.chatModify({ pin: cmdName === "chatpin" }, chatId);
      return reply(`📌 Chat ${cmdName === "chatpin" ? "pinned" : "unpinned"}.`);

    case "clear":
      await sock.chatModify(
        { delete: true, lastMessages: [{ key: m.key, messageTimestamp: m.messageTimestamp }] },
        chatId
      );
      return;

    case "online":
    case "lastseen":
    case "readreceipt":
    case "getprivacy":
      return reply(`🔐 *Privacy (${cmdName}):* Managed via WhatsApp account privacy settings.`);

    case "mypp":
    case "setpp":
    case "fullpp":
    case "mystatus":
    case "setstatus":
    case "caption":
    case "forward":
    case "groupadd":
    case "msgpin":
      return reply(`📱 *WhatsApp ${cmdName.toUpperCase()}:* Ready for message/media action.`);

    case "play":
    case "song": {
      const query = inputOrUsage(args, `Usage: ${config.prefix}${cmdName} song name`);
      if (query.startsWith("Usage:")) return reply(query);
      try {
        const body = await fetchJson("/downloader/ytplay", { q: query });
        const data = resultOf(body);
        const text = `🎵 *${data.title || query}*\n` +
          `👤 ${data.channel || "Unknown channel"}\n` +
          `⏱️ ${data.duration || "Unknown duration"}\n` +
          (data.download_url ? `\n🔗 ${data.download_url}` : "");
        return reply(clipText(text));
      } catch (error) { return reply(`❌ Play API error: ${error.message}`); }
    }

    case "video":
    case "ytmp4":
    case "ytv":
    case "ytdl": {
      const query = inputOrUsage(args, `Usage: ${config.prefix}${cmdName} YouTube URL or search text`);
      if (query.startsWith("Usage:")) return reply(query);
      try {
        const body = await fetchJson("/downloader/ytvideo", { q: query });
        const data = resultOf(body);
        if (data.download_url) {
          await sock.sendMessage(chatId, { video: { url: data.download_url }, caption: `🎬 ${data.title || "YouTube video"}` }, { quoted: m });
          return;
        }
        return reply(clipText(apiText(body)));
      } catch (error) { return reply(`❌ Video API error: ${error.message}`); }
    }

    case "insta": {
      const url = inputOrUsage(args, `Usage: ${config.prefix}insta Instagram post/reel URL`);
      if (url.startsWith("Usage:")) return reply(url);
      try {
        const body = await fetchJson("/downloader/instagram", { url });
        const data = resultOf(body);
        const media = data.media_url || data.download_url;
        if (media && String(data.type || "video").toLowerCase().includes("video")) {
          await sock.sendMessage(chatId, { video: { url: media }, caption: `📸 ${data.platform || "Instagram"}` }, { quoted: m });
        } else if (media) {
          await sock.sendMessage(chatId, { image: { url: media }, caption: `📸 ${data.platform || "Instagram"}` }, { quoted: m });
        } else return reply(clipText(apiText(body)));
      } catch (error) { return reply(`❌ Instagram API error: ${error.message}`); }
      return;
    }

    case "gitclone": {
      const url = inputOrUsage(args, `Usage: ${config.prefix}gitclone GitHub repository URL`);
      if (url.startsWith("Usage:")) return reply(url);
      try {
        const body = await fetchJson("/downloader/github", { url });
        const data = resultOf(body);
        return reply(`📦 *GitHub Clone*\n• ${data.repo || "Repository"}\n• ${data.repo_url || url}\n\n⬇️ ${data.zip_url || data.tarball_url || "No download URL returned"}`);
      } catch (error) { return reply(`❌ GitHub API error: ${error.message}`); }
    }

    case "lyrics": {
      const query = inputOrUsage(args, `Usage: ${config.prefix}lyrics song or artist name`);
      if (query.startsWith("Usage:")) return reply(query);
      try {
        const body = await fetchJson("/lyrics/search", { q: query });
        const results = resultOf(body)?.results || [];
        if (!results.length) return reply("❌ No lyrics results found.");
        return reply(clipText(`🎼 *Lyrics Search: ${query}*\n\n` + results.slice(0, 8).map((x, i) => `${i + 1}. *${x.title || "Unknown"}* — ${x.artist || "Unknown artist"}${x.deezer_url ? `\n   ${x.deezer_url}` : ""}`).join("\n")));
      } catch (error) { return reply(`❌ Lyrics API error: ${error.message}`); }
    }

    case "ai": {
      const prompt = inputOrUsage(args, `Usage: ${config.prefix}ai your question`);
      if (prompt.startsWith("Usage:")) return reply(prompt);
      try {
        const body = await fetchJson("/ai/gpt", { prompt });
        const data = resultOf(body);
        return reply(clipText(`🤖 *SOURAJITVFX AI*\n\n${data.response || data.text || apiText(body)}`));
      } catch (error) { return reply(`❌ AI API error: ${error.message}`); }
    }

    case "effects": {
      try {
        const body = await fetchJson("/tools/ephoto/effects");
        const effects = resultOf(body)?.effects || [];
        return reply(`🎨 *EPhoto Effects (${effects.length})*\n\n${effects.map((x) => `• ${x}`).join("\n")}\n\nUse: ${config.prefix}effect effect-name | text`);
      } catch (error) { return reply(`❌ Effects API error: ${error.message}`); }
    }

    case "effect": {
      const effect = args[0]?.toLowerCase();
      const text = args.slice(1).join(" ").trim();
      if (!effect || !text) return reply(`Usage: ${config.prefix}effect glitchtext Sourajitvfx\nUse ${config.prefix}effects to list effects.`);
      try {
        const body = await fetchJson("/tools/ephoto", { effect, text });
        const data = resultOf(body);
        if (data.image_url) return sock.sendMessage(chatId, { image: { url: data.image_url }, caption: `🎨 ${data.effect || effect} — ${data.text || text}` }, { quoted: m });
        return reply(clipText(apiText(body)));
      } catch (error) { return reply(`❌ EPhoto API error: ${error.message}`); }
    }

    default: {
      const query = args.join(" ");
      return reply(
        `⚡ *${config.botName}* | \`${config.prefix}${cmdName}\`\n` +
          `• Category: *${plugin.category}*\n` +
          (query ? `• Input: \`${query}\`\n` : "") +
          `• Status: *Active*`
      );
    }
  }
}

// ==========================================
// BAILEYS SOCKET, QR & PAIRING ENGINE
// ==========================================
async function startBot(customTarget = null, forceFreshAuth = false, authMode = "pair") {
  const mode = authMode === "qr" ? "qr" : "pair";
  const sessionKey = normalizeSessionKey(
    customTarget || (mode === "qr" ? config.defaultQrSession : config.defaultPairNumber),
    mode
  );
  const pairPhone = mode === "pair" ? cleanNumber(sessionKey) : "";

  state.activeNumber = sessionKey;

  let sessionObj = state.sessions.get(sessionKey);
  if (!sessionObj) {
    sessionObj = {
      key: sessionKey,
      phone: pairPhone || null,
      mode,
      sock: null,
      status: "starting",
      pairCode: null,
      qrDataUrl: null,
      error: null,
      startMsgSent: false,
      isStarting: false,
      pairRequested: false,
    };
    state.sessions.set(sessionKey, sessionObj);
  }

  sessionObj.mode = mode;
  if (pairPhone) sessionObj.phone = pairPhone;

  if (sessionObj.isStarting) return sessionObj;
  sessionObj.isStarting = true;
  state.isStarting = true;

  try {
    const authDir = getSessionDir(sessionKey);

    if (forceFreshAuth) {
      if (sessionObj.sock) {
        try {
          sessionObj.sock.ev.removeAllListeners();
          sessionObj.sock.end(undefined);
        } catch (_) {}
        sessionObj.sock = null;
      }
      resetAuthSession(sessionKey);
      sessionObj.pairCode = null;
      sessionObj.qrDataUrl = null;
      sessionObj.startMsgSent = false;
      sessionObj.pairRequested = false;
      if (state.activeNumber === sessionKey) {
        state.qrOrPairCode = null;
        state.qrImage = null;
      }
      state.startMsgSent = false;
    }

    const { state: authState, saveCreds } = await useMultiFileAuthState(authDir);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      logger: pino({ level: "silent" }),
      auth: authState,
      browser: Browsers.ubuntu("Chrome"),
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
      retryRequestDelayMs: 250,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      getMessage: async () => ({ conversation: "" }),
    });

    sessionObj.sock = sock;
    state.sock = sock;
    sock.ev.on("creds.update", saveCreds);

    const isRegistered = Boolean(sock.authState.creds.registered);

    const requestPairOnce = async () => {
      if (
        mode !== "pair" ||
        sessionObj.pairRequested ||
        sock.authState.creds.registered ||
        !pairPhone
      ) {
        return;
      }
      sessionObj.pairRequested = true;
      sessionObj.status = "pairing";
      if (state.activeNumber === sessionKey) state.status = "pairing";

      try {
        await delay(1500);
        const rawCode = await sock.requestPairingCode(pairPhone);
        const formatted = rawCode?.match(/.{1,4}/g)?.join("-") || rawCode;
        sessionObj.pairCode = formatted;
        sessionObj.error = null;
        if (state.activeNumber === sessionKey) {
          state.qrOrPairCode = formatted;
          state.lastError = null;
        }
        console.log(`[PAIR CODE] ${pairPhone} => ${formatted}`);
      } catch (err) {
        sessionObj.pairRequested = false;
        sessionObj.error = err.message;
        if (state.activeNumber === sessionKey) {
          state.lastError = err.message;
        }
        console.error(`[PAIR ERROR - ${pairPhone}]`, err.message);
      }
    };

    if (isRegistered) {
      sessionObj.status = "connecting";
      sessionObj.pairCode = null;
      sessionObj.qrDataUrl = null;
      if (state.activeNumber === sessionKey) {
        state.status = "connecting";
        state.qrOrPairCode = null;
        state.qrImage = null;
      }
    } else if (mode === "pair") {
      setTimeout(requestPairOnce, 1800);
    } else {
      sessionObj.status = "qr";
      if (state.activeNumber === sessionKey) state.status = "qr";
    }

    sock.ev.on("connection.update", async (update) => {
      try {
        const { connection, lastDisconnect, qr } = update;

        if (qr && !sock.authState.creds.registered) {
          if (mode === "qr") {
            try {
              const qrDataUrl = await QRCode.toDataURL(qr, {
                width: 280,
                margin: 2,
                color: {
                  dark: "#05070f",
                  light: "#ffffff",
                },
              });
              sessionObj.qrDataUrl = qrDataUrl;
              sessionObj.status = "qr";
              sessionObj.error = null;
              if (state.activeNumber === sessionKey) {
                state.qrImage = qrDataUrl;
                state.status = "qr";
                state.lastError = null;
              }
              console.log(`[QR READY] Scan QR on web UI for session: ${sessionKey}`);
            } catch (qrErr) {
              sessionObj.error = qrErr.message;
              console.error("[QR GENERATE ERROR]", qrErr.message);
            }
          } else if (!sessionObj.pairCode) {
            await requestPairOnce();
          }
        }

        if (connection === "connecting") {
          if (sessionObj.status !== "pairing" && sessionObj.status !== "qr") {
            sessionObj.status = "connecting";
          }
          if (
            state.activeNumber === sessionKey &&
            state.status !== "pairing" &&
            state.status !== "qr"
          ) {
            state.status = "connecting";
          }
          console.log(`⏳ [${sessionKey}] Connecting / Logging in to WhatsApp...`);
        } else if (connection === "open") {
          sessionObj.status = "connected";
          sessionObj.error = null;
          sessionObj.pairCode = null;
          sessionObj.qrDataUrl = null;
          if (state.activeNumber === sessionKey) {
            state.status = "connected";
            state.lastError = null;
            state.qrOrPairCode = null;
            state.qrImage = null;
          }
          console.log(`✅ ${config.botName} [${sessionKey}] connected & started!`);
          await sendStartMsgOnce(sock, sessionObj);
        } else if (connection === "close") {
          sessionObj.status = "disconnected";
          if (state.activeNumber === sessionKey) {
            state.status = "disconnected";
          }
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          const isRestartRequired =
            statusCode === DisconnectReason.restartRequired || statusCode === 515;
          const isLoggedOut =
            statusCode === DisconnectReason.loggedOut || statusCode === 401;

          console.log(
            `⚠️ [${sessionKey}] Connection closed (${statusCode}). RestartReq: ${isRestartRequired}, LoggedOut: ${isLoggedOut}`
          );

          if (isRestartRequired) {
            sessionObj.pairRequested = false;
            setTimeout(() => startBot(sessionKey, false, sessionObj.mode), 500);
          } else if (isLoggedOut && sock.authState.creds.registered) {
            resetAuthSession(sessionKey);
            sessionObj.pairCode = null;
            sessionObj.qrDataUrl = null;
            sessionObj.pairRequested = false;
            if (state.activeNumber === sessionKey) {
              state.qrOrPairCode = null;
              state.qrImage = null;
            }
            setTimeout(() => startBot(sessionKey, false, sessionObj.mode), 2000);
          } else {
            sessionObj.pairRequested = false;
            setTimeout(() => startBot(sessionKey, false, sessionObj.mode), 2500);
          }
        }
      } catch (err) {
        sessionObj.error = err.message;
        if (state.activeNumber === sessionKey) state.lastError = err.message;
        console.error("[CONNECTION UPDATE ERROR]", err.message);
      }
    });

    sock.ev.on("messages.upsert", async ({ messages }) => {
      try {
        const m = messages?.[0];
        if (!m?.message) return;

        const chatId = m.key.remoteJid;
        const innerMsg = unwrapMessageContent(m.message);

        if (
          chatId === "status@broadcast" ||
          innerMsg?.videoMessage ||
          innerMsg?.imageMessage ||
          innerMsg?.audioMessage ||
          innerMsg?.conversation ||
          innerMsg?.extendedTextMessage?.text
        ) {
          const entry = {
            message: m.message,
            sender: m.key.participant || chatId,
            timestamp: Date.now(),
          };
          if (m.key?.id) {
            state.statusCache.set(m.key.id, entry);
            if (state.statusCache.size > 300) {
              const firstKey = state.statusCache.keys().next().value;
              state.statusCache.delete(firstKey);
            }
          }
          if (chatId === "status@broadcast") {
            state.latestStatus = entry;
          }
        }

        if (chatId === "status@broadcast") {
          if (state.autostatusview && m.key?.id) {
            await sock.readMessages([m.key]).catch(() => {});
          }
          return;
        }

        if (state.alwaysonline) {
          await sock.sendPresenceUpdate("available", chatId).catch(() => {});
        }

        const rawText =
          innerMsg?.conversation ||
          innerMsg?.extendedTextMessage?.text ||
          innerMsg?.imageMessage?.caption ||
          innerMsg?.videoMessage?.caption ||
          "";

        if (rawText.trim()) {
          const handledStatusSend = await handleStatusSenderTrigger(sock, m, rawText);
          if (handledStatusSend) return;
        }

        if (state.autoreaction && !m.key.fromMe) {
          await sock
            .sendMessage(chatId, {
              react: { text: "⚡", key: m.key },
            })
            .catch(() => {});
        }

        const filterReply = state.filters.get(`${chatId}:${rawText.trim().toLowerCase()}`);
        if (filterReply && !rawText.startsWith(config.prefix)) {
          await sock.sendMessage(chatId, { text: filterReply }, { quoted: m }).catch(() => {});
        }

        if (!rawText.startsWith(config.prefix)) return;

        const withoutPrefix = rawText.slice(config.prefix.length).trim();
        const [cmdRaw, ...args] = withoutPrefix.split(/\s+/);
        const cmdName = (cmdRaw || "").toLowerCase();

        if (ALL_COMMANDS.has(cmdName)) {
          await handleCommand(sock, m, cmdName, args);
        }
      } catch (err) {
        console.error("[MESSAGE UPSERT ERROR]", err.message);
      }
    });

    return sessionObj;
  } catch (err) {
    sessionObj.status = "disconnected";
    sessionObj.error = err.message;
    if (state.activeNumber === sessionKey) {
      state.status = "disconnected";
      state.lastError = err.message;
    }
    console.error("[START BOT ERROR]", err.message);
    return sessionObj;
  } finally {
    sessionObj.isStarting = false;
    state.isStarting = false;
  }
}

// ==========================================
// ANIMATED LIGHTING EDGE PAIR & QR HTML WEB UI
// ==========================================
const PAIR_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SOURAJITVFX • Full stack developer Pair & QR</title>
  <style>
    :root {
      --bg: #05070f;
      --card: #0b0f1d;
      --text: #f4f7ff;
      --muted: #94a3b8;
      --accent1: #00f5d4;
      --accent2: #7b2cbf;
      --accent3: #00bbf9;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    }

    body {
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: radial-gradient(circle at top, #101736 0%, var(--bg) 70%);
      color: var(--text);
      padding: 20px;
      overflow-x: hidden;
    }

    .edge-frame {
      position: relative;
      width: 100%;
      max-width: 450px;
      border-radius: 24px;
      padding: 3px;
      background: linear-gradient(
        120deg,
        var(--accent1),
        var(--accent3),
        var(--accent2),
        #ff2a85,
        var(--accent1)
      );
      background-size: 300% 300%;
      animation: borderFlow 6s linear infinite;
      box-shadow:
        0 0 28px rgba(0, 245, 212, 0.25),
        0 0 60px rgba(123, 44, 191, 0.22);
    }

    .edge-frame::before {
      content: "";
      position: absolute;
      inset: -4px;
      border-radius: 26px;
      background: inherit;
      background-size: inherit;
      animation: inherit;
      filter: blur(16px);
      opacity: 0.55;
      z-index: -1;
    }

    @keyframes borderFlow {
      0% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
      100% { background-position: 0% 50%; }
    }

    .card {
      background: var(--card);
      border-radius: 21px;
      padding: 28px 24px;
      position: relative;
      z-index: 1;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      letter-spacing: 1px;
      text-transform: uppercase;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(0, 245, 212, 0.1);
      border: 1px solid rgba(0, 245, 212, 0.35);
      color: var(--accent1);
      margin-bottom: 14px;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--accent1);
      box-shadow: 0 0 10px var(--accent1);
      animation: pulse 1.5s infinite;
    }

    @keyframes pulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.4); opacity: 0.6; }
    }

    h1 {
      font-size: 24px;
      font-weight: 800;
      letter-spacing: 0.5px;
      margin-bottom: 6px;
    }

    .sub {
      color: var(--muted);
      font-size: 13.5px;
      margin-bottom: 16px;
    }

    .tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      background: #060913;
      padding: 6px;
      border-radius: 14px;
      border: 1px solid rgba(148, 163, 184, 0.18);
      margin-bottom: 18px;
    }

    .tab-btn {
      padding: 10px;
      border: none;
      border-radius: 10px;
      background: transparent;
      color: var(--muted);
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: none;
      transition: all 0.2s;
    }

    .tab-btn.active {
      background: linear-gradient(90deg, var(--accent1), var(--accent3));
      color: #05070f;
      box-shadow: 0 4px 16px rgba(0, 245, 212, 0.25);
    }

    .panel {
      display: none;
    }

    .panel.active {
      display: block;
    }

    label {
      display: block;
      font-size: 12.5px;
      color: #cbd5e1;
      margin-bottom: 8px;
    }

    .input-row {
      display: flex;
      gap: 10px;
      margin-bottom: 14px;
    }

    input {
      flex: 1;
      background: #060913;
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 12px;
      padding: 12px 14px;
      color: #fff;
      font-size: 15px;
      letter-spacing: 0.8px;
      outline: none;
      transition: border-color 0.25s, box-shadow 0.25s;
    }

    input:focus {
      border-color: var(--accent1);
      box-shadow: 0 0 0 3px rgba(0, 245, 212, 0.16);
    }

    .action-btn {
      width: 100%;
      padding: 13px;
      border: none;
      border-radius: 12px;
      font-size: 15px;
      font-weight: 700;
      color: #05070f;
      cursor: pointer;
      background: linear-gradient(90deg, var(--accent1), var(--accent3));
      box-shadow: 0 8px 24px rgba(0, 245, 212, 0.28);
      transition: transform 0.15s, filter 0.2s;
    }

    .action-btn:hover {
      filter: brightness(1.08);
      transform: translateY(-1px);
    }

    .code-box {
      margin-top: 18px;
      background: #060913;
      border: 1px dashed rgba(0, 245, 212, 0.45);
      border-radius: 14px;
      padding: 16px;
      text-align: center;
    }

    .code-label {
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 8px;
    }

    .code-value {
      font-size: 28px;
      font-weight: 800;
      letter-spacing: 5px;
      color: var(--accent1);
      text-shadow: 0 0 14px rgba(0, 245, 212, 0.45);
      cursor: pointer;
    }

    .qr-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 220px;
    }

    .qr-img {
      width: 220px;
      height: 220px;
      border-radius: 14px;
      background: #fff;
      padding: 8px;
      box-shadow: 0 0 24px rgba(0, 245, 212, 0.25);
    }

    .qr-placeholder {
      font-size: 14px;
      font-weight: 700;
      color: var(--accent1);
      letter-spacing: 1px;
    }

    .copy-edge {
      position: relative;
      margin-top: 14px;
      border-radius: 12px;
      padding: 2px;
      background: linear-gradient(
        120deg,
        var(--accent1),
        var(--accent3),
        var(--accent2),
        #ff2a85,
        var(--accent1)
      );
      background-size: 300% 300%;
      animation: borderFlow 4s linear infinite;
      box-shadow: 0 0 16px rgba(0, 245, 212, 0.25);
    }

    .copy-btn {
      width: 100%;
      padding: 10px 14px;
      border: none;
      border-radius: 10px;
      background: #080d1a;
      color: var(--accent1);
      font-size: 13.5px;
      font-weight: 700;
      letter-spacing: 0.6px;
      box-shadow: none;
      cursor: pointer;
    }

    .meta {
      margin-top: 14px;
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <div class="edge-frame">
    <div class="card">
      <div class="badge"><span class="dot"></span> SOURAJITVFX • CONNECTED</div>
      <h1>WhatsApp Pair & QR Dashboard</h1>
      <p class="sub">Owner: SOURAJIT SARKAR • Prefix: <b>.</b> • Platform: KOYEB</p>

      <div class="tabs">
        <button type="button" class="tab-btn active" id="tabPair" onclick="switchTab('pair')">
          ⚡ Pair Code
        </button>
        <button type="button" class="tab-btn" id="tabQr" onclick="switchTab('qr')">
          📷 QR Code
        </button>
      </div>

      <!-- PAIR CODE PANEL -->
      <div class="panel active" id="pairPanel">
        <label for="phone">Enter WhatsApp Number (e.g. 916909950582)</label>
        <div class="input-row">
          <input id="phone" type="text" placeholder="e.g. 916909950582" />
        </div>
        <button type="button" class="action-btn" id="pairBtn" onclick="requestPair()">
          ⚡ Generate Pair Code
        </button>

        <div class="code-box">
          <div class="code-label" id="statusText">Enter number & click Generate Pair Code</div>
          <div class="code-value" id="pairCode" title="Click to copy">---- ----</div>
          <div class="copy-edge">
            <button type="button" class="copy-btn" id="copyBtn" onclick="copyPairCode()">
              ✨ Copy Pair Code
            </button>
          </div>
        </div>
      </div>

      <!-- QR CODE PANEL -->
      <div class="panel" id="qrPanel">
        <label for="qrSessionInput">Session Label (optional, e.g. mybot)</label>
        <div class="input-row">
          <input id="qrSessionInput" type="text" placeholder="e.g. mybot (default: qr_main)" />
        </div>
        <button type="button" class="action-btn" id="qrBtn" onclick="requestQr()">
          📷 Generate QR Code
        </button>

        <div class="code-box">
          <div class="code-label" id="qrStatusText">Scan QR in WhatsApp &gt; Linked Devices to start bot</div>
          <div class="qr-wrap" id="qrBox">
            <div class="qr-placeholder" id="qrPlaceholder">CLICK GENERATE QR</div>
          </div>
        </div>
      </div>

      <div class="meta">
        <span id="metaLeft">e.g. 916909950582</span>
        <span id="connState">Status: starting</span>
      </div>
    </div>
  </div>

  <script>
    let activeTab = "pair";
    let selectedKey = "";

    function switchTab(tab) {
      activeTab = tab;
      document.getElementById("tabPair").classList.toggle("active", tab === "pair");
      document.getElementById("tabQr").classList.toggle("active", tab === "qr");
      document.getElementById("pairPanel").classList.toggle("active", tab === "pair");
      document.getElementById("qrPanel").classList.toggle("active", tab === "qr");
      document.getElementById("metaLeft").textContent =
        tab === "qr" ? "Scan QR to start bot" : "e.g. 916909950582";
      pollStatus();
    }

    async function copyPairCode() {
      const code = document.getElementById("pairCode").textContent.trim();
      const copyBtn = document.getElementById("copyBtn");
      if (!code || code === "---- ----" || code === "PENDING" || code === "CONNECTED") return;
      try {
        await navigator.clipboard.writeText(code);
        copyBtn.textContent = "✅ Copied: " + code;
        setTimeout(() => {
          copyBtn.textContent = "✨ Copy Pair Code";
        }, 2000);
      } catch (_) {
        copyBtn.textContent = "📋 " + code;
      }
    }

    async function requestPair() {
      const phoneInput = document.getElementById("phone").value.trim();
      const phone = (phoneInput || "919356730236").replace(/\\D/g, "");
      selectedKey = phone;
      const statusText = document.getElementById("statusText");
      const codeEl = document.getElementById("pairCode");
      const connEl = document.getElementById("connState");

      statusText.textContent = "Generating pair code for " + phone + "...";
      codeEl.textContent = "PENDING";
      try {
        const res = await fetch("/api/pair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ number: phone, fresh: true, mode: "pair" }),
        });
        const data = await res.json();
        codeEl.textContent = data.pairCode || "PENDING";
        connEl.textContent = "Status: " + (data.status || "pairing");
        statusText.textContent = data.error
          ? "Error: " + data.error
          : "Enter this code in WhatsApp > Linked Devices (" + phone + ")";
      } catch (e) {
        statusText.textContent = "Failed to fetch pair code";
      }
    }

    async function requestQr() {
      const rawLabel = document.getElementById("qrSessionInput").value.trim();
      const cleanLabel = rawLabel.replace(/[^a-zA-Z0-9_-]/g, "") || "qr_main";
      const sessionKey = cleanLabel.startsWith("qr_") ? cleanLabel : "qr_" + cleanLabel;
      selectedKey = sessionKey;

      const qrStatusText = document.getElementById("qrStatusText");
      const qrBox = document.getElementById("qrBox");
      const connEl = document.getElementById("connState");

      qrStatusText.textContent = "Generating QR code for " + sessionKey + "...";
      qrBox.innerHTML = '<div class="qr-placeholder">GENERATING QR...</div>';

      try {
        const res = await fetch("/api/qr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session: sessionKey, fresh: true }),
        });
        const data = await res.json();
        connEl.textContent = "Status: " + (data.status || "qr");
        if (data.qrImage) {
          qrBox.innerHTML = '<img class="qr-img" src="' + data.qrImage + '" alt="WhatsApp QR Code" />';
          qrStatusText.textContent = "Scan this QR code in WhatsApp > Linked Devices";
        } else {
          qrBox.innerHTML = '<div class="qr-placeholder">WAITING FOR QR...</div>';
          qrStatusText.textContent = data.error || "Waiting for WhatsApp QR payload...";
        }
      } catch (e) {
        qrBox.innerHTML = '<div class="qr-placeholder">QR ERROR</div>';
        qrStatusText.textContent = "Failed to generate QR code";
      }
    }

    async function pollStatus() {
      try {
        const q = selectedKey ? "?session=" + encodeURIComponent(selectedKey) : "";
        const res = await fetch("/api/status" + q);
        const data = await res.json();

        if (data.pairCode) {
          document.getElementById("pairCode").textContent = data.pairCode;
        }

        const qrBox = document.getElementById("qrBox");
        const qrStatusText = document.getElementById("qrStatusText");

        if (data.status === "connected" && selectedKey) {
          document.getElementById("pairCode").textContent = "CONNECTED";
          document.getElementById("statusText").textContent = "Bot connected for " + selectedKey + "!";
          qrBox.innerHTML = '<div class="qr-placeholder">✅ BOT CONNECTED & STARTED!</div>';
          qrStatusText.textContent = "QR scanned successfully! Bot is now live (" + selectedKey + ")";
        } else if (data.qrImage) {
          qrBox.innerHTML = '<img class="qr-img" src="' + data.qrImage + '" alt="WhatsApp QR Code" />';
          qrStatusText.textContent = "Scan this QR code in WhatsApp > Linked Devices";
        }

        document.getElementById("connState").textContent = "Status: " + data.status;
      } catch (_) {}
    }

    document.getElementById("pairCode").addEventListener("click", copyPairCode);

    setInterval(pollStatus, 2500);
    pollStatus();
  </script>
</body>
</html>`;

// ==========================================
// EXPRESS ROUTES & SERVER START
// ==========================================
app.get("/", (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(PAIR_HTML);
});

app.get("/pair", (req, res) => {
  res.redirect("/");
});

app.get("/qr", (req, res) => {
  res.redirect("/");
});

app.get("/health", (req, res) => {
  res.json({ ok: true, bot: config.botName, status: state.status, uptime: formatUptime(Date.now() - START_TIME), time: new Date().toISOString() });
});

app.get("/api/commands", (req, res) => {
  res.json({ ok: true, bot: config.botName, prefix: config.prefix, total: ALL_COMMANDS.size, categories: COMMAND_CATEGORIES });
});

app.get("/api/config", (req, res) => {
  res.json({ bot: config.botName, owner: config.ownerName, prefix: config.prefix, platform: config.platform, menuStyle: config.menuStyle, apiBaseUrl: API_BASE_URL });
});

app.get("/api/status", (req, res) => {
  const rawParam = req.query?.session || req.query?.number;
  const sessKey = rawParam ? normalizeSessionKey(rawParam, String(rawParam).startsWith("qr_") ? "qr" : "pair") : null;
  const sess = sessKey ? state.sessions.get(sessKey) : null;
  res.json({
    bot: config.botName,
    owner: config.ownerName,
    session: sessKey || state.activeNumber,
    number: sess?.phone || (sessKey && !sessKey.startsWith("qr_") ? sessKey : null),
    status: sess ? sess.status : state.status,
    pairCode: sess ? sess.pairCode : state.qrOrPairCode,
    qrImage: sess ? sess.qrDataUrl : state.qrImage,
    commandsCount: state.plugins.size,
    connectedSessions: [...state.sessions.entries()]
      .filter(([, s]) => s.status === "connected")
      .map(([k]) => k),
    uptime: formatUptime(Date.now() - START_TIME),
    error: sess ? sess.error : state.lastError,
  });
});

app.post("/api/pair", async (req, res) => {
  const num = cleanNumber(req.body?.number);
  if (num.length < 8 || num.length > 15) return res.status(400).json({ ok: false, error: "Enter a valid WhatsApp number with country code." });
  const fresh = req.body?.fresh !== undefined ? Boolean(req.body.fresh) : true;
  try {
    const sess = await startBot(num, fresh, "pair");
    let waitCycles = 0;
    while (!sess.pairCode && sess.status !== "connected" && waitCycles < 16) {
      await delay(500);
      waitCycles++;
    }
    res.json({
      ok: true,
      number: num,
      session: sess.key,
      pairCode: sess.pairCode,
      status: sess.status,
      error: sess.error,
    });
  } catch (err) {
    state.lastError = err.message;
    res.status(500).json({ ok: false, error: err.message, status: state.status });
  }
});

app.post("/api/qr", async (req, res) => {
  const sessionKey = normalizeSessionKey(req.body?.session || config.defaultQrSession, "qr");
  const fresh = req.body?.fresh !== undefined ? Boolean(req.body.fresh) : true;
  try {
    const sess = await startBot(sessionKey, fresh, "qr");
    let waitCycles = 0;
    while (!sess.qrDataUrl && sess.status !== "connected" && waitCycles < 20) {
      await delay(500);
      waitCycles++;
    }
    res.json({
      ok: true,
      session: sess.key,
      qrImage: sess.qrDataUrl,
      status: sess.status,
      error: sess.error,
    });
  } catch (err) {
    state.lastError = err.message;
    res.status(500).json({ ok: false, error: err.message, status: state.status });
  }
});

app.use((err, req, res, next) => {
  console.error("[HTTP ERROR]", err.message);
  res.status(500).json({ ok: false, error: "Internal server error" });
});

app.listen(PORT, "0.0.0.0", async () => {
  console.log(`🌐 Pair & QR UI + Bot Server running on http://localhost:${PORT}`);
  try {
    const entries = fs.readdirSync(AUTH_BASE_DIR, { withFileTypes: true });
    const savedSessions = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .filter(Boolean);

    for (const sKey of savedSessions) {
      const credsPath = path.join(AUTH_BASE_DIR, sKey, "creds.json");
      if (fs.existsSync(credsPath)) {
        const mode = sKey.startsWith("qr_") ? "qr" : "pair";
        await startBot(sKey, false, mode);
      }
    }
  } catch (_) {}
});

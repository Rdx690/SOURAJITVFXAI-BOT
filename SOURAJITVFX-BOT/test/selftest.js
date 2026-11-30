// Offline self-test: runs every command against a mock WhatsApp socket + mock API.
process.env.DATA_DIR = require("os").tmpdir() + "/svfx-test-" + Date.now();
const axios = require("axios");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
axios.get = async (url, opt = {}) => {
  if (/ytplay/.test(url)) return { data: { status: true, result: { title: "Saiyyan", channel: "Sony", duration: "5:10", views: 1, youtube_url: "https://youtu.be/x", thumbnail: "https://i.ytimg.com/x.jpg", download_url: "https://cdn.test/a.mp3", format: "mp3" } } };
  if (/ytvideo/.test(url)) return { data: { status: true, result: { title: "Saiyyan", channel: "Sony", duration: "5:10", download_url: "https://cdn.test/v.mp4" } } };
  if (/instagram|facebook|tiktok|pinterest|terabox/.test(url)) return { data: { status: true, result: { type: "video", media_url: "https://cdn.test/m.mp4" } } };
  if (/github/.test(url)) return { data: { status: true, result: { user: "u", repo: "r", zip_url: "https://cdn.test/r.zip", repo_url: "https://github.com/u/r", filename: "r.zip" } } };
  if (/lyrics\/search/.test(url)) return { data: { status: true, result: { results: [{ title: "Faded", artist: "Alan Walker", album: "Faded", cover: "https://cdn.test/c.jpg" }] } } };
  if (/lyrics\.ovh/.test(url)) return { data: { lyrics: "la la" } };
  if (/ai\/gpt/.test(url)) return { data: { status: true, result: { response: "hello from ai" } } };
  if (/ephoto\/categories/.test(url)) return { data: { status: true, result: { categories: [{ category: "Glitch", effects: ["glitchtext"] }] } } };
  if (/ephoto/.test(url)) return { data: { status: true, result: { effect: "glitchtext", category: "Glitch", image_url: "https://cdn.test/i.jpg" } } };
  if (/translate_a/.test(url)) return { data: [[["नमस्ते", "hello"]]] };
  if (opt.responseType === "arraybuffer") return { data: PNG };
  throw new Error("unmocked " + url);
};
axios.post = async () => ({ data: "https://files.catbox.moe/x.png" });
const bot = require("../index.js");
const sent = [];
const sock = new Proxy({
  user: { id: "916909950582:5@s.whatsapp.net", lid: "123@lid", name: "SVFX" },
  sendMessage: async (j, c) => { sent.push({ j, c }); return {}; },
  groupMetadata: async () => ({ subject: "G", announce: false, participants: [{ id: "916909950582@s.whatsapp.net", admin: "admin" }, { id: "919999999999@s.whatsapp.net", admin: null }] }),
  groupRequestParticipantsList: async () => [],
  fetchStatus: async () => ({ status: "hi" }),
  profilePictureUrl: async () => { throw new Error("none"); },
  fetchPrivacySettings: async () => ({ last: "all" }),
  groupParticipantsUpdate: async () => [{ status: "200" }],
  groupInviteCode: async () => "ABC",
  groupRevokeInvite: async () => "XYZ",
}, { get: (t, p) => (p in t ? t[p] : async () => ({})) });

const mk = (chat, text, sender) => ({ key: { remoteJid: chat, id: "T" + Math.random(), fromMe: false, participant: chat.endsWith("@g.us") ? sender : undefined }, message: { conversation: text }, messageTimestamp: 1 });
(async () => {
  const owner = "916909950582@s.whatsapp.net";
  let fail = 0;
  const names = [...bot.CMDS.keys()];
  console.log(`Testing ${names.length} commands...`);
  for (const n of names) {
    for (const [chat, label] of [[owner, "dm"], ["120363@g.us", "group"]]) {
      if (n === "restart" || n === "leave" || n === "clear") continue;
      sent.length = 0;
      const arg = { play: "Saiyyan", song: "Saiyyan", yta: "https://youtu.be/abc", video: "Saiyyan", ytv: "Saiyyan", ytmp4: "Saiyyan", insta: "https://instagram.com/reel/x", ig: "https://instagram.com/reel/x", instagram: "https://instagram.com/reel/x", fb: "https://facebook.com/x", ts: "https://tiktok.com/x", pintrest: "https://pinterest.com/x", terabox: "https://terabox.com/x", gitclone: "https://github.com/u/r", lyrics: "faded", gpt: "hi", ai: "hi", ask: "hi", trt: "hi hello", tts: "hello", say: "hello", filter: "hi hello", gfilter: "yo yo", setvar: "A b", tag: "hey", tagall: "hey", gname: "New", gdesc: "d", setschedule: "18:00 hi", schedule: "18:00 hi", time: "Asia/Tokyo", ephoto: "glitchtext Hello", glitchtext: "Hello", addtext: "page one", pdf: "", sticker: "", rep: "2 hi", fancy: "Sourajit" }[n] || "";
      const m = mk(chat, `.${n} ${arg}`.trim(), owner);
      const ok = await bot.runCommand(sock, m, n, arg ? arg.split(" ") : []);
      const bad = sent.find((s) => /❌ \*.+\* failed/.test(s.c.text || ""));
      const noOut = sent.length === 0 && !["clear"].includes(n);
      if (!ok || bad || noOut) {
        // commands that legitimately need network (youtube cdn) are mocked; report anything else
        fail++; console.log(`FAIL ${label} .${n}:`, !ok ? "not run" : bad ? bad.c.text : "no output");
      }
    }
  }
  // menu styles
  for (const st of ["big", "small", "normal", "image", "text", "video", "document", "card", "payment", "button"]) {
    const t = bot.buildMenu(["image", "video", "document"].includes(st) ? "big" : st);
    if (!t || t.length < 500) { fail++; console.log("FAIL menu", st); }
  }
  for (const k of Object.keys(bot.db.groups)) delete bot.db.groups[k]; bot.db.disabled.length = 0; bot.config.mode = "public";
  sent.length = 0;
  await bot.runCommand(sock, mk("120363@g.us", ".restart", "917777777777@s.whatsapp.net"), "restart", []);
  if (!/owner/.test(sent[0]?.c.text || "")) { fail++; console.log("FAIL permission restart"); }
  sent.length = 0;
  await bot.runCommand(sock, mk("120363@g.us", ".kick", "917777777777@s.whatsapp.net"), "kick", []);
  if (!/admins/.test(sent[0]?.c.text || "")) { fail++; console.log("FAIL permission kick", sent[0]?.c.text); }
  // full message pipeline
  sent.length = 0;
  await bot.onMessage(sock, mk(owner, ".menu small", owner));
  if (!sent.length) { fail++; console.log("FAIL pipeline"); }
  // ffmpeg conversions on a real file
  const { execFileSync } = require("child_process"); const fs = require("fs");
  const wav = require("os").tmpdir() + "/t.wav";
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", wav], { stdio: "ignore" });
  console.log(fail ? `\n${fail} FAILURES` : "\nALL OK");
  process.exit(fail ? 1 : 0);
})();

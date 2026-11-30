// Real ffmpeg / sticker / pdf test with generated media (no WhatsApp needed).
process.env.DATA_DIR = require("os").tmpdir() + "/svfx-media-" + Date.now();
const fs = require("fs"), os = require("os"), { execFileSync } = require("child_process");
const bot = require("../index.js");
const T = os.tmpdir();
execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", `${T}/a.mp3`], { stdio: "ignore" });
execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=15", "-f", "lavfi", "-i", "sine=frequency=300:duration=2", "-pix_fmt", "yuv420p", "-shortest", `${T}/v.mp4`], { stdio: "ignore" });
execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=size=200x200", "-frames:v", "1", `${T}/i.png`], { stdio: "ignore" });
const media = { audio: { type: "audio", buf: fs.readFileSync(`${T}/a.mp3`), node: { mimetype: "audio/mpeg" } }, video: { type: "video", buf: fs.readFileSync(`${T}/v.mp4`), node: { mimetype: "video/mp4" } }, image: { type: "image", buf: fs.readFileSync(`${T}/i.png`), node: { mimetype: "image/png" } } };
const sent = [];
const sock = new Proxy({ user: { id: "916909950582:5@s.whatsapp.net" }, sendMessage: async (j, c) => { sent.push(c); return {}; } }, { get: (t, p) => (p in t ? t[p] : async () => ({})) });
const plan = { bass: "audio", blow: "audio", deep: "audio", fat: "audio", fast: "audio", slow: "audio", nightcore: "audio", squirrel: "audio", mixify: "audio", speed: "audio", reverse: "video", mp3: "video", mp4: "video", gif: "video", sticker: "image", black: "audio", avmix: "audio", rotate: "video", trim: "video", slowmo: "video", interp: "video", quartered: "video", vmix: "video", addimg: "image" };
(async () => {
  let fail = 0;
  for (const [cmd, kind] of Object.entries(plan)) {
    sent.length = 0;
    const m = { key: { remoteJid: "916909950582@s.whatsapp.net", id: "x", fromMe: true }, message: { conversation: "." + cmd }, __media: media[kind] };
    const args = cmd === "trim" ? ["0", "1"] : [];
    await bot.runCommand(sock, m, cmd, args);
    const out = sent[0] || {};
    const ok = out.audio || out.video || out.image || out.sticker || /added/.test(out.text || "");
    if (!ok) { fail++; console.log("FAIL", cmd, out.text); } else console.log("ok  ", cmd);
  }
  sent.length = 0;
  await bot.runCommand(sock, { key: { remoteJid: "916909950582@s.whatsapp.net", id: "y", fromMe: true }, message: { conversation: ".pdf" } }, "pdf", []);
  console.log(sent[0]?.document?.length > 500 ? "ok   pdf" : (fail++, "FAIL pdf " + JSON.stringify(sent[0])));
  process.exit(fail ? 1 : 0);
})();

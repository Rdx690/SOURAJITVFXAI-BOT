# ⚡ SOURAJITVFX — WhatsApp Bot

Multi-device WhatsApp bot by **SOURAJIT SARKAR**.
Link with a **Pair Code** or **QR** from the built-in web panel, then use **211 commands**: YouTube music/video, Instagram, GitHub, AI chat, Ephoto effects, converters, group admin tools and more.

## ✨ Features
- New animated web panel (`public/index.html`) — pair code, QR, live status, searchable command list
- Multi-session: link several numbers/QRs at once; sessions auto-reconnect after restart
- 10 menu styles: `big small normal image text video document card payment button`
- Owner/sudo protection on dangerous commands, group-admin checks on group commands
- Settings are saved to `data/db.json` (menu style, mode, sudo, filters, group settings, schedules)

## 🚀 Deploy
### Local / VPS
```bash
npm install
npm start          # panel on http://localhost:8000
```
Requires **Node 20+** and **ffmpeg** (for stickers, audio/video converters).

### Docker / Koyeb / Render
```bash
docker build -t sourajitvfx .
docker run -p 8000:8000 -v $(pwd)/data:/app/data sourajitvfx
```
Set the port to `8000` (the app uses the `PORT` env var). Mount `/app/data` as a volume so your WhatsApp login survives redeploys.

### Environment variables (all optional)
| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8000` | Web panel port |
| `OWNER_NUMBER` | `916909950582` | Owner number (with country code) |
| `OWNER_NAME` | `SOURAJIT SARKAR` | Name shown in menu |
| `BOT_NAME` | `SOURAJITVFX` | Bot name |
| `PREFIX` | `.` | Command prefix |
| `PLATFORM` | `KOYEB` | Shown in menu |
| `DATA_DIR` | `./data` | Where sessions + settings are stored |
| `API_BASE` | `https://api.drextrash.online` | Downloader/AI API base |

## 🔗 Link your number
1. Open the panel (`/`).
2. **Pair Code:** enter your number with country code → *Generate* → WhatsApp → Linked devices → *Link with phone number* → enter code.
   **QR:** open the QR tab → *Generate* → scan from Linked devices.
3. The bot sends a "connected" message to your chat. Send `.menu`.

## 🌐 APIs used (base `https://api.drextrash.online`)
| Feature | Endpoint | Commands |
|---|---|---|
| YouTube audio | `/downloader/ytplay?q=` → `result.download_url` (mp3) | `.play` `.song` `.yta` |
| YouTube video | `/downloader/ytvideo?q=` → `result.download_url` (mp4) | `.video` `.ytv` `.ytmp4` |
| Instagram | `/downloader/instagram?url=` → `result.media_url` | `.insta` `.ig` |
| GitHub clone | `/downloader/github?url=` → `result.zip_url` | `.gitclone` |
| Lyrics | `/lyrics/search?q=` | `.lyrics` |
| GPT | `/ai/gpt?prompt=` → `result.response` | `.gpt` `.ai` `.ask`, `.chatbot on` |
| Ephoto | `/tools/ephoto?effect=&text=` → `result.image_url`; `/tools/ephoto/effects`, `/tools/ephoto/categories` | `.ephoto`, `.glitchtext` … (30 effects) |

> `.fb`, `.ts` (TikTok), `.pintrest`, `.terabox` call `/downloader/facebook|tiktok|pinterest|terabox?url=`. If your API does not provide those routes the bot replies with a clear error — change the paths in `index.js` (`dlCmd(...)`) to match your API.

## 📋 Command quick guide
- `.menu` — full menu · `.menu youtube` — one category · `.menu card` — preview a style · `.setmenu <style>` — change style
- `.play Saiyyan` · `.video Saiyyan` · `.yts arijit` · `.insta <link>` · `.gitclone <repo link>`
- `.gpt hello` · `.lyrics faded` · `.glitchtext Sourajitvfx` · `.ephoto` (list effects)
- Reply to media: `.sticker` `.mp3` `.bass` `.nightcore` `.gif` `.url` `.vv` …
- Groups (admin): `.kick` `.promote` `.tagall` `.antilink on` `.welcome on` `.warn`
- Owner: `.mode private` `.setsudo` `.settings` `.restart` `.plugin <cmd> on|off`

Access levels: **everyone**, **group admins**, **owner/sudo**. `.help <command>` shows usage and access.

## 🧾 All commands
### MISC (13)
`.bgmbot` `.bgmbox` `.help` `.jid` `.list` `.menu` `.ping` `.repo` `.runtime` `.save` `.sc` `.wame` `.whois`

### APP (11)
`.delsudo` `.delvar` `.getallvars` `.getsudo` `.getvar` `.mode` `.platform` `.restart` `.setsudo` `.setvar` `.update`

### AI (6)
`.ai` `.ask` `.chatbot` `.gpt` `.img` `.lyrics`

### YOUTUBE (10)
`.autodl` `.play` `.song` `.video` `.yta` `.ytlogin` `.ytlogout` `.ytmp4` `.yts` `.ytv`

### DOWNLOADER (9)
`.fb` `.gitclone` `.ig` `.insta` `.instagram` `.pintrest` `.settings` `.terabox` `.ts`

### EPHOTO (32)
`.1917style` `.advancedglow` `.blackpinklogo` `.blackpinkstyle` `.cartoonstyle` `.deletingtext` `.effectclouds` `.effects` `.ephoto` `.flag3dtext` `.flagtext` `.freecreate` `.galaxystyle` `.galaxywallpaper` `.glitchtext` `.glowingtext` `.gradienttext` `.lighteffects` `.logomaker` `.luxurygold` `.makingneon` `.multicoloredneon` `.neonglitch` `.papercutstyle` `.pixelglitch` `.royaltext` `.sandsummer` `.summerbeach` `.typographytext` `.underwatertext` `.watercolortext` `.writetext`

### CONVERTERS (26)
`.bass` `.black` `.blow` `.deep` `.fancy` `.fast` `.fat` `.gif` `.mixify` `.mp3` `.mp4` `.nightcore` `.photo` `.rep` `.reverse` `.rotate` `.say` `.slow` `.speed` `.squirrel` `.sticker` `.take` `.trim` `.tts` `.url` `.vv`

### PDF CONVERTERS (4)
`.addimg` `.addtext` `.clearpdf` `.pdf`

### SCHEDULE (5)
`.deleteschedule` `.delschedule` `.getschedule` `.schedule` `.setschedule`

### UTILITY (11)
`.cfilter` `.cstop` `.dfilter` `.dstop` `.filter` `.getstick` `.gfilter` `.gstop` `.stickcmd` `.stop` `.unstick`

### TOOLS (18)
`.alive` `.alwaysonline` `.autoreaction` `.autostatussender` `.autostatusview` `.avmix` `.delcmd` `.interp` `.listcmd` `.mention` `.quartered` `.quoted` `.setcmd` `.setmenu` `.slowmo` `.time` `.trt` `.vmix`

### SUDO (10)
`.block` `.fullpp` `.join` `.mee` `.plugin` `.plugins` `.remove` `.setbio` `.setname` `.unblock`

### WHATSAPP (17)
`.archive` `.caption` `.chatpin` `.clear` `.forward` `.getprivacy` `.groupadd` `.lastseen` `.msgpin` `.mypp` `.mystatus` `.online` `.readreceipt` `.setpp` `.setstatus` `.unarchive` `.unpin`

### GROUP (24)
`.automute` `.autounmute` `.demote` `.gdesc` `.getmute` `.getwarn` `.glock` `.gname` `.gpp` `.gunlock` `.inactive` `.invite` `.joinrequests` `.kick` `.leave` `.mute` `.promote` `.removegpp` `.resetwarn` `.revoke` `.tag` `.tagall` `.unmute` `.warn`

### MANAGE (15)
`.antiadd` `.antibot` `.antidelete` `.antidemote` `.antifake` `.antilink` `.antipromote` `.antiviewonce` `.antiword` `.autodevadmin` `.gaccess` `.goodbye` `.pdm` `.toggle` `.welcome`

## 🧪 Tests
```bash
npm test                    # runs every command against a mock WhatsApp + mock API
node test/media-test.js     # real ffmpeg / sticker / PDF conversions
```

## 📄 License
GPL-3.0 (see `LICENSE`). Use responsibly and follow WhatsApp's terms.

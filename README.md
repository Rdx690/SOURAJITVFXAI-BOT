# SOURAJITVFX WhatsApp Bot

A repaired WhatsApp bot with pair-code/QR login, a modern web dashboard, command menus, group tools, utilities, and API-backed media commands.

## Quick start

```bash
npm install
npm start
```

The dashboard is available at `http://localhost:${PORT:-3000}`. Set `PORT` for hosting platforms such as Koyeb, Render, Railway, or Docker.

## Environment variables

- `PORT` — HTTP port; default `3000`.
- `API_BASE_URL` — downloader/API base URL; default `https://api.drextrash.online`.

## Login

Open the dashboard and choose **Pair Code** or **QR Code**. For pair code, enter the WhatsApp number with country code and no `+` or spaces. The account owner should enter the displayed code in WhatsApp → Linked devices.

The dashboard endpoints are:

- `GET /health` — service health check.
- `GET /api/status?session=<number-or-qr-session>` — bot/session status.
- `GET /api/commands` — command registry grouped by category.
- `GET /api/config` — public bot configuration.
- `POST /api/pair` with `{ "number": "916909950582", "fresh": true }`.
- `POST /api/qr` with `{ "session": "qr_main", "fresh": true }`.

## Main commands

The default prefix is `.`. Use `.menu` to see the complete menu.

### Media and API commands

- `.play <song or search text>` / `.song <song>` — YouTube audio result.
- `.video <YouTube URL or search text>` / `.ytmp4` / `.ytv` — YouTube video result.
- `.insta <Instagram post/reel URL>` — Instagram media result.
- `.gitclone <GitHub repository URL>` — GitHub repository ZIP/TAR links.
- `.lyrics <song or artist>` — lyric search results.
- `.ai <question>` — GPT response through the configured API.
- `.effects` — list available ephoto effects.
- `.effect <effect> <text>` — generate an ephoto image.

The API host can be changed with `API_BASE_URL`; commands return a readable error when the upstream API is unavailable.

### Bot and menu

- `.menu [big|small|normal|image|text|video|document|card|payment|button]`
- `.setmenu <style>`
- `.settings`, `.ping`, `.alive`, `.runtime`, `.listcmd`
- `.mode public|private`, `.setvar`, `.getvar`, `.getallvars`
- `.setsudo`, `.delsudo`, `.getsudo`

### Group and utility tools

Group commands include `.kick`, `.promote`, `.demote`, `.tagall`, `.mute`, `.unmute`, `.gname`, `.gdesc`, `.invite`, `.revoke`, `.warn`, and `.resetwarn`. Utility commands include filters, schedules, sticker mappings, status sender, auto reaction, auto status view, and always-online controls.

## Docker

```bash
docker build -t sourajitvfx .
docker run --rm -p 3000:3000 -e PORT=3000 sourajitvfx
```

Keep the generated `auth_sourajitvfx/` directory persistent in production so linked sessions survive restarts. Never publish that directory or share its credentials.

## Notes

This project uses Baileys and requires a Node.js 20+ runtime. Upstream downloader URLs can expire, so request a fresh result when a previous media link stops working.

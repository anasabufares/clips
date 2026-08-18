# 🎬 ReelForge — AI Reel & TikTok Generator

Turn a single idea into a ready-to-post **9:16 vertical video** — script, b-roll clips,
animated captions and background music — rendered entirely server-side with **FFmpeg**.

![vertical 1080×1920 output](https://img.shields.io/badge/output-1080%C3%971920%20MP4-7c5cff)

## What it does

1. **Write** — describe your reel; it generates a punchy short-form script broken into timed scenes, each with an on-screen caption and a visual keyword.
2. **Edit** — tweak any caption in the browser before rendering.
3. **Render** — for each scene it grabs b-roll (Pexels stock or your own uploaded clips, with an animated gradient fallback), burns in bold TikTok-style captions with a fade-in, stitches the scenes together and mixes in a music bed.
4. **Download** — preview in a phone mockup and grab the MP4.

Everything works **with zero API keys** thanks to graceful fallbacks; add keys to level up.

| Feature | Without key | With key |
| --- | --- | --- |
| Script | Template generator | `ANTHROPIC_API_KEY` → AI-written script |
| Backgrounds | Animated gradients | `PEXELS_API_KEY` → real stock footage |
| Your own clips | ✅ upload one per scene | ✅ |
| Captions + music + render | ✅ always | ✅ |

## Run it

```bash
npm install
npm start          # http://localhost:3000
```

Optional keys (copy `.env.example` → `.env`):

```bash
ANTHROPIC_API_KEY=sk-ant-...     # AI scripts
PEXELS_API_KEY=...               # stock b-roll (free: pexels.com/api)
```

> FFmpeg is bundled via `ffmpeg-static` — nothing to install system-wide.

## How it works

```
public/          Single-page UI (phone preview, live progress via SSE)
server/
  index.js       Express API + job queue + Server-Sent-Events progress
  services/
    script.js    Topic → structured scene script (Anthropic + template fallback)
    media.js     Keyword → Pexels vertical stock clip (optional)
    render.js    FFmpeg pipeline: per-scene render → concat → music mux
assets/          Bundled caption font + generated ambient music bed
```

### Rendering pipeline (`services/render.js`)

- Each scene renders to its own `1080×1920 @ 30fps` clip:
  - background = uploaded clip → stock clip → animated two-color gradient
  - captions burned in via **libass** (`subtitles` filter) — bold, centered, thick outline + drop shadow, 300 ms fade-in
- Scenes are concatenated with the concat demuxer.
- A looped, ducked music bed is mixed under the whole reel.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/script` | `{ topic, tone, durationSec }` → generated script |
| `POST` | `/api/render` | multipart: `script` JSON + optional `clips[]` → `{ jobId }` |
| `GET` | `/api/jobs/:id/events` | SSE render progress |
| `GET` | `/api/jobs/:id/video` | final MP4 |
| `GET` | `/api/health` | which capabilities are enabled |

## License

MIT

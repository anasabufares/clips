import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { nanoid } from 'nanoid';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { generateScript } from './services/script.js';
import { renderReel } from './services/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const JOBS_DIR = path.join(os.tmpdir(), 'reel-jobs');
await fs.mkdir(JOBS_DIR, { recursive: true });

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(PUBLIC));

const upload = multer({ dest: path.join(JOBS_DIR, 'uploads'), limits: { fileSize: 100 * 1024 * 1024 } });

/** In-memory job registry. */
const jobs = new Map();

function emit(job, event, data) {
  job.log.push({ event, data, at: Date.now() });
  for (const res of job.listeners) {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }
}

// --- Generate a script from a topic ---------------------------------------
app.post('/api/script', async (req, res) => {
  try {
    const { topic, tone, durationSec } = req.body || {};
    if (!topic || !String(topic).trim()) return res.status(400).json({ error: 'topic is required' });
    const script = await generateScript({
      topic: String(topic),
      tone: tone || 'energetic',
      durationSec: Math.min(60, Math.max(10, Number(durationSec) || 25)),
    });
    res.json({ script });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// --- Kick off a render -----------------------------------------------------
app.post('/api/render', upload.array('clips', 12), async (req, res) => {
  try {
    let script;
    try {
      script = JSON.parse(req.body.script);
    } catch {
      return res.status(400).json({ error: 'invalid script JSON' });
    }
    if (!script?.scenes?.length) return res.status(400).json({ error: 'script has no scenes' });

    const id = nanoid(10);
    const workDir = path.join(JOBS_DIR, id);
    const outFile = path.join(workDir, 'reel.mp4');
    const uploads = (req.files || []).map((f) => f.path);

    const job = { id, status: 'queued', workDir, outFile, log: [], listeners: [], error: null };
    jobs.set(id, job);

    // Run async; progress via SSE.
    (async () => {
      job.status = 'running';
      emit(job, 'status', { status: 'running' });
      try {
        await renderReel({
          script,
          workDir,
          outFile,
          uploads,
          onLog: (msg) => emit(job, 'log', { message: msg }),
        });
        job.status = 'done';
        emit(job, 'done', { videoUrl: `/api/jobs/${id}/video` });
      } catch (err) {
        console.error('[render]', err);
        job.status = 'error';
        job.error = err.message;
        emit(job, 'error', { message: err.message });
      } finally {
        for (const res of job.listeners) res.end();
        job.listeners = [];
      }
    })();

    res.json({ jobId: id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// --- SSE progress stream ---------------------------------------------------
app.get('/api/jobs/:id/events', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).end();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write(`event: status\ndata: ${JSON.stringify({ status: job.status })}\n\n`);
  for (const entry of job.log) {
    res.write(`event: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`);
  }
  if (job.status === 'done') {
    res.write(`event: done\ndata: ${JSON.stringify({ videoUrl: `/api/jobs/${job.id}/video` })}\n\n`);
    return res.end();
  }
  if (job.status === 'error') {
    res.write(`event: error\ndata: ${JSON.stringify({ message: job.error })}\n\n`);
    return res.end();
  }
  job.listeners.push(res);
  req.on('close', () => {
    job.listeners = job.listeners.filter((r) => r !== res);
  });
});

// --- Download the final video ----------------------------------------------
app.get('/api/jobs/:id/video', async (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== 'done') return res.status(404).json({ error: 'not ready' });
  res.sendFile(job.outFile);
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    ai: Boolean(process.env.ANTHROPIC_API_KEY),
    stock: Boolean(process.env.PEXELS_API_KEY),
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🎬  AI Reel Generator running at http://localhost:${PORT}`);
  console.log(`    AI scripts:  ${process.env.ANTHROPIC_API_KEY ? 'on' : 'off (template fallback)'}`);
  console.log(`    Stock video: ${process.env.PEXELS_API_KEY ? 'on' : 'off (gradient fallback)'}\n`);
});

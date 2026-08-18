import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchStockClip } from './media.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const MUSIC = path.join(ROOT, 'assets', 'music.mp3');

const W = 1080;
const H = 1920;
const FPS = 30;

function run(args, { onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    let stderr = '';
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
      if (onProgress) onProgress(d.toString());
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}

const hexToFF = (h) => '0x' + h.replace('#', '');

// ASS uses &HAABBGGRR with inverted alpha (00 = opaque). Convert #RRGGBB.
function assColor(hex, alpha = '00') {
  const h = hex.replace('#', '');
  const r = h.slice(0, 2);
  const g = h.slice(2, 4);
  const b = h.slice(4, 6);
  return `&H${alpha}${b}${g}${r}`.toUpperCase();
}

function assTime(sec) {
  const cs = Math.round(sec * 100);
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

// Build an ASS subtitle file that burns a big, bold, centered caption with a
// thick outline + drop shadow (TikTok style) and a 300ms fade-in.
function buildAss(caption, dur) {
  const text = caption
    .replace(/[{}]/g, '')
    .replace(/\r?\n/g, ' ')
    .trim();
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,DejaVu Sans,84,${assColor('#FFFFFF')},${assColor('#FFFFFF')},${assColor('#000000')},${assColor(
    '#000000'
  )},-1,0,0,0,100,100,2,0,1,6,4,5,120,120,120,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,${assTime(0)},${assTime(dur)},Cap,,0,0,0,,{\\fad(300,0)}${text}
`;
}

async function hasMusic() {
  try {
    await fs.access(MUSIC);
    return true;
  } catch {
    return false;
  }
}

/**
 * Render a single scene to its own mp4 (1080x1920, 30fps, silent aac track).
 */
async function renderScene(scene, index, workDir, uploadedClip) {
  const out = path.join(workDir, `scene-${index}.mp4`);
  const dur = scene.seconds;
  const assFile = path.join(workDir, `cap-${index}.ass`);
  await fs.writeFile(assFile, buildAss(scene.caption, dur), 'utf8');

  // Background: uploaded clip > stock clip > animated gradient.
  const bgClip = uploadedClip || (await fetchStockClip({ keyword: scene.keyword, outDir: workDir, minDurationSec: dur }));

  // Escape path for use inside an ffmpeg filter argument.
  const assEsc = assFile.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const drawtext = `subtitles='${assEsc}'`;

  const args = [];
  let vf;

  if (bgClip) {
    // Trim/loop the clip to the scene duration, cover-crop to vertical, darken, caption.
    args.push('-stream_loop', '-1', '-i', bgClip);
    vf =
      `scale=${W}:${H}:force_original_aspect_ratio=increase,` +
      `crop=${W}:${H},setsar=1,` +
      `eq=brightness=-0.06,` +
      drawtext +
      `,format=yuv420p,fps=${FPS}`;
  } else {
    // Animated two-color gradient background.
    const [c0, c1] = scene.colors;
    args.push(
      '-f', 'lavfi',
      '-i',
      `gradients=s=${W}x${H}:c0=${hexToFF(c0)}:c1=${hexToFF(c1)}:x0=0:y0=0:x1=${W}:y1=${H}:d=${Math.ceil(
        dur
      )}:speed=0.01:rate=${FPS}`
    );
    vf = `${drawtext},format=yuv420p`;
  }

  // Silent audio track so all scenes concat cleanly with sound later.
  args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  args.push(
    '-map', '0:v',
    '-map', '1:a',
    '-filter:v', vf,
    '-t', String(dur),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '128k', '-shortest',
    out
  );

  await run(args);
  return out;
}

/**
 * Render a full reel from a script. Returns the path to the final mp4.
 * uploads: optional array of local file paths, one used per scene in order.
 */
export async function renderReel({ script, workDir, outFile, uploads = [], onLog }) {
  await fs.mkdir(workDir, { recursive: true });
  const scenePaths = [];

  for (let i = 0; i < script.scenes.length; i++) {
    onLog?.(`Rendering scene ${i + 1}/${script.scenes.length}…`);
    const p = await renderScene(script.scenes[i], i, workDir, uploads[i] || null);
    scenePaths.push(p);
  }

  // Concat scenes.
  onLog?.('Stitching scenes together…');
  const listFile = path.join(workDir, 'concat.txt');
  await fs.writeFile(listFile, scenePaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'));
  const stitched = path.join(workDir, 'stitched.mp4');
  await run(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', stitched]);

  // Mux background music (looped, ducked) if available.
  if (await hasMusic()) {
    onLog?.('Adding background music…');
    await run([
      '-i', stitched,
      '-stream_loop', '-1', '-i', MUSIC,
      '-filter_complex', '[1:a]volume=0.22[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]',
      '-map', '0:v', '-map', '[a]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest',
      outFile,
    ]);
  } else {
    await fs.copyFile(stitched, outFile);
  }

  onLog?.('Done.');
  return outFile;
}

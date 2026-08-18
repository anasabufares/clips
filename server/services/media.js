import fs from 'fs/promises';
import path from 'path';

/**
 * Fetch a vertical stock video clip for a keyword from Pexels (if PEXELS_API_KEY
 * is set). Returns a local file path, or null if unavailable — in which case the
 * renderer falls back to an animated gradient background.
 */
export async function fetchStockClip({ keyword, outDir, minDurationSec = 3 }) {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return null;

  try {
    const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(
      keyword
    )}&orientation=portrait&size=medium&per_page=5`;
    const res = await fetch(url, { headers: { Authorization: key } });
    if (!res.ok) throw new Error(`Pexels ${res.status}`);
    const data = await res.json();
    const video = (data.videos || []).find((v) => v.duration >= minDurationSec) || data.videos?.[0];
    if (!video) return null;

    // Pick an HD-ish portrait file that isn't huge.
    const files = (video.video_files || [])
      .filter((f) => f.width && f.height && f.height >= f.width)
      .sort((a, b) => a.height - b.height);
    const file = files.find((f) => f.height >= 1080) || files[files.length - 1];
    if (!file) return null;

    const dl = await fetch(file.link);
    if (!dl.ok) throw new Error(`download ${dl.status}`);
    const buf = Buffer.from(await dl.arrayBuffer());
    const out = path.join(outDir, `clip-${video.id}.mp4`);
    await fs.writeFile(out, buf);
    return out;
  } catch (err) {
    console.warn(`[media] stock fetch failed for "${keyword}":`, err.message);
    return null;
  }
}

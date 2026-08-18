import Anthropic from '@anthropic-ai/sdk';

/**
 * Turn a topic prompt into a structured reel script: a hook, a set of scenes
 * (each with on-screen caption text + a visual search keyword), and a CTA.
 *
 * Uses the Anthropic API when ANTHROPIC_API_KEY is set; otherwise falls back
 * to a deterministic local template so the app always works.
 */

const PALETTE = [
  ['#0f172a', '#6366f1'],
  ['#111827', '#ec4899'],
  ['#052e16', '#22c55e'],
  ['#1e1b4b', '#8b5cf6'],
  ['#0c4a6e', '#06b6d4'],
  ['#450a0a', '#f97316'],
];

function clampScenes(scenes, max = 8) {
  return scenes.slice(0, max).map((s, i) => ({
    caption: String(s.caption || '').trim().slice(0, 140) || `Scene ${i + 1}`,
    keyword: String(s.keyword || s.caption || 'abstract').trim().slice(0, 40),
    seconds: Math.min(6, Math.max(2, Number(s.seconds) || 3.5)),
    colors: PALETTE[i % PALETTE.length],
  }));
}

export async function generateScript({ topic, tone = 'energetic', durationSec = 25 }) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (key) {
    try {
      return await generateWithAI({ topic, tone, durationSec, key });
    } catch (err) {
      console.warn('[script] AI generation failed, using fallback:', err.message);
    }
  }
  return fallbackScript({ topic, tone, durationSec });
}

async function generateWithAI({ topic, tone, durationSec, key }) {
  const client = new Anthropic({ apiKey: key });
  const sceneCount = Math.max(4, Math.min(8, Math.round(durationSec / 3.5)));
  const prompt = `You are a short-form video scriptwriter (TikTok / Reels / Shorts).
Write a punchy vertical video script about: "${topic}".
Tone: ${tone}. Target total length: ~${durationSec} seconds across ${sceneCount} scenes.

Return ONLY valid JSON, no markdown, in this exact shape:
{
  "title": "short catchy title",
  "hook": "a scroll-stopping first line",
  "scenes": [
    { "caption": "on-screen text, max ~12 words, punchy", "keyword": "1-3 word stock-footage search term", "seconds": 3.5 }
  ],
  "cta": "final call to action line"
}
Rules: captions are what appears ON SCREEN (short!), keywords describe the b-roll visual. Make the hook the first scene's caption.`;

  const msg = await client.messages.create({
    model: 'claude-sonnet-5',
    max_tokens: 1200,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = msg.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));

  return {
    title: String(json.title || topic).slice(0, 80),
    hook: String(json.hook || '').slice(0, 140),
    scenes: clampScenes(json.scenes || [], 8),
    cta: String(json.cta || 'Follow for more').slice(0, 120),
    source: 'ai',
  };
}

function fallbackScript({ topic, tone, durationSec }) {
  const t = topic.trim().replace(/\.$/, '');
  const beats = [
    `${t}?`,
    `Here's what nobody tells you.`,
    `Most people get this completely wrong.`,
    `The secret is simpler than you think.`,
    `Start small — stay consistent.`,
    `And watch what happens next.`,
  ];
  const sceneCount = Math.max(4, Math.min(6, Math.round(durationSec / 4)));
  const per = durationSec / sceneCount;
  const scenes = clampScenes(
    beats.slice(0, sceneCount).map((caption, i) => ({
      caption,
      keyword: [t, 'motivation', 'city', 'nature', 'work', 'success'][i] || t,
      seconds: per,
    })),
    sceneCount
  );
  return {
    title: t.slice(0, 80),
    hook: beats[0],
    scenes,
    cta: 'Follow for more 🔥',
    source: 'template',
    note: 'Set ANTHROPIC_API_KEY for AI-written scripts.',
  };
}

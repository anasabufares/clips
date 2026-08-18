const $ = (id) => document.getElementById(id);
let currentScript = null;

// --- capability badges ------------------------------------------------------
fetch('/api/health')
  .then((r) => r.json())
  .then((h) => {
    $('capBadges').innerHTML = `
      <span class="badge ${h.ai ? 'on' : ''}">${h.ai ? '✓' : '○'} AI script</span>
      <span class="badge ${h.stock ? 'on' : ''}">${h.stock ? '✓' : '○'} Stock clips</span>`;
    $('footNote').textContent = h.ai
      ? 'AI-written scripts enabled'
      : 'Add ANTHROPIC_API_KEY for AI scripts · PEXELS_API_KEY for stock footage';
  })
  .catch(() => {});

// --- duration slider --------------------------------------------------------
$('duration').addEventListener('input', (e) => {
  $('durLabel').textContent = e.target.value + 's';
});

// --- generate script --------------------------------------------------------
$('genBtn').addEventListener('click', async () => {
  const topic = $('topic').value.trim();
  if (!topic) return $('topic').focus();

  setBusy($('genBtn'), 'Writing…');
  try {
    const res = await fetch('/api/script', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic,
        tone: $('tone').value,
        durationSec: Number($('duration').value),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'failed');
    currentScript = data.script;
    renderScriptEditor(currentScript);
  } catch (err) {
    alert('Could not write script: ' + err.message);
  } finally {
    resetBtn($('genBtn'), '✨ Write my script');
  }
});

function renderScriptEditor(script) {
  $('scriptTitle').textContent = script.title || 'Your script';
  $('scriptSource').textContent = script.source === 'ai' ? 'AI-written' : 'template';
  const container = $('scenes');
  container.innerHTML = '';
  script.scenes.forEach((scene, i) => {
    const el = document.createElement('div');
    el.className = 'scene';
    el.innerHTML = `
      <div class="num">${i + 1}</div>
      <div class="body">
        <textarea data-i="${i}" rows="2">${escapeHtml(scene.caption)}</textarea>
        <div class="kw">🎥 visual: <b>${escapeHtml(scene.keyword)}</b> · ${scene.seconds.toFixed(1)}s</div>
      </div>`;
    container.appendChild(el);
  });
  container.querySelectorAll('textarea').forEach((ta) => {
    ta.addEventListener('input', (e) => {
      currentScript.scenes[Number(e.target.dataset.i)].caption = e.target.value;
    });
  });
  $('scriptBox').classList.remove('hidden');
  $('scriptBox').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// --- render reel ------------------------------------------------------------
$('renderBtn').addEventListener('click', async () => {
  if (!currentScript) return;
  setBusy($('renderBtn'), 'Rendering…');
  $('progress').classList.remove('hidden');
  $('progLog').textContent = 'Uploading…';

  try {
    const fd = new FormData();
    fd.append('script', JSON.stringify(currentScript));
    for (const f of $('clips').files) fd.append('clips', f);

    const res = await fetch('/api/render', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'render failed');

    listenToJob(data.jobId);
  } catch (err) {
    $('progLog').textContent = '❌ ' + err.message;
    resetBtn($('renderBtn'), '🎬 Render my reel');
  }
});

function listenToJob(jobId) {
  const es = new EventSource(`/api/jobs/${jobId}/events`);
  es.addEventListener('log', (e) => {
    $('progLog').textContent = JSON.parse(e.data).message;
  });
  es.addEventListener('done', (e) => {
    const { videoUrl } = JSON.parse(e.data);
    es.close();
    showVideo(videoUrl);
    $('progress').classList.add('hidden');
    resetBtn($('renderBtn'), '🎬 Render again');
  });
  es.addEventListener('error', (e) => {
    let msg = 'render failed';
    try { msg = JSON.parse(e.data).message; } catch {}
    $('progLog').textContent = '❌ ' + msg;
    es.close();
    resetBtn($('renderBtn'), '🎬 Render my reel');
  });
}

function showVideo(url) {
  const v = $('video');
  v.src = url + '?t=' + Date.now();
  v.classList.remove('hidden');
  $('placeholder').classList.add('hidden');
  v.play().catch(() => {});
  const dl = $('downloadBtn');
  dl.href = url;
  dl.classList.remove('hidden');
}

// --- helpers ----------------------------------------------------------------
function setBusy(btn, text) { btn.disabled = true; btn.dataset.orig = btn.textContent; btn.textContent = text; }
function resetBtn(btn, text) { btn.disabled = false; btn.textContent = text; }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

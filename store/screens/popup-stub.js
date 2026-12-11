// Fake Chrome APIs so the real popup (popup.html/css/js) can be shown in a
// given state for the store screenshots. ?sc=<scene>&id=<frame id>
(() => {
  const params = new URLSearchParams(location.search);
  const scene = params.get('sc') || 'ready';
  const now = Date.now();
  const code = 'abc-defg-hij';
  const recording = (elapsedSec, micState) => ({
    recording: true,
    meetCode: code,
    startedAt: now - elapsedSec * 1000,
    micIncluded: true,
    micState,
  });
  const saved = (drive) => ({
    recording: false,
    lastSaved: { filename: `Meet Recordings/meet-${code}_2026-12-11_15-04.webm`, drive },
  });

  const states = {
    ready: { recording: false },
    live: recording(12 * 60 + 47, 'live'),
    muted: recording(3 * 60 + 5, 'muted'),
    uploading: saved({ status: 'uploading', pct: 64 }),
    uploaded: saved({ status: 'done', link: 'https://drive.google.com/' }),
  };
  const state = states[scene] || states.ready;
  const drive = { enabled: true, email: 'you@gmail.com' };

  window.chrome = {
    tabs: { query: async () => [{ id: 1, url: `https://meet.google.com/${code}` }], create() {} },
    storage: {
      local: { get: async () => ({ mic: true }), set: async () => {} },
      session: { onChanged: { addListener() {} } },
    },
    runtime: {
      sendMessage: async (m) => {
        if (m.type === 'get-state') return { ok: true, state };
        if (m.type === 'drive-get') return { ok: true, drive, configured: true };
        return { ok: true };
      },
    },
  };

  // Tell the slide how tall the popup is, so its frame fits exactly.
  window.addEventListener('load', () =>
    setTimeout(() => parent.postMessage({ id: params.get('id'), h: document.documentElement.scrollHeight }, '*'), 200)
  );
})();

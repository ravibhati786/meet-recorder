// Meet Recorder – background service worker.
//
// Flow: popup → start() injects the recorder into the Meet tab → the page
// records (switching to your shared screen while you present) and streams
// chunks via content/bridge.js → offscreen.js stores them → on stop the
// offscreen page builds the file → saveRecording() downloads it.

const OFFSCREEN_URL = 'offscreen.html';
const IDLE = { recording: false };

// ---------- state ----------

async function getState() {
  const { state } = await chrome.storage.session.get('state');
  return state || IDLE;
}

async function setState(state) {
  await chrome.storage.session.set({ state });
  await chrome.action.setBadgeText({ text: state.recording ? 'REC' : '' });
  if (state.recording) await chrome.action.setBadgeBackgroundColor({ color: '#d93025' });
}

// ---------- offscreen chunk store ----------

async function hasOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  });
  return contexts.length > 0;
}

async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['BLOBS', 'WEB_RTC'],
    justification: 'Assemble the recording into a file, and play the call audio back while the Meet tab is captured.',
  });
}

async function closeOffscreen() {
  if (await hasOffscreen()) await chrome.offscreen.closeDocument();
}

function toStore(msg) {
  return chrome.runtime.sendMessage({ target: 'store', ...msg });
}

// ---------- page helpers ----------

async function runInPage(tabId, func, args = []) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
  return res?.result;
}

async function pageIsRecording(tabId) {
  try {
    return !!(await runInPage(tabId, () => !!window.__meetRecorder?.isRecording()));
  } catch {
    return false; // tab gone or navigated
  }
}

// ---------- 3-second countdown ----------

const COUNTDOWN_SECONDS = 3;

// Runs in the Meet page: a big 3-2-1 over the call, gone before capture starts.
function showCountdown(seconds) {
  document.getElementById('meet-recorder-countdown')?.remove();
  const box = document.createElement('div');
  box.id = 'meet-recorder-countdown';
  // Shadow DOM keeps Meet's styles out and ours in.
  const root = box.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; }
      .wrap { position: absolute; inset: 0; display: grid; place-items: center;
        background: rgba(10, 12, 16, .55); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
        font-family: 'Google Sans', system-ui, -apple-system, sans-serif; color: #fff; animation: fade .2s ease-out; }
      .card { display: flex; flex-direction: column; align-items: center; gap: 18px; }
      .label { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; letter-spacing: .3px;
        padding: 6px 14px; border-radius: 999px; background: rgba(255, 255, 255, .12); }
      .dot { width: 9px; height: 9px; border-radius: 50%; background: #f28b82; animation: pulse 1s ease-in-out infinite; }
      .ring { position: relative; width: 200px; height: 200px; }
      svg { position: absolute; inset: 0; transform: rotate(-90deg); }
      circle { fill: none; stroke-width: 8; }
      .track { stroke: rgba(255, 255, 255, .18); }
      .arc { stroke: #f28b82; stroke-linecap: round; stroke-dasharray: 578; stroke-dashoffset: 0;
        animation: drain ${seconds}s linear forwards; }
      .num { position: absolute; inset: 0; display: grid; place-items: center; font-size: 104px; font-weight: 600;
        font-variant-numeric: tabular-nums; }
      .num.pop { animation: pop .35s ease-out; }
      .hint { font-size: 13px; opacity: .75; }
      @keyframes drain { to { stroke-dashoffset: 578; } }
      @keyframes pop { from { transform: scale(1.25); opacity: .4; } to { transform: scale(1); opacity: 1; } }
      @keyframes pulse { 50% { opacity: .3; } }
      @keyframes fade { from { opacity: 0; } }
    </style>
    <div class="wrap">
      <div class="card">
        <div class="label"><span class="dot"></span>Recording starts in</div>
        <div class="ring">
          <svg viewBox="0 0 200 200"><circle class="track" cx="100" cy="100" r="92"/><circle class="arc" cx="100" cy="100" r="92"/></svg>
          <div class="num pop"></div>
        </div>
        <div class="hint">Cancel from the Meet Recorder button</div>
      </div>
    </div>`;
  const num = root.querySelector('.num');
  document.documentElement.append(box);
  let left = seconds;
  num.textContent = left;
  const t = setInterval(() => {
    left -= 1;
    if (left > 0 && box.isConnected) {
      num.textContent = left;
      num.classList.remove('pop');
      void num.offsetWidth; // restart the animation
      num.classList.add('pop');
    } else {
      clearInterval(t);
      box.remove();
    }
  }, 1000);
}

function hideCountdown() {
  document.getElementById('meet-recorder-countdown')?.remove();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- actions ----------

async function start(opts) {
  const current = await getState();
  if (current.recording) return { ok: false, error: 'Already recording.' };
  if (current.countdown) return { ok: false, error: 'Already starting.' };

  const countdownId = crypto.randomUUID();
  await setState({ recording: false, countdown: true, countdownId, tabId: opts.tabId, startsAt: Date.now() + COUNTDOWN_SECONDS * 1000 });
  await runInPage(opts.tabId, showCountdown, [COUNTDOWN_SECONDS]).catch(() => {});
  await sleep(COUNTDOWN_SECONDS * 1000);
  await runInPage(opts.tabId, hideCountdown).catch(() => {});

  // Cancelled (or another start took over) during the countdown.
  if ((await getState()).countdownId !== countdownId) return { ok: false, cancelled: true };
  try {
    return await begin(opts);
  } finally {
    const s = await getState();
    if (s.countdownId === countdownId) await setState(IDLE); // begin failed
  }
}

async function cancelCountdown() {
  const state = await getState();
  if (!state.countdown) return { ok: true };
  await setState(IDLE);
  if (state.tabId) await runInPage(state.tabId, hideCountdown).catch(() => {});
  return { ok: true };
}

async function begin({ streamId, tabId, mic, meetCode }) {
  const token = crypto.randomUUID();
  await ensureOffscreen();
  await toStore({ type: 'begin', token });

  // Bridge first (isolated world), then the hook + recorder in the page itself.
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content/bridge.js'] });
  await chrome.tabs.sendMessage(tabId, { target: 'bridge', type: 'arm', token });
  await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    files: ['content/hook.js', 'content/recorder-main.js'],
  });

  const res = await runInPage(tabId, (opts) => window.__meetRecorder.start(opts), [
    { streamId, token, mic },
  ]);
  if (!res?.ok) return { ok: false, error: res?.error || 'Could not start recording.' };

  await setState({
    recording: true,
    token,
    tabId,
    meetCode,
    startedAt: Date.now(),
    micIncluded: res.micIncluded,
    micState: res.micState,
    followsScreenShare: res.followsScreenShare,
    warning: res.micError || null,
  });
  return { ok: true, state: await getState() };
}

// Save whatever reached the store (the Meet tab is gone or stuck).
async function finishFromStore(state) {
  try {
    await toStore({ type: 'finish', token: state.token });
  } catch {
    await setState({ recording: false, lastError: 'The recorder stopped unexpectedly; nothing was saved.' });
  }
}

async function stop() {
  const state = await getState();
  if (!state.recording) return { ok: true };
  await setState({ ...state, stopping: true });
  try {
    await runInPage(state.tabId, () => window.__meetRecorder?.stop());
  } catch {
    await finishFromStore(state);
  }
  return { ok: true };
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function buildFilename(state) {
  const d = new Date(state.startedAt || Date.now());
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
  return `Meet Recordings/meet-${state.meetCode || 'meeting'}_${stamp}.webm`;
}

async function saveRecording({ url, token }) {
  const state = await getState();
  if (state.token && token && state.token !== token) return;
  const filename = buildFilename(state);
  try {
    const downloadId = await chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
    await setState({ recording: false, lastSaved: { downloadId, filename, at: Date.now() } });
  } catch (e) {
    await setState({ recording: false, lastError: `Could not save the file: ${e.message}` });
  }
}

// ---------- messages ----------

async function handle(msg) {
  switch (msg.type) {
    case 'get-state': {
      const state = await getState();
      // A countdown that never finished (the service worker was stopped).
      if (state.countdown && Date.now() > state.startsAt + 15000) await setState(IDLE);
      // The Meet tab reloaded or crashed mid-recording: save what we have.
      if (state.recording && !state.stopping && !(await pageIsRecording(state.tabId))) {
        await setState({ ...state, stopping: true });
        await finishFromStore(state);
      }
      return { ok: true, state: await getState() };
    }
    case 'start':
      return start(msg);
    case 'stop':
      return stop();
    case 'cancel':
      return cancelCountdown();
    case 'recording-ready':
      await saveRecording(msg);
      return { ok: true };
    case 'mic-state': {
      const state = await getState();
      if (state.recording && state.token === msg.token) await setState({ ...state, micState: msg.state });
      return { ok: true };
    }
    case 'recording-error': {
      const state = await getState();
      if (msg.final) await setState({ recording: false, lastError: msg.error });
      else await setState({ ...state, warning: msg.error });
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown message: ${msg.type}` };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'background') return false;
  handle(msg).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true;
});

// Meet tab closed: save what we have.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  if (state.recording && state.tabId === tabId) {
    await setState({ ...state, stopping: true });
    await finishFromStore(state);
  }
});

// Once the file is written, free the memory held by the store.
chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state || delta.state.current === 'in_progress') return;
  const state = await getState();
  if (state.lastSaved?.downloadId !== delta.id || state.recording) return;
  try {
    await toStore({ type: 'revoke' });
  } catch {}
  await closeOffscreen().catch(() => {});
  if (delta.state.current === 'interrupted') {
    await setState({ ...state, lastSaved: null, lastError: 'The download was interrupted.' });
  }
});

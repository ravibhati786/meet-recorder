// Meet Recorder – background service worker.
//
// Flow: popup → start() injects the recorder into the Meet tab → the page
// records (switching to your shared screen while you present) and streams
// chunks via content/bridge.js → offscreen.js stores them → on stop the
// offscreen page builds the file → saveRecording() downloads it, and uploads
// it to Google Drive too if the user turned that on.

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

// Read-modify-write, one at a time (upload progress, download events and the
// popup can all change the state at once).
let stateLock = Promise.resolve();
function updateState(fn) {
  const run = stateLock.then(async () => {
    const next = await fn(await getState());
    if (next) await setState(next);
    return next;
  });
  stateLock = run.catch(() => {});
  return run;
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

// Free the finished recording once it's saved locally and (if on) uploaded.
// A failed upload keeps it in memory so the popup can offer Retry.
// Uploads still running in the offscreen page (kept apart from the recording
// state, which a new recording replaces).
async function setDriveBusy(busy) {
  await chrome.storage.session.set({ driveBusy: !!busy });
}

async function maybeRelease() {
  const s = await getState();
  const saved = s.lastSaved;
  const { driveBusy } = await chrome.storage.session.get('driveBusy');
  if (s.recording || s.countdown || !saved?.downloadDone) return;
  if (driveBusy || saved.drive?.status === 'uploading' || saved.drive?.status === 'failed') return;
  try {
    await toStore({ type: 'revoke' });
  } catch {}
  await closeOffscreen().catch(() => {});
}

// ---------- Google Drive ----------
// Uses chrome.identity with the drive.file scope: the extension can only see
// the files and folder it creates, never the rest of the user's Drive.

async function getDriveSettings() {
  const { drive } = await chrome.storage.local.get('drive');
  return drive || { enabled: false };
}

function driveConfigured() {
  const id = chrome.runtime.getManifest().oauth2?.client_id || '';
  return id && !id.startsWith('REPLACE_');
}

async function getToken(interactive) {
  const res = await chrome.identity.getAuthToken({ interactive });
  const token = typeof res === 'string' ? res : res?.token;
  if (!token) throw new Error('Google did not return a sign-in token.');
  return token;
}

async function driveConnect() {
  if (!driveConfigured()) {
    return { ok: false, error: "Google Drive isn't set up in this build yet (missing OAuth client ID)." };
  }
  try {
    const token = await getToken(true);
    let email = null;
    try {
      const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) email = (await res.json()).user?.emailAddress || null;
    } catch {}
    const drive = { enabled: true, email };
    await chrome.storage.local.set({ drive });
    return { ok: true, drive };
  } catch (e) {
    const cancelled = /did not approve|canceled|cancelled|user denied/i.test(e?.message || '');
    return { ok: false, error: cancelled ? 'Google Drive was not connected.' : `Could not connect Google Drive: ${e.message}` };
  }
}

async function driveDisable() {
  const drive = { ...(await getDriveSettings()), enabled: false };
  await chrome.storage.local.set({ drive });
  return { ok: true, drive };
}

async function driveTokenFor(refresh) {
  try {
    if (refresh) {
      const old = await getToken(false).catch(() => null);
      if (old) await chrome.identity.removeCachedAuthToken({ token: old });
    }
    return { ok: true, token: await getToken(false) };
  } catch (e) {
    return { ok: false, error: 'Google Drive needs you to sign in again: turn "Save to Google Drive" off and on.' };
  }
}

async function driveUpload(state) {
  const name = state.lastSaved.filename.split('/').pop();
  await toStore({ type: 'drive-upload', name, recToken: state.lastSaved.recToken });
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
  const drive = await getDriveSettings();
  const uploadToDrive = drive.enabled && driveConfigured();
  const lastSaved = {
    filename,
    recToken: token,
    at: Date.now(),
    downloadDone: false,
    drive: uploadToDrive ? { status: 'uploading', pct: 0 } : null,
  };

  try {
    lastSaved.downloadId = await chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
    await setState({ recording: false, lastSaved });
  } catch (e) {
    // Still try Drive: it may be the only copy now.
    lastSaved.downloadDone = true;
    await setState({
      recording: false,
      lastSaved,
      lastError: `Could not save the file locally: ${e.message}`,
    });
  }
  if (uploadToDrive) {
    await setDriveBusy(true);
    await driveUpload({ lastSaved });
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
    case 'drive-get':
      return { ok: true, drive: await getDriveSettings(), configured: driveConfigured() };
    case 'drive-connect':
      return driveConnect();
    case 'drive-disable':
      return driveDisable();
    case 'drive-token':
      return driveTokenFor(!!msg.refresh);
    case 'drive-retry': {
      const state = await updateState((s) =>
        s.lastSaved?.drive?.status === 'failed'
          ? { ...s, lastSaved: { ...s.lastSaved, drive: { status: 'uploading', pct: 0 } } }
          : null
      );
      if (state) {
        await setDriveBusy(true);
        await driveUpload(state);
      }
      return { ok: true };
    }
    case 'drive-progress':
      await updateState((s) =>
        s.lastSaved?.recToken === msg.recToken && s.lastSaved.drive?.status === 'uploading'
          ? { ...s, lastSaved: { ...s.lastSaved, drive: { status: 'uploading', pct: msg.pct } } }
          : null
      );
      return { ok: true };
    case 'drive-done':
    case 'drive-error': {
      const done = msg.type === 'drive-done';
      await setDriveBusy(msg.busy);
      await updateState((s) => {
        const next = { ...s };
        if (s.lastSaved?.recToken === msg.recToken) {
          next.lastSaved = {
            ...s.lastSaved,
            drive: done ? { status: 'done', link: msg.link } : { status: 'failed', error: msg.error },
          };
        }
        return next;
      });
      await maybeRelease();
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

// Once the file is written (and uploaded, if Drive is on), free the memory.
chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state || delta.state.current === 'in_progress') return;
  const changed = await updateState((s) => {
    if (s.lastSaved?.downloadId !== delta.id) return null;
    const next = { ...s, lastSaved: { ...s.lastSaved, downloadDone: true } };
    if (delta.state.current === 'interrupted') next.lastError = 'The download to your computer was interrupted.';
    return next;
  });
  if (changed) await maybeRelease();
});

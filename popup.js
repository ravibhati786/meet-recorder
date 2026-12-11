// Meet Recorder – toolbar popup.

const $ = (id) => document.getElementById(id);

let tab = null;
let state = { recording: false };
let ticker = null;

function meetCodeFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname !== 'meet.google.com') return null;
    const m = u.pathname.match(/^\/([a-z]{3,4}-[a-z]{4}-[a-z]{3,4})/i);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function send(msg) {
  return chrome.runtime.sendMessage({ target: 'background', ...msg });
}

function showMessage(text, isError = false) {
  const el = $('message');
  el.textContent = text || '';
  el.hidden = !text;
  el.classList.toggle('error', isError);
}

// ---------- Google Drive ----------

function renderDriveSetting(drive) {
  $('drive').checked = !!drive?.enabled;
  $('driveHint').textContent = drive?.enabled
    ? `Uploads to My Drive › Meet Recordings${drive.email ? ` · ${drive.email}` : ''}`
    : 'Also upload each recording to your Drive';
}

function renderDriveStatus() {
  const d = !state.recording && !state.countdown ? state.lastSaved?.drive : null;
  const box = $('driveStatus');
  box.hidden = !d;
  if (!d) return;
  box.className = `drive-status ${d.status}`;
  const action = $('driveAction');
  $('driveBarWrap').hidden = d.status !== 'uploading';
  if (d.status === 'uploading') {
    $('driveText').textContent = `Uploading to Google Drive… ${d.pct || 0}%`;
    $('driveBar').style.width = `${d.pct || 0}%`;
    action.hidden = true;
  } else if (d.status === 'done') {
    $('driveText').textContent = 'Saved to Google Drive';
    action.textContent = 'Open';
    action.dataset.do = 'open';
    action.hidden = !d.link;
  } else {
    $('driveText').textContent = `Drive upload failed: ${d.error || 'unknown error'}`;
    action.textContent = 'Retry';
    action.dataset.do = 'retry';
    action.hidden = false;
  }
}

async function onDriveToggle() {
  const el = $('drive');
  if (!el.checked) {
    const res = await send({ type: 'drive-disable' });
    renderDriveSetting(res?.drive);
    return;
  }
  el.disabled = true;
  $('driveHint').textContent = 'Connecting to Google…';
  // Google's sign-in window may close this popup; the background finishes the job.
  const res = await send({ type: 'drive-connect' });
  el.disabled = false;
  if (!res?.ok) {
    renderDriveSetting({ enabled: false });
    showMessage(res?.error || 'Could not connect Google Drive.', true);
    return;
  }
  renderDriveSetting(res.drive);
}

function formatElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

function render() {
  renderDriveStatus();
  const button = $('toggle');
  const code = tab ? meetCodeFromUrl(tab.url) : null;

  clearInterval(ticker);
  document.body.dataset.mode = state.countdown
    ? 'countdown'
    : state.recording
      ? state.stopping
        ? 'saving'
        : 'recording'
      : code
        ? 'ready'
        : 'unavailable';
  $('meetCode').textContent = code || '';
  $('dot').classList.toggle('live', !!state.recording && !state.stopping);
  $('options').classList.toggle('disabled', !!state.recording);

  if (state.countdown) {
    $('status').textContent = 'Recording starts in…';
    $('micState').hidden = true;
    $('options').classList.add('disabled');
    $('timer').hidden = false;
    $('timer').classList.add('countdown');
    // A number inside a ring that drains over each second.
    const total = 3000;
    const tick = () => {
      const left = Math.max(0, state.startsAt - Date.now());
      $('timer').textContent = '';
      $('timer').dataset.n = Math.max(1, Math.ceil(left / 1000));
      $('timer').style.setProperty('--sweep', `${Math.round((left / total) * 360)}deg`);
    };
    tick();
    ticker = setInterval(tick, 50);
    button.textContent = 'Cancel';
    button.className = 'stop';
    button.disabled = false;
    showMessage('');
    return;
  }
  $('timer').classList.remove('countdown');

  if (state.recording) {
    $('status').textContent = state.stopping
      ? 'Saving recording…'
      : `Recording ${state.meetCode || 'meeting'}`;
    $('micState').hidden = !state.micIncluded || !!state.stopping;
    $('micState').className = `mic-state ${state.micState || 'unknown'}`;
    $('micState').textContent =
      state.micState === 'live'
        ? 'Your mic: on – your voice is recorded'
        : state.micState === 'muted'
          ? 'Your mic: muted in Meet – not recorded'
          : "Your mic: not recorded (can't see Meet's mute button)";
    $('timer').hidden = false;
    const tick = () => ($('timer').textContent = formatElapsed(Date.now() - state.startedAt));
    tick();
    ticker = setInterval(tick, 500);
    button.textContent = 'Stop & save';
    button.className = 'stop';
    button.disabled = !!state.stopping;
    showMessage(state.warning, true);
    return;
  }

  $('timer').hidden = true;
  $('micState').hidden = true;
  button.className = '';
  button.textContent = 'Start recording';
  if (code) {
    $('status').textContent = 'Ready to record this call';
    button.disabled = false;
  } else {
    $('status').textContent = 'Open a Google Meet call to record it';
    button.disabled = true;
  }

  if (state.lastError) showMessage(state.lastError, true);
  else if (state.lastSaved) showMessage(`Saved to Downloads/${state.lastSaved.filename}`);
  else showMessage('');
}

async function refresh() {
  const res = await send({ type: 'get-state' });
  state = res?.state || { recording: false };
  render();
}

async function startRecording() {
  const code = meetCodeFromUrl(tab.url);
  const mic = $('mic').checked;

  $('toggle').disabled = true;
  $('status').textContent = 'Starting…';
  try {
    // The Meet page itself consumes the capture (it records, so it can also
    // switch to your screen share while you present).
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id, consumerTabId: tab.id });
    // The background shows a 3-second countdown (here and in the Meet tab) before it starts.
    const res = await send({ type: 'start', streamId, tabId: tab.id, mic, meetCode: code });
    if (res?.cancelled) return refresh();
    if (!res?.ok) throw new Error(res?.error || 'Could not start recording.');
    state = res.state;
    render();
  } catch (e) {
    state = { recording: false, lastError: e.message };
    render();
  }
}

async function stopRecording() {
  $('toggle').disabled = true;
  await send({ type: 'stop' });
  await refresh();
}

async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  const saved = await chrome.storage.local.get(['mic']);
  $('mic').checked = saved.mic ?? true;
  $('mic').addEventListener('change', () => chrome.storage.local.set({ mic: $('mic').checked }));

  const driveRes = await send({ type: 'drive-get' });
  renderDriveSetting(driveRes?.drive);
  $('drive').addEventListener('change', onDriveToggle);
  $('driveAction').addEventListener('click', (e) => {
    e.preventDefault();
    const link = state.lastSaved?.drive?.link;
    if (e.currentTarget.dataset.do === 'open' && link) chrome.tabs.create({ url: link });
    else if (e.currentTarget.dataset.do === 'retry') send({ type: 'drive-retry' });
  });

  $('toggle').addEventListener('click', () => {
    if (state.countdown) send({ type: 'cancel' });
    else if (state.recording) stopRecording();
    else startRecording();
  });

  // Keep the popup in sync while it's open (e.g. "Saving…" → "Saved").
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes.state) {
      state = changes.state.newValue || { recording: false };
      render();
    }
  });

  await refresh();
}

init();

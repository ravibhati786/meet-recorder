// Meet Recorder – offscreen document: the chunk store.
// Collects the 1-second chunks sent from the Meet tab and builds the final
// file, so the recording survives even if the Meet tab closes.

let current = null; // { token, parts: Uint8Array[], mimeType }
let lastUrl = null;
let lastBlob = null; // kept for the Google Drive upload

function fromBase64(b64) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(b64);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function revokeLast() {
  if (lastUrl) {
    URL.revokeObjectURL(lastUrl);
    lastUrl = null;
  }
  lastBlob = null;
}

function finish(mimeType) {
  const rec = current;
  current = null;
  // Write the length into the file, or players guess (often a few minutes).
  const parts = fixWebmDuration(rec.parts.filter(Boolean), Date.now() - rec.startedAt);
  const type = mimeType || rec.mimeType || 'video/webm';
  if (!parts.length) {
    chrome.runtime.sendMessage({ target: 'background', type: 'recording-error', token: rec.token, final: true, error: 'Nothing was recorded.' });
    return;
  }
  const blob = new Blob(parts, { type });
  lastBlob = blob;
  lastUrl = URL.createObjectURL(blob);
  chrome.runtime.sendMessage({ target: 'background', type: 'recording-ready', token: rec.token, url: lastUrl, size: blob.size });
}

// ---------- call playback ----------
// Capturing the Meet tab mutes it, and anything the Meet tab plays is captured
// again (a feedback loop). So the call audio comes here over a local WebRTC
// link and is played from this page, which isn't captured.

let player = null; // { pc, audio, ctx }

function stopPlayer() {
  if (!player) return;
  player.pc.close();
  player.audio.srcObject = null;
  player.ctx.close().catch(() => {});
  player = null;
}

function iceDone(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 2000);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

async function play(offerSdp) {
  stopPlayer();
  const pc = new RTCPeerConnection();
  // Chrome only runs remote WebRTC audio through Web Audio if a media element
  // also holds the stream; the muted element is that sink, Web Audio plays it.
  const audio = new Audio();
  audio.muted = true;
  const ctx = new AudioContext();
  player = { pc, audio, ctx };
  pc.ontrack = (e) => {
    const stream = e.streams[0] || new MediaStream([e.track]);
    audio.srcObject = stream;
    audio.play().catch(() => {});
    ctx.createMediaStreamSource(stream).connect(ctx.destination);
    ctx.resume().catch(() => {});
  };
  await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await iceDone(pc);
  return pc.localDescription.sdp;
}

// ---------- Google Drive upload ----------
// Resumable upload in 8 MB pieces into "My Drive/Meet Recordings". The token
// comes from the background (chrome.identity isn't available here). The
// drive.file scope only lets us see files and folders this extension created.

const DRIVE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_NAME = 'Meet Recordings';
const PIECE = 8 * 1024 * 1024; // must be a multiple of 256 KB
let uploadQueue = Promise.resolve();
let pendingUploads = 0;

function toBackground(msg) {
  return chrome.runtime.sendMessage({ target: 'background', ...msg });
}

async function driveToken(refresh = false) {
  const res = await toBackground({ type: 'drive-token', refresh });
  if (!res?.ok) throw new Error(res?.error || 'Not connected to Google Drive.');
  return res.token;
}

// fetch with the Drive token; on 401 get a fresh token once and retry.
async function driveFetch(url, init = {}, retried = false) {
  const token = await driveToken();
  const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  if (res.status === 401 && !retried) {
    await driveToken(true);
    return driveFetch(url, init, true);
  }
  return res;
}

async function apiError(res, what) {
  let detail = '';
  try {
    detail = (await res.json())?.error?.message || '';
  } catch {}
  return new Error(`${what} failed (${res.status}${detail ? `: ${detail}` : ''})`);
}

async function ensureFolder() {
  const q = `name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and 'root' in parents`;
  const found = await driveFetch(`${DRIVE}/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive&pageSize=1`);
  if (!found.ok) throw await apiError(found, 'Finding the Drive folder');
  const id = (await found.json()).files?.[0]?.id;
  if (id) return id;
  const created = await driveFetch(`${DRIVE}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  });
  if (!created.ok) throw await apiError(created, 'Creating the Drive folder');
  return (await created.json()).id;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Where the server has got to, after a dropped connection.
async function uploadedSoFar(session, size) {
  const res = await fetch(session, { method: 'PUT', headers: { 'Content-Range': `bytes */${size}` } });
  if (res.ok) return { done: await res.json() };
  const range = res.headers.get('Range'); // "bytes=0-1234"
  return { offset: range ? Number(range.split('-')[1]) + 1 : 0 };
}

async function uploadToDrive(blob, name, recToken) {
  if (!blob) throw new Error('The recording is no longer in memory – it is still in your Downloads folder.');
  const type = blob.type || 'video/webm';
  const folderId = await ensureFolder();

  const start = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=resumable&fields=id,webViewLink`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': type,
      'X-Upload-Content-Length': String(blob.size),
    },
    body: JSON.stringify({ name, parents: [folderId], mimeType: type }),
  });
  if (!start.ok) throw await apiError(start, 'Starting the upload');
  const session = start.headers.get('Location');
  if (!session) throw new Error('Google Drive did not return an upload address.');

  let offset = 0;
  let failures = 0;
  while (true) {
    const end = Math.min(offset + PIECE, blob.size);
    let res;
    try {
      res = await fetch(session, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${blob.size}` },
        body: blob.slice(offset, end),
      });
    } catch {
      res = null; // network hiccup
    }

    if (res && (res.status === 200 || res.status === 201)) return res.json();
    if (res && res.status === 308) {
      const range = res.headers.get('Range');
      offset = range ? Number(range.split('-')[1]) + 1 : end;
      failures = 0;
      toBackground({ type: 'drive-progress', recToken, pct: Math.floor((offset / blob.size) * 100) }).catch(() => {});
      continue;
    }
    if (res && res.status >= 400 && res.status < 500) throw await apiError(res, 'Uploading');

    // 5xx or network error: back off, ask where we are, carry on.
    if (++failures > 5) throw new Error('Uploading failed after several tries – check your connection and press Retry.');
    await wait(1000 * 2 ** failures);
    const status = await uploadedSoFar(session, blob.size).catch(() => ({ offset }));
    if (status.done) return status.done;
    offset = status.offset;
  }
}

// Uploads run one after another; each keeps its own copy of the file.
function startUpload(name, recToken) {
  const blob = lastBlob;
  pendingUploads++;
  uploadQueue = uploadQueue.then(() =>
    uploadToDrive(blob, name, recToken).then(
      (file) => {
        pendingUploads--;
        return toBackground({ type: 'drive-done', recToken, link: file.webViewLink, busy: pendingUploads > 0 });
      },
      (e) => {
        pendingUploads--;
        return toBackground({ type: 'drive-error', recToken, error: String(e?.message || e), busy: pendingUploads > 0 });
      }
    ).catch(() => {})
  );
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'store') return false;

  if (msg.type === 'play-offer') {
    play(msg.sdp).then(
      (sdp) => sendResponse({ ok: true, sdp }),
      (e) => sendResponse({ ok: false, error: String(e?.message || e) }),
    );
    return true;
  }

  switch (msg.type) {
    case 'play-stop':
      stopPlayer();
      break;
    case 'begin':
      stopPlayer();
      revokeLast();
      current = { token: msg.token, parts: [], mimeType: null, startedAt: Date.now() };
      break;
    case 'chunk':
      if (current?.token === msg.token) current.parts[msg.seq] = fromBase64(msg.data);
      break;
    case 'finish':
      // From the Meet tab when recording stops, or from the background if the tab vanished.
      stopPlayer();
      if (current?.token === msg.token) finish(msg.mimeType);
      break;
    case 'revoke':
      revokeLast(); // queued uploads keep their own reference
      break;
    case 'drive-upload':
      startUpload(msg.name, msg.recToken);
      break;
  }
  sendResponse({ ok: true });
  return false;
});

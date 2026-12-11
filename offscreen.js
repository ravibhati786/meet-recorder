// Meet Recorder – offscreen document: the chunk store.
// Collects the 1-second chunks sent from the Meet tab and builds the final
// file, so the recording survives even if the Meet tab closes.

let current = null; // { token, parts: Uint8Array[], mimeType }
let lastUrl = null;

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
}

function finish(mimeType) {
  const rec = current;
  current = null;
  const parts = rec.parts.filter(Boolean);
  const type = mimeType || rec.mimeType || 'video/webm';
  if (!parts.length) {
    chrome.runtime.sendMessage({ target: 'background', type: 'recording-error', token: rec.token, final: true, error: 'Nothing was recorded.' });
    return;
  }
  const blob = new Blob(parts, { type });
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
      current = { token: msg.token, parts: [], mimeType: null };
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
      revokeLast();
      break;
  }
  sendResponse({ ok: true });
  return false;
});

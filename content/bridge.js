// Meet Recorder – bridge (content script, isolated world).
// Passes recording chunks from the in-page recorder to the extension, in order.

(() => {
  if (window.__meetRecorderBridge) return;
  window.__meetRecorderBridge = true;

  let token = null;
  let queue = Promise.resolve();

  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.target !== 'bridge') return false;
    if (msg.type === 'arm') token = msg.token;
    sendResponse({ ok: true });
    return false;
  });

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== window || d?.channel !== 'meet-recorder' || d.dir !== 'to-bridge') return;
    if (!token || d.token !== token) return;

    // Call-audio playback setup: answered straight away, not queued behind chunks.
    if (d.type === 'play-offer') {
      const reply = (r) => window.postMessage({ channel: 'meet-recorder', dir: 'to-page', id: d.id, ...r }, location.origin);
      chrome.runtime
        .sendMessage({ target: 'store', type: 'play-offer', token, sdp: d.sdp })
        .then((r) => reply(r?.sdp ? { sdp: r.sdp } : { error: r?.error || 'no answer' }))
        .catch((err) => reply({ error: String(err?.message || err) }));
      return;
    }

    queue = queue.then(async () => {
      try {
        if (d.type === 'chunk') {
          await chrome.runtime.sendMessage({ target: 'store', type: 'chunk', token, seq: d.seq, data: toBase64(d.buf) });
        } else if (d.type === 'done') {
          await chrome.runtime.sendMessage({ target: 'store', type: 'finish', token, mimeType: d.mimeType });
        } else if (d.type === 'play-stop') {
          await chrome.runtime.sendMessage({ target: 'store', type: 'play-stop', token });
        } else if (d.type === 'mic-state') {
          await chrome.runtime.sendMessage({ target: 'background', type: 'mic-state', token, state: d.state });
        } else if (d.type === 'error') {
          await chrome.runtime.sendMessage({ target: 'background', type: 'recording-error', token, error: d.error });
        }
      } catch (err) {
        console.warn('[Meet Recorder]', err);
      }
    });
  });
})();

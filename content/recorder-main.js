// Meet Recorder – in-page recorder (injected into the Meet page on Start).
//
// - Captures the Meet tab (call video + everyone's audio) and your microphone.
// - Video: shows the call, and switches to your shared screen automatically
//   while you present (Meet hides your own presentation in its tab).
// - Sends the recording out in 1-second chunks to the extension, which
//   assembles the file, so the Meet tab doesn't hold the whole recording.

(() => {
  if (window.__meetRecorder) return;

  const CHANNEL = 'meet-recorder';
  const WIDTH = 1920;
  const HEIGHT = 1080;
  let session = null;

  function post(s, msg, transfer = []) {
    window.postMessage({ channel: CHANNEL, dir: 'to-bridge', token: s.token, ...msg }, location.origin, transfer);
  }

  function tabConstraint(streamId, extra = {}) {
    return { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId, ...extra } };
  }

  function pickMimeType() {
    const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }

  // ---------- video: call view <-> shared screen ----------

  function startCompositor(s, tabVideo) {
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const g = canvas.getContext('2d', { alpha: false });
    const generator = new MediaStreamTrackGenerator({ kind: 'video' });
    const writer = generator.writable.getWriter();
    s.generator = generator;

    // Draw each frame letterboxed onto a fixed 1920×1080 canvas, so the file
    // keeps one size and one clock whichever source is showing.
    s.draw = async (frame) => {
      try {
        const k = Math.min(WIDTH / frame.displayWidth, HEIGHT / frame.displayHeight);
        const w = frame.displayWidth * k;
        const h = frame.displayHeight * k;
        g.fillStyle = '#000';
        g.fillRect(0, 0, WIDTH, HEIGHT);
        g.drawImage(frame, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
      } finally {
        frame.close();
      }
      if (s.stopped) return;
      const out = new VideoFrame(canvas, { timestamp: Math.round(performance.now() * 1000) });
      try {
        await writer.write(out);
      } catch {
        out.close();
      }
    };

    pump(s, tabVideo, 'tab');
    return generator;
  }

  async function pump(s, track, name) {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    try {
      while (!s.stopped) {
        const { value: frame, done } = await reader.read();
        if (done) break;
        // Presenting ended (Meet stops its track): go back to the call view.
        if (name === 'tab' && s.active === 'screen' && s.display?.readyState === 'ended') s.active = 'tab';
        // Only the current screen track draws; an older one (replaced share) is skipped.
        const current = name === 'tab' ? s.active === 'tab' : s.active === 'screen' && s.display === track;
        if (current) await s.draw(frame);
        else frame.close();
      }
    } catch {}
    if (name === 'screen' && s.display === track) s.active = 'tab';
    reader.releaseLock();
  }

  function useDisplay(s, stream) {
    if (!s || s.stopped || !s.draw || !stream) return;
    const video = stream.getVideoTracks()[0];
    if (!video || video.readyState !== 'live' || video === s.display) return;
    s.display = video;
    s.active = 'screen';
    pump(s, video, 'screen');
    // Sound of a presented tab (e.g. a video): Meet sends it out but doesn't play it locally.
    for (const a of stream.getAudioTracks()) {
      try {
        s.ctx.createMediaStreamSource(new MediaStream([a])).connect(s.mixed);
      } catch {}
    }
  }

  // ---------- play the call back from outside this tab ----------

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

  // Ask the bridge (and through it the offscreen page) and wait for its reply.
  function ask(s, msg) {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        window.removeEventListener('message', onReply);
        reject(new Error('no answer from the extension'));
      }, 10000);
      function onReply(e) {
        const d = e.data;
        if (e.source !== window || d?.channel !== CHANNEL || d.dir !== 'to-page' || d.id !== id) return;
        clearTimeout(t);
        window.removeEventListener('message', onReply);
        if (d.error) reject(new Error(d.error));
        else resolve(d);
      }
      window.addEventListener('message', onReply);
      post(s, { ...msg, id });
    });
  }

  // A local WebRTC link carries the call audio to the offscreen page, which plays it.
  async function startPlayback(s, track) {
    const pc = new RTCPeerConnection();
    s.pc = pc;
    pc.addTrack(track, new MediaStream([track]));
    await pc.setLocalDescription(await pc.createOffer());
    await iceDone(pc);
    if (s.stopped) return;
    const { sdp } = await ask(s, { type: 'play-offer', sdp: pc.localDescription.sdp });
    if (s.stopped) return;
    await pc.setRemoteDescription({ type: 'answer', sdp });
  }

  // ---------- follow Meet's mute button ----------

  // Meet's mic button carries data-is-muted="true|false". Its label is
  // translated, but always ends with the shortcut "(ctrl + d)" / "(⌘ + d)",
  // which tells it apart from the camera button ("+ e").
  function findMicButton() {
    const label = (el) => `${el.getAttribute('aria-label') || ''} ${el.getAttribute('data-tooltip') || ''}`;
    const visible = [...document.querySelectorAll('[data-is-muted]')].filter((el) => el.getClientRects().length);
    return (
      visible.find((el) => /\+\s*d\s*\)/i.test(label(el))) ||
      visible.find((el) => /microphone|\bmic\b/i.test(label(el))) ||
      null
    );
  }

  // 'live' | 'muted' | 'unknown'. If the button can't be found we treat it
  // as muted: better to miss your voice than to record it against your wishes.
  function readMicState() {
    const button = findMicButton();
    if (!button) return 'unknown';
    return button.getAttribute('data-is-muted') === 'true' ? 'muted' : 'live';
  }

  function applyMicState(s) {
    if (!s.micGain || s.stopped) return;
    const state = readMicState();
    s.micGain.gain.setTargetAtTime(state === 'live' ? 1 : 0, s.ctx.currentTime, 0.01);
    if (state !== s.micState) {
      s.micState = state;
      post(s, { type: 'mic-state', state });
    }
  }

  function followMute(s) {
    const check = () => applyMicState(s);
    // Mutation observers fire even when the Meet tab is in the background.
    s.muteObserver = new MutationObserver(check);
    s.muteObserver.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-is-muted', 'aria-label'],
    });
    s.muteTimer = setInterval(check, 1000); // safety net
    check();
  }

  // ---------- start / stop ----------

  async function start({ streamId, token, mic }) {
    if (session) return { ok: false, error: 'Already recording.' };
    const s = { token, streams: [], stopped: false, seq: 0, chain: Promise.resolve(), active: 'tab' };
    session = s;

    try {
      const tabStream = await navigator.mediaDevices.getUserMedia({
        audio: tabConstraint(streamId),
        video: tabConstraint(streamId, { maxWidth: WIDTH, maxHeight: HEIGHT, maxFrameRate: 30 }),
      });
      s.streams.push(tabStream);

      // Audio: call audio + mic. Capturing mutes the tab, so the call is played
      // back to you from the extension's offscreen page. Never play it here:
      // anything this tab plays is captured again, which loops into a loud buzz
      // in the file and drowns out the call.
      s.ctx = new AudioContext();
      s.ctx.resume().catch(() => {});
      s.mixed = s.ctx.createMediaStreamDestination();
      const callTrack = tabStream.getAudioTracks()[0];
      if (callTrack) {
        s.ctx.createMediaStreamSource(tabStream).connect(s.mixed);
        startPlayback(s, callTrack).catch((e) =>
          post(s, { type: 'error', error: `You may not hear the call while recording (${e?.message || e}).` }),
        );
      }

      let micIncluded = false;
      let micError = null;
      if (mic) {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          s.streams.push(micStream);
          // Mic → mute gate → recording (never the speakers, so no echo).
          s.micGain = s.ctx.createGain();
          s.micGain.gain.value = 0; // silent until we've read Meet's mute state
          s.ctx.createMediaStreamSource(micStream).connect(s.micGain);
          s.micGain.connect(s.mixed);
          micIncluded = true;
        } catch (e) {
          micError =
            e?.name === 'NotAllowedError'
              ? 'Meet has no microphone permission – recording without your voice.'
              : `Microphone unavailable (${e?.message || e}) – recording without your voice.`;
        }
      }

      // Video.
      let video = [];
      let followsScreenShare = false;
      const tabVideo = tabStream.getVideoTracks()[0];
      if (tabVideo) {
        if ('MediaStreamTrackProcessor' in window && 'MediaStreamTrackGenerator' in window) {
          video = [startCompositor(s, tabVideo)];
          followsScreenShare = true;
          s.onDisplay = (e) => useDisplay(s, e.detail);
          window.addEventListener('meet-recorder:display', s.onDisplay);
          useDisplay(s, window.__meetRecorderDisplay); // already presenting
        } else {
          video = [tabVideo];
        }
      }

      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(new MediaStream([...video, ...s.mixed.stream.getAudioTracks()]), {
        mimeType,
        videoBitsPerSecond: 2_000_000,
        audioBitsPerSecond: 128_000,
      });
      s.recorder = recorder;

      recorder.ondataavailable = (e) => {
        if (!e.data || !e.data.size) return;
        const seq = s.seq++;
        s.chain = s.chain.then(async () => {
          const buf = await e.data.arrayBuffer();
          post(s, { type: 'chunk', seq, buf }, [buf]);
        });
      };
      recorder.onstop = () => {
        s.chain.then(() => {
          post(s, { type: 'done', count: s.seq, mimeType: recorder.mimeType || mimeType });
          cleanup(s);
        });
      };
      recorder.onerror = (e) => {
        post(s, { type: 'error', error: e?.error?.message || 'The recorder failed.' });
        stop();
      };

      // Capture ended (tab closing, navigation): save what we have.
      for (const t of tabStream.getTracks()) t.addEventListener('ended', stop);

      recorder.start(1000);
      if (s.micGain) followMute(s);
      return { ok: true, micIncluded, micError, followsScreenShare, micState: s.micState || null };
    } catch (e) {
      cleanup(s);
      return {
        ok: false,
        error: e?.name === 'NotAllowedError' ? 'Chrome did not allow capturing this tab.' : String(e?.message || e),
      };
    }
  }

  function stop() {
    const s = session;
    if (!s || s.stopped) return { ok: true };
    s.stopped = true;
    if (s.recorder && s.recorder.state !== 'inactive') s.recorder.stop();
    else cleanup(s);
    return { ok: true };
  }

  function cleanup(s) {
    s.stopped = true;
    // Only our own captures; Meet's screen-share stream is left alone.
    for (const stream of s.streams) for (const t of stream.getTracks()) t.stop();
    s.streams = [];
    if (s.generator) s.generator.stop();
    if (s.onDisplay) window.removeEventListener('meet-recorder:display', s.onDisplay);
    if (s.muteObserver) s.muteObserver.disconnect();
    if (s.muteTimer) clearInterval(s.muteTimer);
    if (s.ctx) s.ctx.close().catch(() => {});
    if (s.pc) {
      s.pc.close();
      post(s, { type: 'play-stop' });
    }
    if (session === s) session = null;
  }

  window.__meetRecorder = {
    start,
    stop,
    isRecording: () => !!session && !session.stopped,
  };
})();

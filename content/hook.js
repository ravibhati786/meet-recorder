// Meet Recorder – page hook (runs in the Meet page itself, at load).
// Notices when Meet starts a screen share so a running recording can switch
// to the shared screen. It only keeps a reference to the stream Meet already
// has; it records nothing on its own.
//
// Meet can start a share from two places:
// - the main Meet page;
// - its floating picture-in-picture window, which has its own Present button
//   and its own copy of getDisplayMedia.
// So both are wrapped. As a catch-all, any screen track Meet hands to the
// call connection is noticed too, wherever it was started.

(() => {
  if (window.__meetRecorderHooked) return;
  window.__meetRecorderHooked = true;

  const announce = (stream) => {
    try {
      window.__meetRecorderDisplay = stream;
      window.dispatchEvent(new CustomEvent('meet-recorder:display', { detail: stream }));
    } catch {}
  };

  function wrapDisplayMedia(win) {
    try {
      const proto = win.MediaDevices && win.MediaDevices.prototype;
      if (!proto || typeof proto.getDisplayMedia !== 'function' || proto.getDisplayMedia.__meetRecorder) return;
      const original = proto.getDisplayMedia;
      const wrapped = function (...args) {
        return original.apply(this, args).then((stream) => {
          announce(stream);
          return stream;
        });
      };
      wrapped.__meetRecorder = true;
      proto.getDisplayMedia = wrapped;
    } catch {}
  }

  wrapDisplayMedia(window);

  // Meet's floating window (Document Picture-in-Picture).
  const pip = window.documentPictureInPicture;
  if (pip) {
    pip.addEventListener('enter', (e) => wrapDisplayMedia(e.window));
    if (typeof pip.requestWindow === 'function') {
      const request = pip.requestWindow;
      pip.requestWindow = function (...args) {
        return request.apply(this, args).then((w) => {
          wrapDisplayMedia(w);
          return w;
        });
      };
    }
  }

  // Catch-all: a screen track sent into the call.
  const isScreen = (track) => {
    try {
      return !!track && track.kind === 'video' && track.readyState === 'live' && !!track.getSettings().displaySurface;
    } catch {
      return false;
    }
  };
  const seen = (track) => {
    if (isScreen(track) && window.__meetRecorderDisplay?.getVideoTracks?.()[0] !== track) announce(new MediaStream([track]));
  };
  const wrap = (proto, name, pick) => {
    const original = proto && proto[name];
    if (typeof original !== 'function') return;
    proto[name] = function (...args) {
      try {
        seen(pick(args));
      } catch {}
      return original.apply(this, args);
    };
  };
  if (window.RTCRtpSender) wrap(RTCRtpSender.prototype, 'replaceTrack', (a) => a[0]);
  if (window.RTCPeerConnection) {
    wrap(RTCPeerConnection.prototype, 'addTrack', (a) => a[0]);
    wrap(RTCPeerConnection.prototype, 'addTransceiver', (a) => (typeof a[0] === 'string' ? null : a[0]));
  }
})();

// Meet Recorder – page hook (runs in the Meet page itself, at load).
// Notices when Meet starts a screen share so a running recording can switch
// to the shared screen. It only keeps a reference to the stream Meet already
// has; it records nothing on its own.

(() => {
  if (window.__meetRecorderHooked) return;
  window.__meetRecorderHooked = true;

  const proto = window.MediaDevices && MediaDevices.prototype;
  if (!proto || typeof proto.getDisplayMedia !== 'function') return;

  const original = proto.getDisplayMedia;
  proto.getDisplayMedia = function (...args) {
    return original.apply(this, args).then((stream) => {
      try {
        window.__meetRecorderDisplay = stream;
        window.dispatchEvent(new CustomEvent('meet-recorder:display', { detail: stream }));
      } catch {}
      return stream;
    });
  };
})();

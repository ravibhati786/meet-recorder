// Meet Recorder – page hook (runs in the Meet page itself, at load).
// Notices when Meet starts a screen share so a running recording can switch
// to the shared screen. It only keeps a reference to the stream Meet already
// has; it records nothing on its own.
//
// Meet can start a share from two places:
// - the main Meet page;
// - its floating picture-in-picture window, which has its own Present button
//   and its own copy of getDisplayMedia.
// So both are wrapped. Nothing else of Meet's is touched.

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

  // Meet's floating window (Document Picture-in-Picture): wrap its own copy
  // when it opens. Only listens; Meet's functions are left as they are.
  window.documentPictureInPicture?.addEventListener('enter', (e) => wrapDisplayMedia(e.window));
})();

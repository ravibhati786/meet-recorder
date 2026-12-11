# Meet Recorder

An open-source Chrome extension that records Google Meet calls to a file on your computer.

![Popup: ready, countdown, recording, saved](docs/popup-light.png)

![Popup: no Meet call, mic muted, dark mode](docs/popup-more.png)

![Countdown over the Meet tab](docs/countdown-overlay.png)

- Records the Meet tab's **video** and **everyone's audio**, plus **your microphone**, mixed into one track.
- Saves a `.webm` file to `Downloads/Meet Recordings/`.
- No servers, no accounts and no Google API. Nothing leaves your machine.
- A 3-second countdown (in the popup and over the Meet tab) before recording starts; the popup can cancel it.
- **Follows Meet's mute button:** while you're muted in Meet, your mic is silent in the recording too.
  The popup shows whether your voice is being recorded.
- **Follows your screen share automatically:** while you present, the video switches to what you share,
  then switches back to the call view when you stop. There's nothing to choose.

> **Consent:** tell everyone in the call that you're recording. In many countries and states,
> recording people without their consent is illegal. Unlike Meet's built-in recording, this extension
> **does not** show other participants a banner.

## Install (developer mode)

1. Clone or download this folder.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `meet-recorder` folder.
4. Pin **Meet Recorder** to the toolbar.

Needs Chrome 116 or later (also works in other Chromium browsers that support offscreen documents).

## Use

1. Join a call at `meet.google.com/xxx-xxxx-xxx`.
2. Click the Meet Recorder icon and choose **Start recording**.
3. Present whenever you like: the recording picks up your shared screen by itself.
4. The toolbar icon shows a red **REC** badge while recording.
5. Click **Stop & save**. Recording also stops and saves on its own if you close the Meet tab.

Files are named like `meet-abc-defg-hij_2026-12-11_14-05.webm`.

After installing or updating the extension, **reload any open Meet tab** once, so the extension can notice
screen shares in it.

## How it works

```
popup ──tab capture id──▶ background ──injects──▶ Meet page
                                                  ├─ hook.js: notices when Meet starts a screen share
                                                  └─ recorder-main.js: tab + mic audio mix,
                                                     video = call view or your shared screen,
                                                     MediaRecorder → 1-second chunks
                                                          │ bridge.js (content script)
                                                          ▼
                          background ◀─file URL── offscreen.js: stores chunks, builds the file
                              │
                              ▼
                  Downloads/Meet Recordings/…webm
```

| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3; permissions: `tabCapture`, `offscreen`, `downloads`, `storage`, `activeTab`, `scripting` |
| `background.js` | Starts and stops the recorder in the Meet tab, keeps the state and badge, and saves the file |
| `content/hook.js` | Runs in Meet pages; keeps a reference to Meet's screen-share stream (records nothing itself) |
| `content/recorder-main.js` | The recorder, injected into the Meet tab on Start |
| `content/bridge.js` | Relays recording chunks from the page to the extension, in order |
| `offscreen.js` | Collects the chunks outside the Meet tab and builds the final file |
| `popup.*` | Start/stop UI with a timer |

Why the recorder runs inside the Meet page: while you present, Meet replaces your own view of the call with
a "Picture-in-picture is open because you're screen sharing" placeholder, so a recording of the Meet tab alone
would show that placeholder. Inside the page, the recorder can use the same screen stream Meet sends to the
others. Your microphone uses the permission Meet already has, so there's no extra prompt.

Mute: the recorder watches Meet's microphone button (its `data-is-muted` attribute; the button is told apart
from the camera button by its `+ d` shortcut in the label, which works in every language). While muted, the
mic is faded to silence in the recording. If the button can't be found (for example, if Meet changes its page),
your mic is treated as muted and the popup says so.

Capturing a tab mutes it in Chrome, so the recorder plays the call audio back so you can still hear the call.
It plays it from the extension's offscreen page (sent there over a local WebRTC link), never from the Meet tab:
anything the Meet tab plays is captured again, and that loop turned the recording into a loud buzz and drowned
out the call (fixed in 0.2.1).
Your mic goes only into the recording, never to your speakers, so there's no echo.

## Known limitations

- **Memory:** the finished recording is held in memory (in the extension, not the Meet tab) until it's saved.
  It uses about 900 MB per hour.
- If you were already presenting before pressing Start, the screen share is picked up only if the Meet tab
  was loaded after the extension was installed.
- **Seeking:** files written by `MediaRecorder` have no duration in their header, so some players can't seek.
  To fix it or convert to MP4:
  ```bash
  ffmpeg -i input.webm -c copy fixed.webm
  ffmpeg -i input.webm -c:v libx264 -c:a aac output.mp4
  ```
- When you're not presenting, it records what the Meet tab shows. If you switch Meet's layout, the recording switches too.
- The Meet tab must stay open. Moving it to another window is fine.

## Roadmap

- [ ] Write chunks to disk (IndexedDB / File System Access) so long meetings use little memory and survive crashes
- [ ] Save Meet's live captions as a transcript (`.vtt` / `.txt`)
- [ ] Local transcription with whisper.cpp, and optional AI summaries
- [ ] Show the other people's video in a corner while you present
- [ ] Optional chat message announcing the recording to everyone in the call
- [ ] Built-in MP4 export
- [ ] Bot mode (headless Chrome joins the call), as a separate package

## Development

There is no build step: edit the files, then click the reload icon on the extension's card in `chrome://extensions`.
To debug the recorder, use the Meet tab's DevTools console (it logs as `[Meet Recorder]`). The chunk store is at
`chrome://extensions` → Meet Recorder → **Inspect views: offscreen.html** while it's open.
Icons are generated by `python3 scripts/make_icons.py`.

## License

MIT © 2026 Ravi Kumar. See [LICENSE](LICENSE).

## Privacy

Nothing leaves your computer. See [PRIVACY.md](PRIVACY.md).

## Author

Made by **Ravi Kumar** ([@ravibhati786](https://github.com/ravibhati786)).

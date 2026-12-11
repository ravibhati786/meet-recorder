# Chrome Web Store listing – Meet Recorder 0.3.0

Copy each block into the matching field in the developer console
(https://chrome.google.com/webstore/devconsole → New item → upload `dist/meet-recorder-0.3.0.zip`).

## Package

- File to upload: `dist/meet-recorder-0.3.0.zip` (15 files, extension only)
- Rebuild after changes: `bash store/build.sh`

## Store listing tab

**Title** (from the manifest): Meet Recorder

**Summary** (from the manifest, 115 / 132 characters):
> Record Google Meet calls (tab video + everyone's audio + your microphone) to a local file. Open source, no servers.

**Description:**

```
Record your Google Meet calls to a video file on your own computer – no servers, no account, nothing uploaded.

WHAT IT RECORDS
• The call's video and everyone's audio
• Your microphone, mixed into the same track (optional)
• Your shared screen, automatically, while you present

HOW IT WORKS
1. Join a call on meet.google.com
2. Click the Meet Recorder button and press Start recording
3. A 3-second countdown appears (you can cancel it)
4. Press Stop & save – the file goes to Downloads/Meet Recordings

PRIVATE BY DESIGN
• Everything happens inside your browser. Nothing is sent anywhere.
• No account, no tracking, no analytics.
• Follows Meet's mute button: while you're muted, your mic isn't recorded either.
• Open source: https://github.com/ravibhati786/meet-recorder

GOOD TO KNOW
• You still hear the call normally while it's being recorded.
• Recordings are saved as .webm (plays in Chrome, VLC and most players). About 900 MB per hour.
• Works in Chrome 116 or later.

Please tell everyone in the call that you're recording – in many places it's required by law.
```

**Category:** Tools (or Workplace / Productivity if offered)

**Language:** English

**Graphics** (all in `store/`):

| Field | File | Size |
|---|---|---|
| Store icon | `store/icon-128.png` | 128×128 |
| Screenshot 1 | `store/screenshot-1.png` | 1280×800 |
| Screenshot 2 | `store/screenshot-2.png` | 1280×800 |
| Screenshot 3 | `store/screenshot-3.png` | 1280×800 |
| Screenshot 4 | `store/screenshot-4.png` | 1280×800 |
| Small promo tile | `store/promo-small-440x280.png` | 440×280 |
| Marquee (optional) | `store/promo-marquee-1400x560.png` | 1400×560 |

**Official URL:** none. **Homepage URL:** https://github.com/ravibhati786/meet-recorder
**Support URL:** https://github.com/ravibhati786/meet-recorder/issues

## Privacy practices tab

**Single purpose:**
> Record the Google Meet call in the current tab to a video file saved on the user's computer.

**Permission justifications:**

| Permission | Justification |
|---|---|
| tabCapture | Records the picture and sound of the Google Meet tab the user chooses to record. |
| offscreen | An offscreen document assembles the recording into a file, and plays the call audio back to the user while the Meet tab is captured (Chrome mutes a captured tab). |
| downloads | Saves the finished recording to the user's Downloads folder. |
| storage | Remembers the microphone setting and the state of the recording in progress. |
| activeTab | Lets the extension act on the Meet tab when the user clicks its toolbar button to start recording. |
| scripting | Starts the recorder inside the Meet tab when the user presses Start recording (needed to follow Meet's mute button and screen sharing). |
| Host permission: https://meet.google.com/* | The extension only works on Google Meet; it needs access there to record the call and to notice when the user starts presenting. |

**Remote code:** No, I am not using remote code. (All code is in the package.)

**Data usage** – what user data does the extension collect? Tick **none**:
- The recording is saved only to the user's own computer and is never collected or transmitted, so no data
  type is "collected" in the Web Store's sense.
- Tick all three certifications: not sold to third parties; not used for unrelated purposes; not used for
  creditworthiness or lending.

**Privacy policy URL:** https://github.com/ravibhati786/meet-recorder/blob/main/PRIVACY.md

## Distribution tab

- **Visibility:** Unlisted (only people with the link) to start, or Public.
- **Regions:** All regions.
- **Pricing:** Free.

## Account (done once)

- Trader declaration: non-trader (free, personal, open-source project).
- Developer contact email must be verified before submitting.

## Review notes (optional field "Notes for the reviewer")

```
To test: join any Google Meet call (e.g. start a new meeting at meet.google.com), click the
Meet Recorder toolbar button and press "Start recording". After a 3-second countdown it records
the tab. Press "Stop & save" – a .webm file is saved to Downloads/Meet Recordings. No account or
server is involved; nothing is transmitted.
```

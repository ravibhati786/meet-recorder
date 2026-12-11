# Chrome Web Store listing – Meet Recorder 0.4.0

> 0.4.0 adds optional Google Drive upload. Changed since 0.3.0: summary, description, the `identity`
> permission, data usage and the privacy policy. Before uploading, the OAuth client ID must be in
> manifest.json (`bash store/build.sh` refuses to build without it).

Copy each block into the matching field in the developer console
(https://chrome.google.com/webstore/devconsole → Meet Recorder → Package → Upload new package →
`dist/meet-recorder-0.4.0.zip`).

## Package

- File to upload: `dist/meet-recorder-0.4.0.zip` (extension only, no `key` field)
- Rebuild after changes: `bash store/build.sh`

## Store listing tab

**Title** (from the manifest): Meet Recorder

**Summary** (from the manifest, 127 / 132 characters):
> Record Google Meet calls (video, everyone's audio, your mic) to a local file, and optionally to your Google Drive. Open source.

**Description:**

```
Record your Google Meet calls to a video file on your own computer – and, if you like, to your own Google Drive.

WHAT IT RECORDS
• The call's video and everyone's audio
• Your microphone, mixed into the same track (optional)
• Your shared screen, automatically, while you present

HOW IT WORKS
1. Join a call on meet.google.com
2. Click the Meet Recorder button and press Start recording
3. A 3-second countdown appears (you can cancel it)
4. Press Stop & save – the file goes to Downloads/Meet Recordings

SAVE TO GOOGLE DRIVE (optional)
• Turn on "Save to Google Drive" once and every recording is also uploaded to a Meet Recordings folder in your Drive.
• Meet Recorder can only see the files it creates – never the rest of your Drive.

PRIVATE BY DESIGN
• Everything happens inside your browser. The developer has no server and never receives your recordings.
• Recordings go only to your computer, and to your own Google Drive if you turn that on.
• No tracking, no analytics.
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

**Graphics** (all in `store/`; screenshots and marquee are rebuilt with `python3 store/screens/make.py`).
For 0.4.0, delete the 4 old screenshots in the dashboard and upload all 5 plus the new marquee:

| Field | File | Size |
|---|---|---|
| Store icon | `store/icon-128.png` | 128×128 |
| Screenshot 1 | `store/screenshot-1.png` | 1280×800 |
| Screenshot 2 | `store/screenshot-2.png` | 1280×800 |
| Screenshot 3 | `store/screenshot-3.png` | 1280×800 |
| Screenshot 4 | `store/screenshot-4.png` | 1280×800 |
| Screenshot 5 | `store/screenshot-5.png` | 1280×800 |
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
| identity | Only when the user turns on "Save to Google Drive": signs in with Google (drive.file scope only) to upload the user's own recordings to their own Drive. |
| Host permission: https://meet.google.com/* | The extension only works on Google Meet; it needs access there to record the call and to notice when the user starts presenting. |

**Remote code:** No, I am not using remote code. (All code is in the package.)

**Data usage** – what user data does the extension collect? Tick **Website content** (decide before
submitting – see note):
- Note: with Google Drive upload on, the recording (video and sound of the Meet tab) leaves the device, going
  straight to the user's own Google Drive through Google's API. The developer never receives it. Declaring
  "Website content" is the safe reading of the form. 0.3.0 declared none, because nothing left the device then.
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

## Access → Test instructions

Leave the username and password fields **empty** (the extension has no login of its own; reviewers use
their own Google account). The additional instructions box allows **500 characters**; paste this (448):

```
No login needed. 1) Start a meeting at meet.google.com. 2) Click Meet Recorder, press Start recording; after a 3s countdown it records (REC badge). Mute/present in Meet to see the popup follow. 3) Press Stop & save: a .webm is saved to Downloads/Meet Recordings. Optional Drive: turn on "Save to Google Drive", allow access (drive.file only), record again; it uploads to My Drive/Meet Recordings with an Open link. Nothing is sent to the developer.
```

Longer version, for "Notes for the reviewer" or if Google asks for more detail:

```
No account or credentials are needed – the extension has no login and no server.

To test recording:
1. Sign in to any Google account and start a meeting at https://meet.google.com (New meeting → Start an instant meeting). Allow camera/microphone when Meet asks.
2. Click the Meet Recorder toolbar button and press "Start recording". A 3-second countdown appears over the call, then recording starts (red REC badge on the icon).
3. Optional: mute/unmute in Meet – the popup shows whether your microphone is being recorded. Optional: present your screen – the recording switches to the shared screen automatically.
4. Open the popup and press "Stop & save". A .webm file is saved to Downloads/Meet Recordings.

To test Google Drive upload (optional feature, off by default):
5. In the popup, turn on "Save to Google Drive". Google's consent screen asks to allow Meet Recorder to "see, edit, create and delete only the specific Google Drive files you use with this app" (drive.file scope). Click Allow; the popup then shows the connected account.
6. Record and stop again. The popup shows "Uploading to Google Drive…", then "Saved to Google Drive" with an Open link. The file is in My Drive → Meet Recordings (folder created by the extension).
7. Turning the switch off stops uploads. Access can be removed at https://myaccount.google.com/permissions.

The extension only runs on meet.google.com. Recordings go only to the user's computer and, if turned on, straight from the browser to the user's own Google Drive via the Google Drive API. Nothing is sent to the developer.
```

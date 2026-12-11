# Meet Recorder – Privacy Policy

_Last updated: 11 December 2026_

Meet Recorder is a Chrome extension that records a Google Meet call to a file on your own computer.

## What it records

When you press **Start recording**, and only then, it records:

- the Meet tab's picture and sound (everyone in the call), and your shared screen while you present;
- your microphone, if "Include my microphone" is on and you are not muted in Meet.

Recording stops when you press **Stop & save**, close the Meet tab or leave the call.

## Where it goes

The recording is built inside your browser and saved as a `.webm` file in your Downloads folder
(`Downloads/Meet Recordings/`). That's the only place it goes.

- No data is sent to the developer or to any server. The extension has no server.
- No analytics, tracking, advertising or third-party code.
- No account or sign-in.
- Nothing is sold or shared.

The extension stores only two small settings in Chrome's own storage: whether to include your microphone,
and the state of a recording in progress (for example, when it started). These never leave your browser.

## Permissions and why they are needed

| Permission | Why |
|---|---|
| `tabCapture` | To record the Meet tab's picture and sound |
| `offscreen` | To build the file outside the Meet tab, and play the call back to you while the tab is being recorded |
| `downloads` | To save the finished recording to your Downloads folder |
| `storage` | To remember your microphone setting and the current recording |
| `activeTab`, `scripting` | To start the recorder in the Meet tab you're in when you press Start |
| Access to `meet.google.com` | The extension only works on Google Meet, and runs nowhere else |

## Recording other people

You are responsible for telling everyone in the call that you are recording. In many places this is
required by law.

## Open source

The full source code is public: https://github.com/ravibhati786/meet-recorder

## Contact

Questions: open an issue at https://github.com/ravibhati786/meet-recorder/issues

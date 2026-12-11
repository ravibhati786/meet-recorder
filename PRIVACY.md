# Meet Recorder – Privacy Policy

_Last updated: 11 December 2026 (version 0.4.0: optional Google Drive upload)_

Meet Recorder is a Chrome extension that records a Google Meet call to a file on your own computer and,
if you turn it on, also to your own Google Drive.

## What it records

When you press **Start recording**, and only then, it records:

- the Meet tab's picture and sound (everyone in the call), and your shared screen while you present;
- your microphone, if "Include my microphone" is on and you are not muted in Meet.

Recording stops when you press **Stop & save**, close the Meet tab or leave the call.

## Where it goes

The recording is built inside your browser and saved as a `.webm` file in your Downloads folder
(`Downloads/Meet Recordings/`).

If you turn on **Save to Google Drive**, the same file is also uploaded, straight from your browser to
Google, into a folder called **Meet Recordings** in your own Google Drive. Nothing else goes anywhere.

- No data is sent to the developer or to any server of the developer's. The extension has no server.
- No analytics, tracking, advertising or third-party code.
- Nothing is sold or shared.

The extension stores only a few small settings in Chrome's own storage: whether to include your microphone,
whether Google Drive upload is on (and the Google account's email, to show it in the popup), and the state
of a recording in progress. These never leave your browser.

## Google Drive and your Google data

Google Drive upload is off until you turn it on. When you do, Google asks you to allow Meet Recorder to
access **only the files it creates** in your Drive (the `drive.file` permission). Meet Recorder cannot see,
open or change any other file in your Drive.

- It uses this access only to create the **Meet Recordings** folder and upload your recordings into it.
- The sign-in token is managed by Chrome and used only for these uploads. It is never sent to the developer.
- Turn the switch off to stop uploading. To remove the permission completely, go to
  https://myaccount.google.com/permissions and remove Meet Recorder.

Meet Recorder's use and transfer of information received from Google APIs adheres to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements.

## Permissions and why they are needed

| Permission | Why |
|---|---|
| `tabCapture` | To record the Meet tab's picture and sound |
| `offscreen` | To build the file outside the Meet tab, and play the call back to you while the tab is being recorded |
| `downloads` | To save the finished recording to your Downloads folder |
| `storage` | To remember your microphone setting and the current recording |
| `activeTab`, `scripting` | To start the recorder in the Meet tab you're in when you press Start |
| `identity` | Only if you turn on Google Drive upload: to sign in to Google and get permission to upload |
| Access to `meet.google.com` | The extension only works on Google Meet, and runs nowhere else |

## Recording other people

You are responsible for telling everyone in the call that you are recording. In many places this is
required by law.

## Open source

The full source code is public: https://github.com/ravibhati786/meet-recorder

## Contact

Questions: open an issue at https://github.com/ravibhati786/meet-recorder/issues

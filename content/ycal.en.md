---
title: "yCal"
hideOriginalNote: true
---

yCal is a calendar for the Mac that can sign in to several Google accounts at once and show them on top of each other in one view. It can also record your meetings, turn the audio into text on your own computer, hand the text to your own Claude for a summary, and keep track of what each meeting was for.

{{< actions "Download the latest version" "https://github.com/yehzu/ycal/releases/latest" "Source (GitHub)" "https://github.com/yehzu/ycal" >}}

![The week view in yCal, with a work and a home account in one view (made-up data)](/images/ycal-week.png)

## Why I built it

One calendar for home, one for work. During the workday I don't want to keep seeing my personal plans, but when I need to schedule something I have to look at both, or things collide. None of the tools out there felt right to me, so I built this one.

Later I had it record meetings and write summaries as well. The notes kept piling up, every meeting came with a list of action items, and a lot of it was noise to me. AI didn't know why I was in that meeting, so it wrote down everything. So I added "intents": what is this meeting for?

## What it does well

- **Two calendars in one view.** Each account and each calendar can be hidden on its own, and turned back on when you need to find a slot.
- **The same meeting shows up once.** Events with the same title and start time are merged into one; click it to see which calendars it came from.
- **Meetings can be recorded, transcribed and summarized.** Automatic recording is off until you turn it on. Once on, it follows the event's scheduled times by default and records any meeting with a video link, even if you haven't joined yet.
- **Intents are drawn as a mind map.** You can drag them, split them and merge them. The timeline below lets you scrub back to see how an intent became what it is now. Each intent can have a goal and a description, and AI reads those when it writes the summary.
- **AI can read it too.** There is a set of commands: `ycal today` lists today's events, `ycal note` gets the notes of a meeting. The output is JSON, or Markdown if you ask for it.

![The intent mind map and its timeline (made-up data)](/images/ycal-intents.png)

### Where recordings go

- **Audio and transcripts are saved on your Mac first.** Speech is turned into text by whisper.cpp, running on your own computer.
- **The transcript is sent to Claude for the summary.** It uses the Claude Code on your computer. Without it you get neither a transcript nor a summary, only the audio.
- **By default the audio, the transcript and the summary are uploaded to your own Google Drive.** They go into a hidden folder only yCal uses, so your other Macs can read them. You can turn off the audio upload in Settings → Recording. There is no switch for the transcript and the summary.
- **Google Meet's own recordings are used as well.** Once the recording tools and Claude Code are installed, if you didn't record a meeting with yCal but its event has a Meet recording attached, yCal downloads it by default to make the notes, then deletes the downloaded video and audio. You can turn this off.

Before you record, please tell the people you are meeting with.

## Install

The calendar requires macOS 11 or later; recording requires macOS 13 or later. There are installers for both Apple silicon and Intel.

1. **Download.** On the [download page](https://github.com/yehzu/ycal/releases/latest), pick the `.dmg` with `arm64` in its name for Apple silicon, or the one without it for Intel. Open it and drag yCal into Applications.
2. **Let macOS allow it.** The app is not signed with an Apple Developer ID, so macOS blocks it if you open it right away. Open Terminal, paste this line and press Enter:

   ```bash
   xattr -cr /Applications/yCal.app
   ```

   This removes the download mark macOS put on this app. Later updates are done inside yCal with "Install & restart", and you won't need this step again.
3. **Sign in to Google.** Click "Sign in with Google". Google will warn that the app isn't verified; click "Advanced" to continue. It asks to read your calendars, and also to read your Google Drive; your Drive files are only read to download Meet recordings. It also asks to store yCal's own data in your Drive, in the hidden folder mentioned above. To add a second account, click the "+" at the top right.
4. **To record, install the recording tools.** Install [Homebrew](https://brew.sh/) first, then click "Install missing dependencies" in Settings → Recording. It installs ffmpeg, whisper-cpp and a speech model of about 1.5 GB. macOS will ask for the Screen Recording and Microphone permissions. For transcripts and summaries you also need Claude Code, installed and signed in.

The commands for AI are not part of the installer; they are installed from the source. See the [README](https://github.com/yehzu/ycal#cli-llm-friendly).

## Known limitations

yCal is built around my own habits, and its interface is mostly in English.

- It only works with Google Calendar.
- By default it can only read. Once you switch it on in Settings and sign in again, you can reply to invites, create single events, and change the title, time and guests of events you organize. Deleting events, all-day events and creating repeating ones still happen in Google Calendar.
- It notifies you 5 minutes before an event starts. The lead time is fixed, and yCal has to be running.
- It uses your computer's time zone only.
- You can switch automatic recording to follow the call itself; that only recognizes Google Meet for now.

## More

- How it was made: "[yCal: It Started With Two Calendars](/en/posts/2026-12-31-14/)"
- If something goes wrong, tell me on [GitHub Issues](https://github.com/yehzu/ycal/issues). Please don't paste meeting content or other people's names into a report.

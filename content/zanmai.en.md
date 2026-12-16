---
title: "Zanmai (三昧輸入法)"
hideOriginalNote: true
---

Zanmai is an input method for macOS. Boshiamy (嘸蝦米) codes, Zhuyin (注音) and English are all typed directly in one input method, with no switching. After each segment it decides which of the three you meant; when it guesses wrong, a quick tap of Shift flips the segment to the next reading, and nothing has to be deleted and retyped.

{{< actions "Download the beta, v0.1.0" "https://github.com/yehzu/zanmai/releases/tag/v0.1.0" "Source (GitHub)" "https://github.com/yehzu/zanmai" >}}

{{< video src="/videos/zanmai-demo.mp4" poster="/images/zanmai-demo-poster.jpg" >}}

## Why I built it

I type Chinese with Boshiamy. The main reason is that the official Boshiamy input method, on Google Docs, sometimes doesn't show its candidate window.

Another is the Zhuyin lookup. For characters I don't know how to decompose, I use the official version's Zhuyin lookup, but it sometimes breaks and types out the literal string "bopomofo：" instead.

And one more is a habit I'm strict about: there has to be a space between Chinese and English. Pressing it myself every time is annoying.

## What it does well

Once you switch to Zanmai you don't switch again. Boshiamy is still code plus Space, Zhuyin is typed directly, English is typed directly.

| You type | You get | Read as |
|---|---|---|
| `su3` | 你 | Zhuyin (ㄋㄧˇ) |
| `hello` Space | hello | English |
| `hello` Space, right after 我 | 我 hello | English; a space is put between Chinese and English |

- **Boshiamy is no slower.** Code plus Space gives the character; adding Zhuyin and English costs no extra keystroke.
- **A wrong guess is one key away from fixed.** A quick tap of Shift turns the last segment into the other reading.
- **Zhuyin looks at what came before.** It reads the characters before the cursor: after 現, typing ㄕˊ gives 實, not 時.
- **It adds the space between Chinese and English for you.**
- **No networking.** There is no networking code; decisions are table lookups in memory. It does not record the text you type. The one exception is the flip record, `corrections.json`: once you have flipped the same segment at least twice, the keys of that segment and the reading you wanted are saved. In password fields (while the system's secure input is on) it stays out of the way entirely. Each claim comes with a pointer to the code you can check: [PRIVACY](https://github.com/yehzu/zanmai/blob/main/docs/PRIVACY.md) (Chinese).

## Install

Requires macOS 14 or later, on Apple silicon or Intel. The whole thing takes about five minutes.

1. **Download the installer and let macOS allow it.** The installer is not signed with an Apple Developer ID, so macOS blocks it the first time you double-click it. This is expected. Click "Done" in the warning, open System Settings → Privacy & Security, scroll down to Security, click "Open Anyway", and enter your login password. This allows only this one file.
2. **Install.** Click Continue → Install.
3. **Add Zanmai to your input sources yourself.** macOS requires you to do this by hand; the installer can't: System Settings → Keyboard → Input Sources → Edit… → + → Chinese, Traditional → 三昧 → Add.
4. **Import your own Boshiamy code table.** Zanmai does not include the Boshiamy table. You need a `.cin` table (UTF-8) that you have obtained lawfully yourself. Switch to Zanmai, click the input menu icon in the menu bar and choose "選擇 .cin 檔匯入⋯" (import a .cin file). Without a table, Zhuyin and English still work.

Full steps, uninstalling and common problems: [install guide](https://github.com/yehzu/zanmai/blob/main/docs/安裝.md) (Chinese).

## Known limitations

This is a beta. It is usable for daily typing, but there are known cases where it guesses wrong; most of them can be flipped back with a quick tap of Shift.

- Short words in English sentences (do, pr, api and the like) are still sometimes read as Boshiamy.
- Zhuyin still picks the wrong homophone at times: it looks at word frequency and at most three characters before the cursor, not the meaning of the whole sentence.
- The Intel build has only been confirmed to compile; it has not been tested on real hardware.
- Wildcard codes, code lookup, homophone lookup and Traditional/Simplified conversion are not done yet.

The full list: [known limitations](https://github.com/yehzu/zanmai/blob/main/docs/已知限制.md) (Chinese).

## More

- How it was made: "[Zanmai: An Input Method With No Switching — I Wrote No Spec, I Chose](/en/posts/2026-12-16-12/)"
- If you find it guessing wrong, tell me on [GitHub Issues](https://github.com/yehzu/zanmai/issues). Please don't paste your code table or private typing into a report.

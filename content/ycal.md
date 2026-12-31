---
title: "yCal"
---

yCal 是 Mac 上的行事曆，可以同時登入好幾個 Google 帳號，疊在同一張上面看。它也可以把會議錄下來，在你的電腦上轉成文字，再交給你自己的 Claude 寫摘要，並記下這場會議是為了哪一件事開的。

{{< actions "下載最新版" "https://github.com/yehzu/ycal/releases/latest" "原始碼（GitHub）" "https://github.com/yehzu/ycal" >}}

![yCal 的週檢視，工作與個人兩個帳號的行程疊在一起（畫面裡是假資料）](/images/ycal-week.png)

## 為什麼做

家裡一份行事曆，公司一份行事曆。上班的時候，我不想一直看到個人的行程，可是要安排事情的時候，又得兩邊一起看，才不會撞在一起。市面上的工具我都用不順手，所以就自己做。

後來我讓它順便把會議錄下來寫摘要。筆記越積越多，每場會議都附上一串待辦，很多對我來說是雜訊。AI 不知道我為什麼去開那場會，只好什麼都記。所以我又加了「意圖」：這場會議，是為了哪一件事開的。

## 好用在哪

- **兩份行事曆疊著看。** 每個帳號、每份行事曆都可以單獨收起來，要排時間再打開。
- **同一場會議只出現一次。** 標題和開始時間一樣的行程會併成一個，點開看得到它來自哪幾份行事曆。
- **會議可以錄音、轉文字、寫摘要。** 自動錄音預設是關的，要自己打開。打開後預設照行程的時間錄，有視訊連結的會議都會錄，你還沒進會議也一樣。
- **意圖畫成一張心智圖。** 可以拖、可以分岔、可以合併，下面有時間軸，可以往回拉，看它是怎麼變成現在這樣的。每個意圖可以寫目標和說明，AI 寫摘要時會讀。
- **AI 也讀得到。** 有一套指令，`ycal today` 列出今天的行程，`ycal note` 拿到某一場會議的筆記，輸出是 JSON，也可以換成 Markdown。

![意圖的心智圖與時間軸（畫面裡是假資料）](/images/ycal-intents.png)

### 錄音會放到哪裡

- **錄音和逐字稿先存在你的 Mac。** 語音轉文字用 whisper.cpp，在自己的電腦上跑。
- **逐字稿會送給 Claude 寫摘要。** 用的是你電腦上的 Claude Code。沒有裝的話，逐字稿和摘要都不會有，只會留下錄音檔。
- **錄音檔、逐字稿和摘要預設會上傳到你自己的 Google Drive。** 放在 yCal 專用的隱藏資料夾，讓你其他的 Mac 也看得到。錄音檔可以在「Settings → Recording」關掉不傳；逐字稿和摘要沒有開關。
- **Google Meet 自己的錄影也會用到。** 裝好錄音工具和 Claude Code 之後，你沒有用 yCal 錄、但行程上附了 Meet 錄影的會議，它預設會下載來做筆記，做完就刪掉下載的影片和聲音。這個可以關。

錄音前，請先跟一起開會的人說。

## 怎麼裝

行事曆需要 macOS 11 或更新的版本，錄音需要 macOS 13 或更新的版本。Apple 晶片與 Intel 都有安裝檔。

1. **下載。** 在[下載頁](https://github.com/yehzu/ycal/releases/latest)，Apple 晶片選檔名有 `arm64` 的 `.dmg`，Intel 選沒有的那一個。打開後把 yCal 拖進「應用程式」。
2. **讓 macOS 放行。** 安裝檔沒有 Apple 的開發者簽章，直接打開會被 macOS 擋下來。打開「終端機」，貼上這一行，按 Enter：

   ```bash
   xattr -cr /Applications/yCal.app
   ```

   這會拿掉 macOS 對這個 app 的下載標記。之後的更新在 yCal 裡按「Install & restart」就好，不用再做一次。
3. **登入 Google。** 按「Sign in with Google」。Google 會提醒這個 app 沒有經過驗證，要按「進階」才能繼續。它會要求讀你的行事曆，也會要求讀你的 Google Drive；讀 Drive 只用來下載 Meet 的錄影。另外會要求在 Drive 存放 yCal 自己的資料，就是前面說的隱藏資料夾。要加第二個帳號，按右上角的「+」。
4. **要錄音的話，再裝錄音的工具。** 先裝好 [Homebrew](https://brew.sh/)，到「Settings → Recording」按「Install missing dependencies」，它會裝 ffmpeg、whisper-cpp 和大約 1.5 GB 的語音模型。macOS 會要「螢幕錄製」和「麥克風」的權限。要有逐字稿和摘要，還要裝 Claude Code 並登入。

AI 用的那套指令不在安裝檔裡，要從原始碼裝，見 [README](https://github.com/yehzu/ycal#cli-llm-friendly)。

## 已知限制

yCal 是照我自己的習慣做的，介面以英文為主。

- 只支援 Google 日曆。
- 預設只能看，不能改。打開設定、重新登入之後，可以回覆邀請、新增單次的行程，也可以改自己主辦的行程的標題、時間和來賓。刪除、整天的行程、新增重複的行程，要回 Google 日曆做。
- 行程開始前 5 分鐘會跳通知，時間不能改，yCal 要開著才有。
- 時區只看電腦的設定。
- 自動錄音可以改成跟著會議開始和結束，這種目前只認得 Google Meet。

## 更多

- 它怎麼做出來的：〈[yCal：從兩份行事曆開始](/posts/2026-12-31-14/)〉
- 遇到問題，歡迎到 [GitHub Issues](https://github.com/yehzu/ycal/issues) 跟我說。回報時請不要貼上會議內容或別人的名字。

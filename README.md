# 學生晤談助理｜AI 帶做教學包

用自己的 LINE 官方帳號收學生預約，讓 Google 日曆決定哪些時段還有空。這份教學包包含可部署的程式、圖文選單、設定範例和測試。上線後以規則運作，無需購買 AI API。

[直接下載完整教學包 ZIP](https://raw.githubusercontent.com/kmsming-prog/student-meeting-assistant/main/downloads/student-meeting-assistant-teaching-kit.zip) · [給 AI 的開工指令](START_HERE_AI.md)

可把這個 GitHub 頁面交給你的 AI，請它先讀開工指令，再依你的進度帶你部署。如果 AI 可以讀取本機檔案，也可把解壓縮後的資料夾直接交給它。

## 從這裡開始

1. 下載並解壓縮教學包。把整個資料夾交給可讀檔案的 AI；若它可以使用終端機，也能代跑測試和有權限的設定步驟。
2. 貼上 [給 AI 的開工指令](START_HERE_AI.md)。AI 會先問你開放給誰、哪些時間可約，以及要從哪個進度接手。
3. 自己登入 LINE、Google 和 Cloudflare，在各平台介面完成授權與填入憑證。從測試日曆和少數測試帳號開始。
4. 試過姓名登記、預約、取消和撞期改期後，再切到你選定的正式日曆。

也可照 [逐步部署手冊](docs/deployment.md) 自己操作，最後對照 [驗收表](docs/acceptance.md)。

## 學生怎麼用

![LINE 圖文選單，左側是預約／取消晤談，右側是登記姓名](assets/booking-menu.png)

學生加入官方帳號，登記姓名後選空檔。系統在確認預約時重查 Google 日曆，再寫入活動。收到改期通知後，從原通知或主選單選新時段，都會更新原晤談。若時間都不適合，可以請老師協助。

預設為台灣時間、每次 30 分鐘、明天起可約 14 天。系統檢查未來 45 天的撞期，從原晤談前 7 天起通知。每週開放時間可讓 AI 依你的規則調整。

## 準備的帳號與費用

- **LINE 官方帳號。** 台灣輕用量方案月費 0 元，每月 200 則計費訊息。預約卡和翻頁的即時回覆不計入，系統主動發送的確認及撞期通知會計入。學生和老師若都收到一次推播，合計占兩則。這份程式預設每月最多嘗試 180 次推播，帳號其他推播也會占用平台額度。 [台灣 LINE 方案](https://tw.linebiz.com/column/LINEOA-2026-Price-Plan/) · [LINE 訊息計量](https://developers.line.biz/en/docs/messaging-api/pricing/)
- **Google Calendar 和 Google Cloud。** 先建一本測試日曆，再授權專用服務帳戶讀寫它。選配的固定晤談沿用原有週期事件。 [Calendar 共用權限](https://developers.google.com/workspace/calendar/api/concepts/sharing/)
- **Cloudflare。** Worker 接 LINE 與日曆通知，D1 儲存預約和發送紀錄，兩者都有免費額度。 [Workers 方案](https://developers.cloudflare.com/workers/platform/pricing/) · [D1 方案](https://developers.cloudflare.com/d1/platform/pricing/)

既有公開程式來源可在 [GitHub 範本](https://github.com/kmsming-prog/student-meeting-assistant) 查閱。依教學包操作時，請以解壓縮後的程式和手冊為準。

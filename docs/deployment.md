# 從零部署到試跑

這份手冊以全新的測試環境為例。已有資源時，先核對帳號、Worker 和 D1，再從尚未完成的步驟繼續。

## 1｜先決定怎麼約

- 選要開放的對象、每週時段和每次晤談長度。範例為台灣時間，每次 30 分鐘，明天起可約 14 天，撞期從原訂時間前 7 天起通知。每週開放時段定義在 `src/time.mjs`。
- 準備老師本人及一個獨立的測試學生 LINE 帳號。老師帳號測管理與通知，學生帳號測登記、主題、預約及改期。
- 安裝含 npm 的 Node.js 24 或更高版本。終端機切到有 `package.json` 的資料夾。

```sh
node --version
npm test
```

測試預期全部通過。環境只有 Node.js 時，也可使用 `node --test test/*.test.mjs`。

## 2｜準備自己的 LINE 與 Google Calendar

### LINE 官方帳號

1. 登入 LINE Official Account Manager，建立或選定官方帳號。到「設定 → Messaging API」啟用，核對官方帳號與 Provider。帳號持有人自行處理平台條款與選擇。
2. 在 LINE Developers Console 打開同一個 Messaging API channel。於 Basic settings 找到 Channel secret，於 Messaging API 取得有效的 Channel access token。先留在平台或密碼管理器，部署 Worker 後會用到。
3. 讓老師和測試學生的個人 LINE 帳號加官方帳號好友。

[LINE 官方帳號申辦](https://tw.linebiz.com/account/) · [啟用 Messaging API](https://developers.line.biz/en/docs/messaging-api/getting-started/) · [Channel access token](https://developers.line.biz/en/docs/basics/channel-access-token/)

### Google 日曆與服務帳戶

1. 在 Google 日曆新增一個測試日曆。從「設定與共用 → 整合日曆」取得這本日曆的 ID。
2. 在 Google Cloud Console 建立或選定可使用的專案，啟用 **Google Calendar API**。在「IAM 與管理 → 服務帳戶」建立專用服務帳戶。日曆權限由下一步授予，無需給服務帳戶專案管理角色。
3. 在服務帳戶的金鑰頁建立 JSON 金鑰，留待填入 Worker 的 Secret。在測試日曆的「設定與共用」把服務帳戶電子郵件加入特定對象，授予變更活動的權限。若另有只用於比對空檔的日曆，給服務帳戶查看有空／忙碌的權限。
4. 複製根目錄的 `calendar-profile.example.json` 為私人的 `calendar-profile.json`。把 `calendarId` 設成測試日曆 ID，另需納入比對的日曆 ID 才放入 `busyCalendarIds`。先保留 `students: []`。之後將 JSON 原文填進 `MEETING_PROFILE`。

Google Workspace 若擋住服務帳戶金鑰或日曆共用，先請管理員確認組織允許的授權方式。可先在自己可授權的獨立日曆試跑。

[啟用 Google Workspace API](https://developers.google.com/workspace/guides/enable-apis) · [服務帳戶金鑰](https://cloud.google.com/iam/docs/keys-create-delete) · [Calendar 共用權限](https://developers.google.com/workspace/calendar/api/concepts/sharing/)

## 3｜部署測試 Worker 和 D1

登入自己的 Cloudflare 帳號。在終端機執行下列命令，完成 Wrangler 的瀏覽器授權。已有同名測試 D1 時，可先核對後沿用或取另一個唯一名稱。

```sh
npx wrangler@4.167.0 login
npx wrangler@4.167.0 whoami
npx wrangler@4.167.0 d1 create student-meeting-assistant-test
```

複製 `wrangler.example.jsonc` 為 `wrangler.jsonc`。Windows 用 `Copy-Item wrangler.example.jsonc wrangler.jsonc`，macOS 用 `cp wrangler.example.jsonc wrangler.jsonc`。修改以下欄位。

| 欄位 | 填入的值 |
| --- | --- |
| `name` | 自己的測試 Worker 名稱 |
| `d1_databases[0].database_name`、`database_id` | 這次要用的 D1 名稱、建立命令回報的 ID |
| `d1_databases[0].binding` | 保留 `DB` |
| `CALENDAR_WEBHOOK_URL` | 此 Worker 的 HTTPS 網址加上 `/google/calendar/webhook` |

若還不知道 workers.dev 網址，可先部署取得實際網址，接著更正 `CALENDAR_WEBHOOK_URL` 並再部署一次。下列指令從專案根目錄執行。套用 migrations 前核對畫面上顯示的帳號與 D1。

```sh
npx wrangler@4.167.0 deploy --dry-run
npx wrangler@4.167.0 d1 migrations apply DB --remote
npx wrangler@4.167.0 deploy
```

用瀏覽器開啟此 Worker 的 `/healthz`，應收到 `ok: true`。到 Cloudflare 的 Worker 設定確認 `DB` 綁定和每五分鐘排程。

[Cloudflare Wrangler 登入](https://developers.cloudflare.com/workers/wrangler/commands/#login) · [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)

### 填入五個 Worker Secrets

到此 Worker 的 Settings → Variables and Secrets，用 **Secret** 類型逐項新增。管理 Token 由老師在自己的終端機執行 `node scripts/admin.mjs generate-admin-token` 產生，存入密碼管理器。

| Secret | 填入的內容 |
| --- | --- |
| `LINE_CHANNEL_SECRET` | 同一個 LINE channel 的 Channel secret |
| `LINE_CHANNEL_ACCESS_TOKEN` | 同一個 channel 的 Messaging API token |
| `GOOGLE_SERVICE_ACCOUNT` | 服務帳戶金鑰的 JSON 原文 |
| `MEETING_PROFILE` | 自己的 `calendar-profile.json` 原文 |
| `ADMIN_TOKEN` | 自己產生的管理 Token |

金鑰和 token 由本人輸入平台欄位。勿貼進 AI 訊息、截圖或版本庫。日曆設定也可能含私人資料，請留在本機或私有 Secret。 [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## 4｜接 LINE 並做第一次測試

1. LINE Developers Console 的 Messaging API 頁輸入此 Worker 的 `https://.../line/webhook`。按 Verify，成功後開啟 Use webhook 及 Webhook redelivery。既有官方帳號若還在服務，切換 Webhook 前先確認對現有使用者的影響。
2. 設定以下本機環境變數，使用你這次部署的網址及管理 Token。以下示範不把 Token 值寫進指令歷史。

Windows PowerShell

```powershell
$env:RMA_URL = 'https://YOUR_WORKER_HOST'
$adminInput = Read-Host 'Worker ADMIN_TOKEN' -AsSecureString
$env:RMA_ADMIN_TOKEN = [Net.NetworkCredential]::new('', $adminInput).Password
```

macOS Terminal

```sh
export RMA_URL='https://YOUR_WORKER_HOST'
printf 'Worker ADMIN_TOKEN: '
read -r -s RMA_ADMIN_TOKEN
export RMA_ADMIN_TOKEN
printf '\n'
```

3. 執行預檢，確認 `line.basicId` 是自己的官方帳號，`google.access` 為 `writerWithoutPrivateAccess`、`writer` 或 `owner`，且無 API 錯誤。沒有固定晤談時，`google.series` 是空陣列。

```sh
node scripts/admin.mjs preflight
node scripts/admin.mjs invite teacher
```

4. 在老師本人與官方帳號的 LINE 私訊輸入命令顯示的「綁定」加一次性碼。執行以下命令，在 LINE 點「確認收到」，再用狀態核對測試已記錄。

```sh
node scripts/admin.mjs booking-menu default
node scripts/admin.mjs test-line
node scripts/admin.mjs status
```

5. 用獨立測試學生帳號點「登記姓名」和「預約／取消晤談」，照 [驗收表](acceptance.md) 試預約、取消及改期。準備測衝突時，執行 `node scripts/admin.mjs conflicts-enable`；完成後可用 `node scripts/admin.mjs conflicts` 查狀態。老師也可在 LINE 傳「待改期」。

[LINE Webhook 驗證及重送](https://developers.line.biz/en/docs/messaging-api/receiving-messages/)

## 5｜有固定晤談時再設定

1. 要納入的固定晤談先建立在準備使用的日曆，設為忙碌。已有週期事件就沿用。範本預設支援週一到週五、每次 30 分鐘。選一筆未來 45 天內的單次活動，在 [Calendar API Events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) 的 Try this method 使用自己的帳號，填寫日曆 ID、`singleEvents=true` 與日期範圍，必要時用 `q` 縮小查詢。從該活動讀取 `recurringEventId`。
2. 參考 [固定晤談範例](../examples/calendar-profile.fixed.example.json)，填入該學生的鍵、姓名、`seriesId`、星期（1 為週一，5 為週五）和台灣時間開始時間。每個鍵和系列 ID 各自唯一。
3. 將更新的 JSON 存入 `MEETING_PROFILE`。執行 `preflight`，核對每筆固定晤談的 `matchingInstances` 大於 0。請測試學生填符合名單的姓名，或使用符合名單的 LINE 暱稱登記。若已用一般好友身分登記，由老師核對本人後可用 `node scripts/admin.mjs invite student_a` 私下完成該固定身分的連結，其中 `student_a` 要換成設定中的鍵。

## 6｜正式使用與故障排查

在驗收表上記錄實測結果，再由帳號持有人決定正式使用的日曆、LINE 帳號和切換時機。測試資料庫與正式資料庫分開，正式環境依相同步驟套用 migrations、Secrets 及選單。已有正式環境的版本更新，保留原 D1，先核對並套用新增 migrations。

| 症狀 | 優先核對 |
| --- | --- |
| LINE Verify 失敗 | Worker 是否可用、URL 是否以 `/line/webhook` 結尾、Channel secret 是否來自相同 channel |
| Calendar 預檢失敗或只有讀取權限 | Calendar API 啟用在哪個專案、日曆 ID、是否分享給 JSON 金鑰對應的服務帳戶 |
| Wrangler 找不到 D1 或回傳權限錯誤 | `whoami` 的帳號、擁有 D1 的帳號、已授予的 D1 權限，以及 `wrangler.jsonc` 的名稱與 ID |
| LINE 選單未出現或有兩個自動回覆 | `booking-menu default` 的回報，及官方帳號既有的回應設定 |
| 找不到可約時段 | 日曆的忙碌行程、`src/time.mjs` 的開放時段、台灣日期和預約窗 |
| 有撞期卻未通知 | 是否到通知時間、是否有可改期空檔、學生登記與好友狀態、LINE 用量和 `conflicts` 的通知紀錄 |

需要暫停新撞期通知時，執行 `node scripts/admin.mjs conflicts-pause`。以 `conflicts-enable` 重新啟用。

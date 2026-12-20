# AI 飲食管理 V2.3.3 · AI Nutrition Tracker

適用於 iPhone、Android 平板和 Windows 的台灣繁體中文個人飲食管理 PWA。應用程式將飲食、照片、設定和健康資料保存在該瀏覽器的 IndexedDB。首次載入正式版並完成快取後，可離線記錄、查看、匯入、匯出及還原。

## 在 Windows 啟動

安裝含 npm 的 Node.js 22.12+ 或 24 LTS，於專案根目錄開啟 PowerShell。

~~~powershell
npm install
npm run dev
~~~

從終端開啟顯示的 localhost 網址。建議日常離線使用正式版預覽。

~~~powershell
npm run build
npm run preview
~~~

預覽的預設網址為 http://localhost:4173。請固定使用同一網址、瀏覽器和設定檔。開發與預覽使用不同連接埠，因此資料庫各自獨立。

## 操作說明

- 首頁提供台灣日期切換、熱量、營養素及最近的身體測量。設定目標後會顯示目標進度。熱量與營養合計使用有填數值的紀錄。
- 新增飲食可手動填寫、選照片、使用常用食物或匯入 JSON。已有紀錄點開後可編輯、複製、收藏、刪除或執行 Apple 健康匯出。數值空白代表未知，0 代表已知為零。
- 可匯入一份包含多項食物的餐點，或從飲食紀錄選取同日、同餐別的獨立食物合併。餐點總量由食物明細即時計算。完整及輕量備份均保留餐點關聯。
- 飲食紀錄可切換日曆、每日、每週和搜尋。有紀錄的日期可標為已完成。趨勢可挑選指標、範圍、來源，並查看實際統計天數。
- 健康數據頁提供 Apple 健康交換、身體測量與測量歷史。身體數據可保留原測量值，也可用選項計算 BMI 和腰臀比。既有健檢資料仍隨備份保留。
- 設定可以調整外觀、捷徑名稱、營養目標和餐別。備份、CSV、AI 分析匯出與還原位於「資料與備份」。完整備份包含照片，輕量備份省略照片。合併還原會保留相同識別的本機紀錄，完整覆蓋會先要求兩次確認。
- 照片壓縮為本機 JPEG，長邊上限 1600 px；原檔上限 30 MB。JSON 交換檔上限 10 MB，備份匯入上限 96 MB，單張備份照片上限 5 MB。相簿、HEIC 解碼與剪貼簿支援依裝置及瀏覽器而異。
- AI 分析資料由使用者下載或複製後自選分享。分析匯出預設只選飲食，照片不包含在分析檔中。完整備份可包含私人照片、備註與所有健康資料。
- iOS 儲存空間管理、瀏覽器清除網站資料及網址變更都可能造成舊資料無法存取。資料庫沒有 App 層加密。備份提醒在 App 開啟期間顯示。

## iPhone 安裝

用 Safari 開啟部署的 HTTPS 網址 → 分享 → 加入主畫面。從主畫面啟動一次，完成快取。Windows Edge 與 Android Chromium 瀏覽器可在瀏覽器選單找「安裝 App」或「加入主畫面」。

更新前可先在「設定 → 資料與備份」下載完整備份。看到新版本提示時，先儲存正在編輯的內容，再點「更新並重新載入」。沿用原有網址及瀏覽器或已安裝的 App，更新後可繼續使用原本的本機資料。

## Apple 健康與 AI

先讀取 [iOS 捷徑設定](IOS_SHORTCUTS_SETUP.md)。既有「AI 飲食紀錄」捷徑須先核對日期、零值及 null 的處理。匯出時先複製單筆 JSON，再開啟捷徑，以 iOS 健康 App 的實際結果為準回報成功或失敗。請用「AI 健康資料查詢」捷徑取得讀取用 JSON。App 的健康快照與本機飲食各自顯示，來源重疊項目採用一筆適當快照。

[AI 飲食匯入提示詞](CHATGPT_IMPORT_PROMPT.md) · [AI 歷史分析提示詞](CHATGPT_ANALYSIS_PROMPT.md)

AI 匯入接受單項物件、獨立食物陣列及 `type: "meal"` 餐點物件。餐點格式及範例見提示詞。餐點預覽可改名或改為分別儲存。Apple 健康仍用原有的單筆捷徑，從餐點內選取食物逐筆寫入並確認。

## 測試

~~~powershell
npm run typecheck
npm run test
npm run build
npx playwright install chromium webkit
npm run test:e2e -- --browser chromium
npm run test:e2e -- --browser webkit
~~~

Playwright 會自行啟動 localhost 正式版預覽。已安裝相容 Edge 時，可用 PowerShell 設定 `$env:PW_CHANNEL='msedge'`。若環境需要將瀏覽器存於專案，可於安裝和執行測試前都設定 `$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD 'work/pw-browsers'`。

若 Windows 執行環境限制 Playwright 停止自行啟動的預覽程序，可在第一個終端執行 `npm run preview -- --host 127.0.0.1 --port 4178 --base /nutrition/`，在第二個終端設定 `$env:PW_BASE_URL='http://127.0.0.1:4178/nutrition/'`，再執行 `npm run test:e2e`。

## 免費部署

GitHub Pages 設定流程如下。請先備份本機資料，正式開始使用後宜保持網址一致。

1. 由你選擇要使用的 GitHub Repository。提交原始碼、公開圖示、測試及工作流程。備份、健康資料及私人照片請保留在版本控制以外。
2. Repository Settings → Pages → Build and deployment → Source → GitHub Actions。
3. 於 Actions 選擇「GitHub Pages 部署」，點 Run workflow。流程從 lockfile 安裝套件、測試並建置，只發布 dist。
4. 打開工作流程提供的 HTTPS 網址，確認首頁與各導覽。此專案採相對路徑與雜湊導覽，支援 GitHub Pages 的 Repository 子目錄。
5. 使用其他靜態 HTTPS 平台時，建置命令為 `npm ci && npm run build`，輸出為 dist。部署目錄需完整提供 manifest、sw.js、workbox 檔案、圖示和 assets。

GitHub Pages 的網站網址可能公開。使用者在瀏覽器記錄的 IndexedDB 資料不會因而上傳至 GitHub。限制網站存取需要託管平台的存取控制。[Vite 靜態部署指南](https://vite.dev/guide/static-deploy)

## 操作重點

- 首頁的四項營養分開顯示，完整營養素可展開；點「設定目標」直接進營養分頁。
- 手機新增飲食時，儲存固定在上方。相簿附件可在更多資訊中選填。新增的反式脂肪沿用 JSON 鍵 trans_fat。
- 營養建議使用本機身體測量與成人 Mifflin–St Jeor 公式，亦可選用已確認的 BMR。活動係數用於估算每日能量需求。建議可先編輯再儲存。添加糖參考值與飲食總糖分開記錄。
- Apple 健康匯入會列出辨識的別名及衝突。舊版 JSON 中的運動紀錄會略過，仍可匯入營養及身體測量。
- 健檢管理入口已移除；既有健檢與照片仍包含在完整備份中。IndexedDB v3 升級保留所有資料表；舊反式脂肪與添加糖設定維持未知。

完整變更請見 [V2.3.3 開發紀錄](DEVELOPMENT_LOG.md#v233)。

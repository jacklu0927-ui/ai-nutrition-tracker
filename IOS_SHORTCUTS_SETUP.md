# iOS 捷徑設定

在 iPhone 的「捷徑」App 建立下列兩個捷徑，再於 PWA 的「設定 → 外觀與捷徑」填入完全相同的名稱。PWA 透過 Apple 的捷徑 URL 開啟捷徑，iOS 管理剪貼簿、來源、健康讀寫授權與資料內容。[Apple URL Scheme 指南](https://support.apple.com/guide/shortcuts/apd624386f42/ios)

動作名稱會隨 iOS 版本和語言改變。下列健康動作、可選樣本型別、權限與結果回傳須在實際 iPhone 上檢查。這個專案提供交換格式、匯入介面及設定步驟。

## A. AI 飲食紀錄

已有同名捷徑時，先在捷徑 App 複製一份便於還原，再檢查下列動作。

1. 加入「取得剪貼簿」。檢查輸入有內容；否則顯示提示並停止捷徑。
2. 加入「從輸入取得辭典」，輸入為剪貼簿文字。讀取辭典鍵 date 與 food。若解析失敗或任一缺少，停止並顯示錯誤。
3. 使用「從輸入取得日期」解析 date（如 2026-12-14T12:00:00+08:00）。將結果存為「樣本日期」。檢查健康寫入動作使用這個變數，避免把歷史記錄寫到執行當下。
4. 依下表逐一取得辭典值，存為數值變數。每個欄位使用獨立的「如果」分支，僅在取得有效的非負數字時寫入。「沒有值／null」直接跳過動作。先檢查是否有值，再轉成數字，避免轉換空值時產生 0。若你的版本把 null 呈現為文字，先排除文字 null 或空字串，再轉換。明確的 0 是有效值，條件應測試值存在或數值等於 0，請勿只用「大於 0」。
5. 在每個分支內加入「記錄健康樣本」，選擇對應種類及單位。樣本日期填「樣本日期」，值填該欄位的數值。
6. 在最後加入「顯示結果」提示已執行的欄位；若中途失敗，到 Apple 健康檢查哪些樣本已寫入，再針對缺漏處理。
7. 首次執行時確認健康寫入授權，並在 Apple 健康檢查結果。若執行時遭到拒絕，在系統健康資料存取設定檢查捷徑權限。

| JSON 鍵 | 樣本型別 | 單位 |
|---|---|---|
| calories | 膳食能量 | kcal |
| protein | 蛋白質 | g |
| carbs | 碳水化合物 | g |
| fat | 總脂肪 | g |
| saturated_fat | 飽和脂肪 | g |
| sugar | 糖分 | g |
| fiber | 膳食纖維 | g |
| sodium | 鈉 | mg |

在 PWA 開啟單筆飲食。沒有用餐時間時先確認 Apple 健康樣本時間。點「複製 Apple 健康 JSON」，再點「開啟 AI 飲食紀錄」。剪貼簿受限時可手動選取匯出 JSON 複製。驗證健康 App 結果後，回 PWA 確認成功或回報失敗。請用測試組合（已知 0、未知 null、一個非零值）驗證現有捷徑，核對哪些樣本真的出現。若某型別的真機動作拒絕零值，記下行為並依健康 App 實際結果回報。

## B. AI 健康資料查詢

1. 建立「AI 健康資料查詢」。以「從選單中選擇」提供今日、昨日、最近 7 天、最近 30 天、最近 90 天及自訂。使用「目前日期」、「調整日期」和日期輸入，計算開始日與含首尾的結束日。最近 N 天以今天減 N−1 天為開始。自訂請檢查開始日早於或等於結束日。
2. 用「格式化日期」將日期設為 yyyy-MM-dd；匯出時間使用含時區的 ISO 8601。請在台灣時區執行，或在可指定的日期格式化選項選 Asia/Taipei。先取得各日午夜與隔日午夜，以開始 ≤ 樣本時間 < 結束查詢。遇到跨日活動樣本，而捷徑無法可靠拆分時，記為估算或省略。
3. 以「重複」逐日迭代。「尋找健康樣本」選種類、加入日期篩選，並用「取得健康樣本詳細資料」讀值、單位、開始時間和來源。這兩個動作在你的版本能提供的屬性與型別須真機查核。
4. 初始化每日營養和活動辭典、身體測量列表、選填樣本列表、不支援項目列表。每筆每日辭典設定 date、source、completeness、method。遇到多裝置的步數、活動及靜態能量，先選擇單一明確來源，用來源篩選後再做合計；若仍無法處理重疊，將 method 設為 estimate 或省略該項。能確定是可靠的日總量時才使用 daily_total。單一來源使用 selected_source。今天、部分時段、授權不全的快照用 partial；無法判斷用 unknown；確定覆蓋完整台灣日才用 complete。如果各指標的來源或完整性不同，應各建一筆快照，其他指標省略。
5. 營養使用 A 表的鍵與單位。將同日、同來源且已確認無重複的膳食樣本合計。無資料的欄位省略，App 會轉為 null。捷徑若支援正確序列化 JSON null，也可直接輸出 null；避免空字串、字串 "null" 或用 0 代填。
6. 身體測量宜保留樣本層級的 date、time（HH:mm，未知省略）、source、相應數值；能取得穩定 ID 時另加 sample_id。支援欄位見下表。多個身體測量可各自建立一筆辭典。
7. 使用「辭典」與「加入到變數」組裝 JSON 記錄。將列表餵給外層辭典對應鍵。輸出使用捷徑的辭典轉文字，例如將辭典傳給「取得輸入中的文字」，並用「快速查看」確認結果是有效 JSON。若型別不支援，省略資料並在 unsupported 填入型別名稱；權限不足或沒有可核對的樣本時，請保持欄位未取得並提示使用者。
8. 接「複製到剪貼簿」，或使用「設定名稱」加上 .json，再以「儲存檔案」儲存。在 PWA 的「健康數據 → Apple 健康」預覽、核對來源和範圍，再確認匯入。剪貼簿讀取受限時可手動貼上或選取檔案。

| 資料 | JSON 鍵與單位 |
|---|---|
| 身體測量 | weight_kg、height_cm、bmi、body_fat_percent（0–100）、lean_mass_kg、waist_cm |
| 活動 | steps（步）、active_energy_kcal、resting_energy_kcal、exercise_minutes、walking_running_distance_km |
| 選填，逐項真機查核 | sleep_minutes、heart_rate_bpm、resting_heart_rate_bpm |

例如體脂讀成比例 0.24 時先確認動作所提供的單位，再轉為 24%；距離公尺除以 1000、身高公尺乘以 100。只納入可驗證的單位。睡眠階段可能重疊，睡眠合計需要確認統計規則。若捷徑不提供某項，列入 unsupported，保留其他查詢結果。

外層 JSON 欄位為 schema_version（1）、type（apple_health_import）、timezone（Asia/Taipei）、exported_at（含時區的 ISO 8601）、range（start、end）、nutrition_daily、body_measurements、activity_daily，以及選填的 samples、unsupported。只有有資料的種類需要輸出陣列。samples 每筆需含 date、source、metric、value、unit，另可帶 time、sample_id。App 保存這些樣本供備份與匯出，逐日圖表使用每日快照。沒有樣本 ID 時使用來源、日期、時間與數值指紋，可能合併恰好相同的獨立樣本。

~~~json
{
  "schema_version": 1,
  "type": "apple_health_import",
  "timezone": "Asia/Taipei",
  "exported_at": "2026-12-15T10:00:00+08:00",
  "range": { "start": "2026-12-14", "end": "2026-12-15" },
  "nutrition_daily": [{ "date": "2026-12-14", "calories": 103, "protein": 0, "fiber": null, "source": "測試來源", "completeness": "complete", "method": "selected_source" }],
  "body_measurements": [],
  "activity_daily": [],
  "unsupported": []
}
~~~

上例為虛構格式範例。若當日或部分範圍重匯，App 依日期、來源、查詢範圍、完整性與匯出時間選用快照。來源估算值與健康 App 的各裝置合併總量可能不同。若資料在 PWA 一直顯示未取得，先在捷徑的快速查看核對 JSON、讀取授權、來源、日期範圍和單位。

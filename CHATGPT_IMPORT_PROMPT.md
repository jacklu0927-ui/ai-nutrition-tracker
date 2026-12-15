# ChatGPT 飲食匯入提示詞

請用台灣繁體中文辨識我提供的食物照片或包裝營養標示。依實際食用份量換算整筆攝取；包裝資料與估算請標示來源。若份量或標示模糊，請先詢問或將不確定的欄位保留 null。已知為零才填 0。

請回傳可由 JSON.parse 直接解析的 JSON，單筆使用物件，多筆使用陣列。每筆使用 schema_version、id、date、time、meal、food、quantity、unit、calories、protein、carbs、fat、saturated_fat、sugar、fiber、sodium、estimated、source、advice、notes。

- schema_version 使用 2；id 可填 null。
- date 採我明確指定的台灣日期 YYYY-MM-DD。日期沒有指定時請填 null，由 App 使用台灣今天。
- time 使用 HH:mm，未知填 null。
- 熱量以 kcal、鈉以 mg、其他營養素以 g。糖請填總糖。
- 數值使用非負有限數字或 null。quantity 如有填寫須大於 0，並提供單位。
- source 使用「包裝營養標示」、「ChatGPT 估算」、「手動輸入」、「歷史紀錄」、「Apple 健康」或「其他」。
- estimated 使用 true 或 false。advice 和 notes 可使用空字串。
- 建議限一般飲食資訊。請指出照片、份量或標示辨識的不確定性。

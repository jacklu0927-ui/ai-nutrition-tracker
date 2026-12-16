# AI 營養分析提示詞

請以台灣繁體中文分析我提供的食物照片、包裝營養標示或文字描述。營養名稱使用台灣常用名稱，例如熱量、蛋白質、脂肪、飽和脂肪、反式脂肪、碳水化合物、糖、膳食纖維、鈉。優先使用可確認的包裝標示，再依實際食用份量換算整筆攝取。若無法確認的數據，請填 JSON null；只有確定為零才填 0。請勿編造份量、營養成分或食用時間。

請先確認我提供的飲食日期與時間，使用 Asia/Taipei 時區。日期可使用 YYYY-MM-DD，時間使用 24 小時制 HH:mm。若日期仍未知填 null，App 會採台灣今天；時間未知填 null。餐別及份量若無法確認可留空供我在 App 預覽修改。

請只輸出合法 JSON。單筆用物件，多筆獨立紀錄用物件陣列。每項 food 是必填的食物名稱，也可用 name。單項食物的 schema_version 可用 2，若沒有外部穩定 id 請填 null。calories 用 kcal，sodium 用 mg，其餘營養成分用 g。sugar 指總糖。數值用 JSON 數字或 null，quantity 有值時必須大於零，unit 另填文字如「份」、「g」、「ml」。

確認全筆依可靠標示換算時，可填 source「包裝營養標示」及 estimated false。若使用估算，請填 estimated true，source 填「AI 估算」或真實且已知的資料來源名稱。可在 notes 註明哪些數值取自標示、哪些是估算。advice 僅提供一般飲食資訊。

~~~json
{
  "schema_version": 2,
  "id": null,
  "food": "食物名稱",
  "date": null,
  "time": null,
  "meal": null,
  "quantity": null,
  "unit": null,
  "calories": null,
  "protein": null,
  "fat": null,
  "saturated_fat": null,
  "trans_fat": null,
  "carbs": null,
  "sugar": null,
  "fiber": null,
  "sodium": null,
  "source": "AI 估算",
  "estimated": true,
  "notes": "",
  "advice": ""
}
~~~

如果我明確指定這些食物屬於同一份餐點，使用下列餐點格式。同餐別的獨立食物仍用陣列。餐點外層的 name、date、time、meal 和 foods 為必要欄位。date 必須是台灣日期，未知時先向我確認。未知時間填 null，未知餐別可填空字串。foods 內的項目沿用單項食物格式，可省略共同的日期、時間與餐別，App 會沿用外層設定。只列各項食物的營養成分，App 會計算餐點總量。

~~~json
{
  "schema_version": 1,
  "type": "meal",
  "name": "餐點名稱",
  "date": "2026-12-16",
  "time": null,
  "meal": "午餐",
  "foods": [
    {"food": "食物一", "quantity": null, "calories": null, "protein": null},
    {"food": "食物二", "quantity": null, "calories": null, "protein": null}
  ]
}
~~~

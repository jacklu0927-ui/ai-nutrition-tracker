type ReleaseNote = {
  version: string
  date?: string
  changes: readonly string[]
}

// Add new releases at the top and keep the published entries below them.
export const releaseNotes: readonly ReleaseNote[] = [
  {
    version: '2.3.2',
    date: '2026-12-19',
    changes: [
      '同步各頁身體數據，提供成人 BMI 分級。',
      '改善 AI 飲食指令與營養估算，日期不明可在預覽補選。',
      '新增 AI 身體數據匯入，可用體脂計截圖或測量報告整理紀錄。',
      '精簡介面說明，新增可離線查看的版本與更新紀錄。',
    ],
  },
  {
    version: '2.3.1',
    date: '2026-12-17',
    changes: [
      '首頁、健康數據及趨勢聚焦於飲食營養與身體組成。',
      'Apple 健康匯入保留營養及身體測量，略過運動紀錄。',
      '過去的運動紀錄仍可隨備份保存及還原。',
    ],
  },
  {
    version: '2.3.0',
    changes: [
      '支援將同一餐的多項食物合併查看。',
      '新增每日飲食分析及身體測量差值。',
      '改善 Apple 健康匯入的欄位相容性與重複資料提示。',
      '當時新增步行與跑步距離及爬樓梯段數。',
    ],
  },
  {
    version: '2.2.0',
    changes: [
      '首頁可切換台灣日期，日曆標示飲食紀錄與完成狀態。',
      '支援 AI 飲食匯入預覽，以及 Apple 健康資料匯入與飲食寫入確認。',
      '新增個人化營養建議及自訂趨勢範圍。',
      '提供完整與輕量備份，還原前可先確認內容。',
    ],
  },
  {
    version: '1.0.0',
    changes: [
      '提供飲食、照片及身體測量紀錄。',
      '支援本機備份還原、離線使用與加入主畫面。',
    ],
  },
]

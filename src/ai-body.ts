import { z } from 'zod'
import prompt from '../AI_BODY_IMPORT_PROMPT.md?raw'
import { bodyInput,bodyKeys,bodyLabels,localParts,readJson,validDate } from './domain'

export function aiBodyPrompt(at = new Date()) {
  const {date,time} = localParts(at)
  return prompt.replaceAll('{{TAIPEI_DATE}}',date).replaceAll('{{TAIPEI_TIME}}',time)
}

export const aiBodyRecordSchema = bodyInput.extend({
  source:z.string().trim().max(160).nullish().transform(value =>
    !value || /^apple\s*(健康|health)$/i.test(value.normalize('NFKC')) ? 'AI 身體數據' : value),
})
const draftSchema = aiBodyRecordSchema.extend({date:validDate.nullish().transform(date => date ?? null)})
export type BodyImportDraft = z.output<typeof draftSchema>

export function previewBodyImport(raw:string) {
  let input = readJson(raw)
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    if ('type' in input) throw Error('請提供身體測量 JSON。Apple 健康捷徑資料請使用「更新 Apple 健康」。')
    if ('body_measurements' in input) {
      if (!Array.isArray(input.body_measurements)) throw Error('body_measurements 須為測量紀錄陣列。')
      input = input.body_measurements
    }
  }
  const rows = Array.isArray(input) ? input : [input]
  if (!rows.length || rows.length > 2000) throw Error('請提供 1 至 2,000 筆身體測量。')
  return rows.map((row,index) => {
    const prefix = '第 ' + (index + 1) + ' 筆：'
    const parsed = draftSchema.safeParse(row)
    if (!parsed.success) {
      const field = String(parsed.error.issues[0].path[0] ?? '')
      if (field === 'date') throw Error(prefix + '日期須為 YYYY-MM-DD 或 null。')
      if (field === 'time') throw Error(prefix + '時間須為 HH:mm 或 null。')
      if (bodyKeys.some(key => key === field)) throw Error(prefix + bodyLabels[field as keyof typeof bodyLabels] + '須為非負數字或 null。')
      throw Error(prefix + '測量格式不正確，請確認欄位或重新複製完整 JSON。')
    }
    if (!bodyKeys.some(key => parsed.data[key] != null)) throw Error(prefix + '至少需要一項測量數值。')
    return parsed.data
  })
}

import { z } from 'zod'

export const TZ = 'Asia/Taipei'
export const appleKeys = ['calories', 'protein', 'carbs', 'fat', 'saturated_fat', 'sugar', 'fiber', 'sodium'] as const
export const keys = ['calories','protein','fat','saturated_fat','trans_fat','carbs','sugar','fiber','sodium'] as const
export type Nutrient = typeof keys[number]
export const names: Record<Nutrient, string> = {
  calories: '熱量', protein: '蛋白質', carbs: '碳水化合物', fat: '脂肪',
  saturated_fat: '飽和脂肪', trans_fat: '反式脂肪', sugar: '糖', fiber: '膳食纖維', sodium: '鈉',
}
export const unitOf = (key: Nutrient) => key === 'calories' ? 'kcal' : key === 'sodium' ? 'mg' : 'g'
export const nutrientColor = (key:Nutrient) => 'var(--nutrient-' + key + ')'
export const displayUnit = (key:Nutrient) => key === 'calories' ? '大卡' : key === 'sodium' ? '毫克' : '公克'
export const unitLabel = (unit:string) => ({g:'公克',kg:'公斤',ml:'毫升',kcal:'大卡',mg:'毫克'}[unit.toLowerCase()] ?? unit)
export const sources = ['包裝營養標示', 'AI 估算', '手動輸入', '歷史紀錄', 'Apple 健康', '其他'] as const
export const states = ['尚未匯出', '已複製', '已開啟捷徑，待確認', '使用者確認已寫入', '使用者回報失敗'] as const
export const now = () => new Date().toISOString()
export const id = () => crypto.randomUUID()
export function localParts(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map(({type, value}) => [type, value]))
  return { date: [parts.year, parts.month, parts.day].join('-'), time: parts.hour + ':' + parts.minute }
}
export const today = () => localParts().date
export function shift(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
export const longDate = (date: string) => new Intl.DateTimeFormat('zh-TW', {
  timeZone: TZ, month: 'long', day: 'numeric', weekday: 'long',
}).format(new Date(date + 'T12:00:00+08:00'))
export const validDate = z.iso.date()
export const validTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const stamp = z.iso.datetime({ offset: true })
export const value = z.number().finite().nonnegative().nullable()
const text = z.string().trim().max(4000)
const label = z.string().trim().min(1, '請輸入名稱').max(160)
const nid = z.string().min(1).max(200)
const nshape = Object.fromEntries(keys.map(key => [key, value.default(null)])) as Record<Nutrient, ReturnType<typeof nullableNumber>>
function nullableNumber() { return value.default(null) }
export const nutrition = z.object(nshape)
export type Nutrition = z.infer<typeof nutrition>
export const empty = () => nutrition.parse({})
export const rangeSchema = z.object({ start: validDate, end: validDate }).refine(v => v.start <= v.end, '結束日期須晚於或等於開始日期')
export type Range = z.infer<typeof rangeSchema>
export function daysIn(range: Range, max = 3660) {
  const { start, end } = rangeSchema.parse(range)
  const days: string[] = []
  for (let date = start; date <= end; date = shift(date, 1)) {
    if (days.length >= max) throw Error('日期範圍過長')
    days.push(date)
    if (date === end) break
  }
  return days
}
export function recent(days: number, end = today()): Range { return { start: shift(end, 1 - days), end } }
export const mealGroupSchema = z.object({id:nid,name:label,time:validTime.nullable()})
export type MealGroup = z.infer<typeof mealGroupSchema>
export const mealPlacementSchema = mealGroupSchema.extend({date:validDate,meal:z.string().trim().max(160)})
export type MealPlacement = z.infer<typeof mealPlacementSchema>
export const foodSchema = nutrition.extend({
  id: nid, date: validDate, time: validTime.nullable(), meal: z.string().trim().max(160).nullish().transform(value => value ?? ''), food: label,
  quantity: z.number().positive().nullable(), unit: text, photoId: nid.nullable(),
  advice: text, notes: text, estimated: z.boolean(), source: label,
  createdAt: stamp, updatedAt: stamp, exportState: z.enum(states), exportedBefore: z.boolean().default(false), exportConfirmedAt: stamp.optional(),
  externalId: nid.nullable().default(null),
  mealGroup: mealGroupSchema.optional(),
})
export type Food = z.infer<typeof foodSchema>
export function newFood(date = today(), meal = '午餐'): Food {
  return { ...empty(), id: id(), date, time: null, meal, food: '', quantity: null, unit: '', photoId: null,
    advice: '', notes: '', estimated: false, source: '手動輸入', createdAt: now(), updatedAt: now(), exportState: states[0],
    exportedBefore: false, externalId: null }
}
const incoming = nutrition.extend({
  schema_version: z.union([z.literal(1), z.literal(2)]).optional(),
  id: nid.nullish(), food: label.nullish(), name: label.nullish(),
  date: z.union([validDate, stamp, z.iso.datetime({ local: true })]).nullish(),
  time: validTime.nullish(), meal: z.string().trim().max(160).nullish(), quantity: z.number().positive().nullish(),
  unit: text.refine(unit => !/[\u0000-\u001f\u007f]/.test(unit)).nullish(), notes: text.nullish(), advice: text.nullish(), source: label.nullish(),
  estimated: z.boolean().nullish(),
}).refine(v => v.food || v.name, { path: ['food'], message: '缺少食物名稱' })
export function readJson(text: string, limit = 10 * 1024 * 1024): unknown {
  if (new Blob([text]).size > limit) throw Error('JSON 超過大小限制')
  const clean = text.trim().replace(/^(\x60{3,}|~{3,})(?:json)?\s*([\s\S]*?)\s*\1$/i, '$2')
  try { return JSON.parse(clean) } catch { throw Error('JSON 格式無法解析') }
}
export type FoodImportDraft = Omit<Food,'date'> & {date:string|null}

export function previewFoodImport(raw: string): FoodImportDraft[] {
  let json: unknown
  try {json = readJson(raw)} catch (error) {
    if (error instanceof Error && error.message === 'JSON 格式無法解析') throw Error('JSON 語法錯誤，請檢查引號、逗號與括號，或重新複製完整的 JSON。')
    throw error
  }
  let group:MealGroup|undefined
  let groupDate:string|null = null
  let groupMeal:string|undefined
  if (json && typeof json === 'object' && 'type' in json && json.type === 'meal') {
    const envelope = mealPlacementSchema.omit({id:true}).extend({
      schema_version:z.literal(1).optional(),date:validDate.nullish(),time:validTime.nullish(),
      meal:z.string().trim().max(160).nullish(),foods:z.array(z.record(z.string(),z.unknown())).min(1).max(2000),
    }).safeParse(json)
    if (!envelope.success) throw Error('餐點格式錯誤。請確認餐點名稱及 foods 食物明細。日期用 YYYY-MM-DD，時間用 HH:mm，未確定可填 null。')
    const {foods,date,meal,time,name} = envelope.data
    group = {id:id(),name,time:time ?? null}
    groupDate = date ?? null
    groupMeal = meal ?? undefined
    json = foods.map(food => ({time:time ?? undefined,...food,date:food.date ?? date,meal:food.meal ?? meal}))
  }
  const rows = Array.isArray(json) ? json : [json]
  if (!rows.length || rows.length > 2000 || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw Error('不支援的資料格式。請提供一筆飲食物件或含 1 至 2,000 筆飲食物件的陣列。')
  }
  const input = z.array(incoming).safeParse(rows)
  if (!input.success) {
    const messages = input.error.issues.slice(0,5).map(issue => {
      const [index,key] = issue.path
      const field = String(key)
      const prefix = '第 ' + (Number(index) + 1) + ' 筆：'
      if (field === 'food' || field === 'name') return prefix + '缺少食物名稱，或名稱無效。請填寫 food 或 name（1 至 160 字）。'
      if (field === 'date' || field === 'time') return prefix + '日期或時間格式錯誤。日期用 YYYY-MM-DD，時間用 HH:mm，未知可填 null。'
      if (field === 'unit') return prefix + '單位不合法，請使用文字，例如 g、ml 或 份。'
      if (field === 'quantity' || keys.includes(field as Nutrient)) {
        return prefix + (field === 'quantity' ? '份量須為大於 0 的數字或 null。' : names[field as Nutrient] + '須為非負數字或 null。')
      }
      return prefix + '不支援的資料格式，請檢查欄位 ' + field + ' 與提示詞範例。'
    })
    throw Error(messages.join(' '))
  }
  const foods = input.data.map(item => {
    let date:string|null = null
    let time: string | null = null
    if (item.date?.includes('T')) {
      const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/.test(item.date)
      const parsed = localParts(new Date(hasOffset ? item.date : item.date + '+08:00'))
      date = parsed.date
      time = parsed.time
    } else if (item.date) date = item.date
    const source = item.source ?? 'AI 估算'
    const {date:_,...defaults} = newFood('', '')
    return { ...defaults, ...nutrition.parse(item), date, externalId: item.id ?? null,
      food: item.food ?? item.name, meal: item.meal, time: item.time === undefined ? time : item.time,
      quantity: item.quantity ?? null, unit: item.unit ?? '', source, estimated: item.estimated ?? (source === 'AI 估算' || source.includes('估算')),
      notes: item.notes ?? '', advice: item.advice ?? '', mealGroup:group }
  })
  if (group && (new Set(foods.flatMap(food => food.date == null ? [] : [food.date])).size > 1 ||
    new Set(foods.map(food => food.meal ?? '')).size > 1 ||
    foods.some(food => (groupDate != null && food.date !== groupDate) || (groupMeal != null && food.meal !== groupMeal)))) {
    throw Error('同一份餐點的食物必須屬於相同日期和餐別。')
  }
  const draftSchema = foodSchema.extend({date:validDate.nullable()})
  return foods.map(food => draftSchema.parse(food))
}

export function parseFood(raw: string, fallbackDate = today()): Food[] {
  return previewFoodImport(raw).map(food => foodSchema.parse({...food,date:food.date ?? fallbackDate}))
}
export function fingerprint(food: Food) {
  return JSON.stringify([food.date, food.time, food.food.normalize('NFKC').trim().toLowerCase(), food.meal, food.quantity, food.unit.normalize('NFKC').trim().toLowerCase(), keys.map(k => food[k])])
}
export function duplicate(a: Food, b: Food) {
  return !!(a.externalId && (a.externalId === b.externalId || a.externalId === b.id)) || a.id === b.id || fingerprint(a) === fingerprint(b)
}
export function possibleFoodImportDuplicate(a:Food,b:Food) {
  return duplicate(a,b) || (a.date === b.date && a.time === b.time && a.meal === b.meal &&
    a.food.normalize('NFKC').trim().toLowerCase() === b.food.normalize('NFKC').trim().toLowerCase())
}
export function total(rows: Partial<Nutrition>[]): Nutrition {
  return Object.fromEntries(keys.map(key => {
    const known = rows.map(row => row[key]).filter((n): n is number => n != null)
    return [key, known.length ? known.reduce((a, b) => a + b, 0) : null]
  })) as Nutrition
}
export function scale(nutrition: Nutrition, from: number, to: number): Nutrition {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to <= 0) throw Error('份量必須大於零')
  const ratio = to / from
  if (ratio === 1) return Object.fromEntries(keys.map(key => [key,nutrition[key]])) as Nutrition
  return Object.fromEntries(keys.map(key => [key,nutrition[key] == null ? null : nutrition[key] * ratio])) as Nutrition
}
export function applePayload(food: Food, sampleTime = food.time) {
  const time = validTime.safeParse(sampleTime)
  if (!time.success) throw Error('請確認 Apple 健康樣本時間')
  return { date: food.date + 'T' + time.data + ':00+08:00', food: food.food, ...Object.fromEntries(appleKeys.map(key => [key, food[key] ?? null])) }
}
export const shortcut = (name: string) => 'shortcuts://run-shortcut?name=' + encodeURIComponent(name)
type DisplayMetric = Nutrient | keyof typeof bodyLabels | typeof activityMetricKeys[number] | 'tdee' | 'percent' | 'count'
const integerDisplay = new Set<DisplayMetric>(['calories','sodium','bmr_kcal','tdee','steps','active_energy_kcal','resting_energy_kcal','flights_climbed','percent','count'])
const oneDecimalDisplay = new Set<DisplayMetric>(['weight_kg','body_fat_percent','bmi','muscle_mass_kg','skeletal_muscle_kg','lean_mass_kg','fat_mass_kg','water_percent'])
const upToOneDisplay = new Set<DisplayMetric>([...keys,'height_cm','waist_cm','hip_cm','visceral_fat_level'])
const displayFormats = [[0,0],[0,1],[0,2],[1,1],[2,2]].map(([minimumFractionDigits,maximumFractionDigits]) =>
  ({format:new Intl.NumberFormat('zh-TW',{minimumFractionDigits,maximumFractionDigits}),threshold:10 ** -maximumFractionDigits}))

function numberDisplay(metric?:DisplayMetric,statistic?:'average') {
  const precision = metric === 'flights_climbed' && statistic === 'average' ? 1
    : metric && integerDisplay.has(metric) ? 0
    : metric && oneDecimalDisplay.has(metric) ? 3
    : metric === 'waist_hip_ratio' || metric === 'walking_running_distance_km' ? 4
    : metric && upToOneDisplay.has(metric) ? 1 : 2
  return displayFormats[precision]
}

export const displayIncrement = (metric?:DisplayMetric) => numberDisplay(metric).threshold

export function fmt(value:number | null | undefined, metric?:DisplayMetric, statistic?:'average') {
  if (value == null || !Number.isFinite(value)) return '—'
  const {format,threshold} = numberDisplay(metric,statistic)
  if (value !== 0 && Math.abs(value) < threshold / 2) return (value < 0 ? '>' : '<') + format.format(value < 0 ? -threshold : threshold)
  return format.format(value === 0 ? 0 : value)
}

export function fmtAmount(value:number | null | undefined, metric:DisplayMetric, unit:string, statistic?:'average') {
  const reading = fmt(value,metric,statistic)
  return reading === '—' || !unit ? reading : reading + ' ' + unit
}
export const num = (s: string): number | null => s === '' ? null : Number(s)
export const factors = [1.2, 1.375, 1.55, 1.725, 1.9] as const
export function energy(age: number | null, sex: string, height: number | null, weight: number | null, factor: number) {
  const bmr = age && height && weight && (sex === '男' || sex === '女') ? Math.round(10 * weight + 6.25 * height - 5 * age + (sex === '男' ? 5 : -161)) : null
  return { bmr, tdee: bmr != null && bmr > 0 ? Math.round(bmr * factor) : null }
}
export const mealDefaults = ['早餐', '早午餐', '午餐', '晚餐', '宵夜', '點心', '飲料']
export const mealSchema = z.object({ name: label, hidden: z.boolean() })
export const goalBodyKeys = ['height_cm','weight_kg','body_fat_percent','bmi','bmr_kcal','lean_mass_kg'] as const
export type GoalBodyKey = typeof goalBodyKeys[number]
const goalPlan = z.enum(['自訂', '單純飲食紀錄', '維持體重', '溫和減脂', '增肌'])
const goalSnapshot = z.object({
  date:validDate, savedAt:stamp.nullable(), plan:goalPlan,
  goals:z.object(Object.fromEntries(keys.map(key => [key,value])) as Record<Nutrient,typeof value>), addedSugar:value,
}).refine(row => row.savedAt == null || localParts(new Date(row.savedAt)).date === row.date,'目標儲存時間與生效日期不一致')
export const settingsSchema = z.object({
  id: z.literal('settings'), theme: z.enum(['system', 'light', 'dark']), meals: z.array(mealSchema).min(1).max(30)
    .refine(m => new Set(m.map(x => x.name)).size === m.length && m.some(x => !x.hidden), '餐別不可重複，且至少保留一種可用餐別'),
  writeShortcut: label, readShortcut: label, goals: nutrition, age: value, sex: z.enum(['未設定', '男', '女']),
  height: value, weight: value, factor: z.number().min(1).max(3), bmr: value, tdee: value,
  bodyOverrides: z.partialRecord(z.enum(goalBodyKeys),value).optional(),
  plan: goalPlan, goalsSince: validDate.optional(), addedSugar: value.default(null), notes: text, backupDays: z.number().int().min(1).max(365),
  goalHistory:z.array(goalSnapshot).refine(rows => new Set(rows.map(row => row.date)).size === rows.length,'營養目標生效日期重複').optional(),
  backupAt: stamp.nullable(),
})
export type Settings = z.infer<typeof settingsSchema>
export const defaults: Settings = {
  id: 'settings', theme: 'system', meals: mealDefaults.map(name => ({name, hidden: false})),
  writeShortcut: 'AI 飲食紀錄', readShortcut: 'AI 健康資料查詢',
  goals: empty(), age: null, sex: '未設定', height: null, weight: null, factor: 1.2,
  bmr: null, tdee: null, plan: '單純飲食紀錄', addedSugar:null, notes: '', backupDays: 7, backupAt: null,
}
export const bodyLabels = {
  height_cm: '身高（cm）', weight_kg: '體重（公斤）', bmi: 'BMI', body_fat_percent: '體脂率（%）',
  fat_mass_kg: '脂肪量（公斤）', muscle_mass_kg: '肌肉量（公斤）', skeletal_muscle_kg: '骨骼肌量（公斤）',
  water_percent: '身體水分（%）', visceral_fat_level: '內臟脂肪等級', bmr_kcal: '基礎代謝率 BMR（大卡）',
  lean_mass_kg: '去脂體重（公斤）', waist_cm: '腰圍（cm）', hip_cm: '臀圍（cm）', waist_hip_ratio: '腰臀比',
}
export const activityLabels = {
  steps: '步數', active_energy_kcal: '活動能量（大卡）', resting_energy_kcal: '靜態能量（大卡）',
  exercise_minutes: '運動時間（分鐘）', walking_running_distance_km: '步行及跑步距離（km）',
  sleep_minutes: '睡眠時間（分鐘）', heart_rate_bpm: '心率（bpm）', resting_heart_rate_bpm: '靜止心率（bpm）',
}
export const bodyKeys = Object.keys(bodyLabels) as (keyof typeof bodyLabels)[]
export const activityKeys = Object.keys(activityLabels) as (keyof typeof activityLabels)[]
export const activityMetricKeys = [...activityKeys,'flights_climbed'] as const
function fields<K extends string>(keys: K[]) {
  return Object.fromEntries(keys.map(key => [key, nullableNumber()])) as Record<K, ReturnType<typeof nullableNumber>>
}
const daily = z.object({
  date: validDate, source: label.default('Apple 健康'), completeness: z.enum(['complete', 'partial', 'unknown']).default('unknown'),
  method: z.enum(['daily_total', 'selected_source', 'estimate']).default('estimate'),
})
export const nutritionRow = daily.extend(nutrition.omit({trans_fat:true}).shape)
export const activityRow = daily.extend(fields([...activityMetricKeys]))
const dailyActivityCoverage = ['steps','active_energy_kcal','resting_energy_kcal','walking_running_distance_km','flights_climbed'] as const


export const bodyInput = z.object({
  date: validDate, time: validTime.nullish(), source: label.default('Apple 健康'), sample_id: nid.nullish(),
}).extend(fields(bodyKeys))
export const bodySchema = bodyInput.extend({ id: z.string().min(1).max(4000), notes: text, calculatedBMI: z.boolean(), calculatedRatio: z.boolean(), recordedAt: stamp.optional() })
export type Body = z.infer<typeof bodySchema>
export const isBackfilledMeasurement = (row:Body) => row.recordedAt != null && row.date < localParts(new Date(row.recordedAt)).date
export function goalBodyOverrides(settings: Settings): NonNullable<Settings['bodyOverrides']> {
  if (settings.bodyOverrides) return settings.bodyOverrides
  return {
    ...(settings.bmr != null ? {bmr_kcal:settings.bmr} : {}),
  }
}
export const sampleSchema = z.object({
  sample_id: nid.nullish(), date: validDate, time: validTime.nullish(), source: label,
  metric: label, value, unit: label,
})
export const healthSchema = z.object({
  schema_version: z.literal(1), type: z.literal('apple_health_import'), timezone: z.literal(TZ),
  exported_at: stamp, range: rangeSchema, nutrition_daily: z.array(nutritionRow).max(4000).default([]),
  activity_daily: z.array(activityRow).max(4000).default([]),
  body_measurements: z.array(bodyInput).max(10000).default([]),
  samples: z.array(sampleSchema).max(20000).default([]),
  unsupported: z.array(label).max(200).default([]),
}).superRefine((v, ctx) => {
  for (const key of ['nutrition_daily', 'activity_daily', 'body_measurements', 'samples'] as const) {
    if (v[key].some(row => row.date < v.range.start || row.date > v.range.end)) {
      ctx.addIssue({code: 'custom', path: [key], message: '資料日期超出查詢範圍'})
    }
  }
})
export type HealthImport = z.infer<typeof healthSchema>
const healthKey = (key: string) => key.normalize('NFKC').toLowerCase().replace(/[^a-z0-9\p{Script=Han}%]/gu, '')
const healthAliases: Record<string, string[]> = {
  nutrition_daily: ['nutrition','dailyNutrition','營養','每日營養'],
  activity_daily: ['activity','dailyActivity','活動','每日活動'],
  body_measurements: ['body','bodyMetrics','measurements','身體測量'],
  date: ['day','日期'], time: ['時間'], source: ['來源'],
  steps: ['stepCount','steps_count','steps_步','步數'],
  active_energy_kcal: ['active_kcal','activeEnergy','activeCalories','activeEnergyBurned','activeEnergyBurnedKcal','活動能量','活動能量kcal'],
  resting_energy_kcal: ['resting_kcal','restingEnergy','restingCalories','restingEnergyBurned','restingEnergyBurnedKcal','basalEnergyBurned','basalEnergyBurnedKcal','basalEnergyKcal','靜態能量','靜態能量kcal'],
  weight_kg: ['weight','bodyMass','bodyMassKg','體重','體重kg'],
  body_fat_percent: ['bodyFat','bodyFatPct','bodyFatPercentage','bodyFat%','bodyFatPercentage%','體脂率','體脂率%'],
  bmi: ['bodyMassIndex','bmi_kg_m2','身體質量指數'],
  height_cm: ['height','身高','身高cm'],
  lean_mass_kg: ['leanMass','leanBodyMass','leanBodyMassKg','去脂體重','去脂體重kg'],
}
const healthNutrientAliases = Object.fromEntries(appleKeys.map(key => [key,[key + '_' + unitOf(key),names[key],names[key] + unitOf(key),names[key] + displayUnit(key), ...(key === 'fat' ? ['總脂肪'] : key === 'sugar' ? ['總糖'] : [])]]))
const healthMeasurementAliases = Object.fromEntries(Object.entries({...bodyLabels,...activityLabels}).map(([key,label]) => [key,[label,label.split('（')[0]]]))
const healthFieldKeys = (field:string, aliases:Record<string,string[]>) =>
  new Set([field,...(aliases[field] ?? []),...(healthAliases[field] ?? [])].map(healthKey))
const unsupportedHealthFields = new Map<string,string>(
  ([[appleKeys,healthNutrientAliases],[[...activityMetricKeys,...bodyKeys],healthMeasurementAliases]] as const)
    .flatMap(([fields,aliases]) => fields.flatMap(field =>
      [...healthFieldKeys(field,aliases)].map(alias => [alias,field] as const))),
)
const supportedHealthMetrics = new Set<string>([...appleKeys,...bodyKeys])
export function supportedHealthSample(metric:string) {
  const canonical = unsupportedHealthFields.get(healthKey(metric)) ?? metric
  return supportedHealthMetrics.has(canonical) || canonical === 'saturated_fat_g'
}
const isLegacyActivityField = (metric:string) => {
  const canonical = unsupportedHealthFields.get(healthKey(metric))
  return activityMetricKeys.some(key => key === canonical) ||
    /^(exercise(minutes|time)?|workouts?|workoutduration|physicalactivity|運動(時間|紀錄)?)$/.test(healthKey(metric))
}

// Unsupported items describe shortcut fields, so keep the wire unit suffix.
unsupportedHealthFields.set(healthKey('saturated_fat_g'),'saturated_fat_g')

function correctedHealthName(original:string, canonical:string, corrections?:string[]) {
  if (original !== canonical) corrections?.push(original + ' → ' + canonical)
  return canonical
}

function healthObject(input: unknown, fields: readonly string[], aliases: Record<string, string[]> = {}, details?:string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const original = input as Record<string, unknown>
  const entries = Object.entries(original)
  return Object.fromEntries(fields.flatMap(field => {
    const matches = healthFieldKeys(field,aliases)
    const candidates = entries.filter(([key]) => matches.has(healthKey(key)))
    if (!candidates.length) return []
    const [,val] = candidates.find(([key]) => key === field) ?? candidates[0]
    if (candidates.some(([,other]) => JSON.stringify(val) !== JSON.stringify(other))) {
      throw Error('欄位衝突：' + candidates.map(([name]) => name).join('、'))
    }
    for (const [name] of candidates) correctedHealthName(name,field,details)
    return [[field,val]]
  }))
}
export function previewHealthImport(raw: string) {
  const details: string[] = []
  const original = readJson(raw)
  const activityKey = healthFieldKeys('activity_daily',{})
  const legacy = original && typeof original === 'object' && !Array.isArray(original)
    ? Object.entries(original).filter(([key]) => activityKey.has(healthKey(key))) : []
  const removed = legacy.find(([key]) => key === 'activity_daily')?.[1] ?? legacy[0]?.[1]
  const input = healthObject(original, Object.keys(healthSchema.shape).filter(key => key !== 'activity_daily'),{},details) as Record<string, unknown> | null
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {batch:healthSchema.parse(input), skipped:[],skippedRows:0,corrections:details}
  const type = input.type === 'applehealthimport' ? correctedHealthName(input.type,'apple_health_import',details) : input.type
  const unsupported = Array.isArray(input.unsupported) ? input.unsupported.filter(item => typeof item !== 'string' || !isLegacyActivityField(item)).map(item =>
    typeof item === 'string' ? correctedHealthName(item,unsupportedHealthFields.get(healthKey(item)) ?? item,details) : item,
  ) : input.unsupported
  const range = rangeSchema.parse(healthObject(input.range,['start','end'],{start:['startDate'],end:['endDate']}))
  const skipped: string[] = []
  let skippedRows = Array.isArray(removed) ? removed.length : 0
  const corrections = details
  const schemas = {nutrition_daily:nutritionRow, body_measurements:bodyInput, samples:sampleSchema}
  const result: Record<string, unknown> = {...input,range,type,unsupported}
  for (const key of Object.keys(schemas) as (keyof typeof schemas)[]) {
    const rows = input[key]
    if (rows == null) { result[key] = []; continue }
    if (!Array.isArray(rows)) { skipped.push(key + ' 格式不正確'); result[key] = []; continue }
    const schema = schemas[key]
    const limit = key === 'samples' ? 20000 : key === 'body_measurements' ? 10000 : 4000
    if (rows.length > limit) throw Error(key + ' 超過筆數限制')
    const accepted = rows.flatMap((row,index) => {
      if (key === 'samples' && row && typeof row === 'object' && typeof row.metric === 'string' && !supportedHealthSample(row.metric)) return []
      let candidate: unknown
      try {
        candidate = healthObject(row,Object.keys(schema.shape),key === 'nutrition_daily' ? healthNutrientAliases : healthMeasurementAliases,corrections)
      } catch (error) {
        skipped.push(key + ' 第 ' + (index + 1) + ' 筆：' + errorText(error))
        return []
      }
      const candidateDate = candidate && typeof candidate === 'object' && 'date' in candidate ? candidate.date : undefined
      if (!validDate.safeParse(candidateDate).success) {
        skipped.push(key + ' 第 ' + (index + 1) + ' 筆：缺少有效的紀錄日期（YYYY-MM-DD），不採用匯出日期。')
        return []
      }
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate) && key !== 'samples') {
        const fields = key === 'nutrition_daily' ? keys : bodyKeys
        const data = candidate as Record<string,unknown>
        const invalid = fields.filter(field => Object.hasOwn(data,field) && !value.safeParse(data[field]).success)
        if (invalid.length) {
          skipped.push(key + ' 第 ' + (index + 1) + ' 筆的無效欄位：' + invalid.join('、'))
          for (const field of invalid) delete data[field]
          if (!fields.some(field => Object.hasOwn(data,field))) return []
        }
      }
      const parsed = schema.safeParse(candidate)
      if (parsed.success && parsed.data.date >= range.start && parsed.data.date <= range.end) return [{data:parsed.data,index}]
      skipped.push(key + ' 第 ' + (index + 1) + ' 筆：' + (parsed.success ? '紀錄日期超出查詢範圍。' : errorText(parsed.error)))
      return []
    })
    // Daily records for the same date and source must agree on overlapping metrics.
    const readings = new Map<string, {value:number; rows:Set<number>; conflict:boolean}>()
    const conflicting = new Set<number>()
    if (key === 'nutrition_daily') {
      for (const {data,index} of accepted) for (const metric of appleKeys) {
        const reading = (data as Record<string,unknown>)[metric]
        if (typeof reading !== 'number') continue
        const identity = JSON.stringify([data.date,data.source,metric])
        const previous = readings.get(identity)
        if (!previous) {readings.set(identity,{value:reading,rows:new Set([index]),conflict:false});continue}
        previous.rows.add(index)
        previous.conflict ||= previous.value !== reading
      }
      for (const [identity,entry] of readings) if (entry.conflict) {
        const [day,source,metric] = JSON.parse(identity) as [string,string,string]
        for (const index of entry.rows) conflicting.add(index)
        skipped.push(key + ' 欄位衝突：' + day + ' · ' + source + ' · ' + metric + '，略過第 ' + [...entry.rows].map(i => i + 1).join('、') + ' 筆。')
      }
    }
    result[key] = accepted.filter(row => !conflicting.has(row.index)).map(row => row.data)
    skippedRows += rows.length - (result[key] as unknown[]).length
  }
  const batch = healthSchema.parse(result)
  return {batch,skipped,skippedRows,corrections:[...new Set(corrections)]}
}
export const parseHealth = (raw: string) => {
  const result = previewHealthImport(raw)
  if (result.skipped.length) throw Error(result.skipped[0])
  return result.batch
}

export const labSchema = z.object({ id: nid, date: validDate, item: label, result: text.min(1), unit: text, reference: text, notes: text, photoId: nid.nullable() })
export type Lab = z.infer<typeof labSchema>
export const templateSchema = nutrition.extend({
  id: nid, food: label, quantity: z.number().positive(), unit: label,
  favorite: z.boolean(), basis: z.enum(['portion', '100g', '100ml']), source: label, estimated: z.boolean(),
})
export type Template = z.infer<typeof templateSchema>
export const statusSchema = z.object({date: validDate, completed: z.boolean()})
export const dbPhotoSchema = z.object({id: nid, blob: z.instanceof(Blob)})
const validationDetails = new Map<string,string>()
export const technicalDetails = (message:string) => validationDetails.get(message)
export function errorText(error: unknown) {
  if (error instanceof z.ZodError) {
  const message = error.issues.slice(0, 5).map(e => [e.path.join('.'), (/[\u3400-\u9fff]/u.test(e.message) ? e.message : e.code === 'invalid_type' && e.input === undefined ? '請填寫必要欄位或確認資料格式' : '輸入內容不符合要求')].filter(Boolean).join(' · ')).join('；')
  if (validationDetails.size >= 20) validationDetails.clear()
  validationDetails.set(message,error.issues.map(issue => issue.path.join('.') + ' · ' + issue.code + ' · ' + issue.message).join('\n'))
  return message
  }
  return error instanceof Error && /[\u3400-\u9fff]/u.test(error.message) ? error.message : '操作失敗，請確認輸入內容後再試一次。'
}

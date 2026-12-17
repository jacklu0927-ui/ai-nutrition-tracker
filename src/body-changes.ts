import { bodyKeys,bodyLabels,fmt,fmtAmount,goalBodyOverrides,goalBodyKeys,validDate,validTime,value,type Body,type Settings,type GoalBodyKey } from './domain'
import { energyEstimate } from './nutrition-goals'

export type BodyKey = typeof bodyKeys[number]
const positiveOnly = new Set<BodyKey>(['height_cm','weight_kg','body_fat_percent','bmi','bmr_kcal','lean_mass_kg'])
const redOnIncrease = new Set<BodyKey>(['weight_kg','body_fat_percent','fat_mass_kg','bmi','visceral_fat_level'])
const greenOnIncrease = new Set<BodyKey>(['muscle_mass_kg','skeletal_muscle_kg','lean_mass_kg'])
type Measurement = {row:Body; value:number; delta?:number}
type Reading = {value:number|null; row?:Body; delta?:number; source?:string}
const positive = (value:number|null|undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

export function calculateBMI(height:number|null,weight:number|null) {
  if (!positive(height) || !positive(weight) || height < 40 || height > 300 || weight < 2 || weight > 700) return null
  const bmi = weight / (height / 100) ** 2
  return validBMI(bmi) ? bmi : null
}
const validBMI = (value:number|null|undefined): value is number => positive(value) && value >= 5 && value <= 150

export const bmiLevels = [
  {min:0,label:'過輕',tone:'blue'}, {min:18.5,label:'適中',tone:'green'},
  {min:24,label:'過重',tone:'orange'}, {min:27,label:'輕度肥胖',tone:'red'},
  {min:30,label:'中度肥胖',tone:'red'}, {min:35,label:'重度肥胖',tone:'red'},
] as const

export function bmiLevel(value:number|null|undefined,age:number|null) {
  if (!positive(age) || age < 18 || !validBMI(value)) return
  return bmiLevels.filter(level => value >= level.min).at(-1)
}

export function displayBMI(value:number|null|undefined) {
  if (!validBMI(value)) return '—'
  const rounded = Number(value.toFixed(1))
  const boundary = bmiLevels.find(level => value < level.min && rounded >= level.min)?.min
  return boundary == null ? fmt(value,'bmi') : Number(value.toFixed(2)) >= boundary
    ? '< ' + boundary : fmt(value,'waist_hip_ratio')
}

export function effectiveBody(index:ReturnType<typeof bodyMeasurementIndex>,settings:Settings,date:string,historical = false) {
  const overrides = historical ? {} : goalBodyOverrides(settings)
  const measured = (key:BodyKey) => index.latest(key,date)
  const reading = (key:BodyKey):Reading => {
    const override = goalBodyKeys.includes(key as GoalBodyKey) ? overrides[key as GoalBodyKey] : undefined
    if (key !== 'bmi' && positive(override)) return {value:override,source:'手動覆寫'}
    const measurement = measured(key)
    if (measurement) {
      if (key === 'bmi' && measurement.row.calculatedBMI) {
        return {...measurement,value:calculateBMI(measurement.row.height_cm,measurement.row.weight_kg) ?? measurement.value,source:'紀錄內計算值'}
      }
      return measurement
    }
    if (key === 'bmi') {
      const value = calculateBMI(reading('height_cm').value,reading('weight_kg').value)
      if (value != null) return {value,source:'依身高與體重計算'}
      return validBMI(override) ? {value:override,source:'既有手動 BMI'} : {value:null}
    }
    const fallback = historical ? null : key === 'height_cm' ? settings.height : key === 'weight_kg' ? settings.weight : null
    return positive(fallback) ? {value:fallback,source:'個人資料備用值'} : {value:null}
  }
  const estimate = energyEstimate(settings,reading('height_cm').value,reading('weight_kg').value,overrides.bmr_kcal ?? null,measured('bmr_kcal')?.row)
  return {estimate,reading:(key:BodyKey):Reading => key !== 'bmr_kcal' || historical ? reading(key)
    : estimate.measurement ? reading(key)
      : {value:estimate.bmr,source:estimate.bmr == null ? undefined : estimate.source === '手動設定' ? '手動覆寫' : estimate.source}}
}

function identity(row:Body) {
  if (row.sample_id) return JSON.stringify([row.source,row.date,row.time ?? null,row.sample_id])
  if (row.id.startsWith('apple:')) {
    return JSON.stringify([row.source,row.date,row.time ?? null,bodyKeys.map(key => row[key] ?? null)])
  }
  return row.id
}

export function bodyMeasurementIndex(records:readonly Body[]) {
  const seen = new Set<string>()
  const rows = [...records].filter(row => validDate.safeParse(row.date).success && (row.time == null || validTime.safeParse(row.time).success))
    .sort((a,b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? '') || b.id.localeCompare(a.id))
    .filter(row => {
      const key = identity(row)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  const readings = new Map<BodyKey,Measurement[]>()
  const byRow = new Map<string,Partial<Record<BodyKey,Measurement>>>()
  for (const key of bodyKeys) {
    const found:Measurement[] = []
    for (const row of rows) {
      const reading = row[key]
      if (reading == null || !value.safeParse(reading).success || (positiveOnly.has(key) && reading === 0) || (key === 'bmi' && !validBMI(reading))) continue
      const previous = found.at(-1)
      if (previous) previous.delta = previous.value - reading
      const current = {row,value:reading}
      found.push(current)
      const existing = byRow.get(row.id) ?? {}
      existing[key] = current
      byRow.set(row.id,existing)
    }
    readings.set(key,found)
  }
  return {
    rows,
    latest:(key:BodyKey,end?:string,start?:string) => readings.get(key)?.find(({row}) =>
      (end == null || row.date <= end) && (start == null || row.date >= start)),
    forRow:(row:Body,key:BodyKey) => byRow.get(row.id)?.[key],
  }
}

export function bodyChange(key:BodyKey,delta:number|undefined) {
  if (delta == null || !Number.isFinite(delta)) return
  const metric = key === 'visceral_fat_level' ? 'count' : key
  if (!delta || fmt(Math.abs(delta),metric).startsWith('<')) {
    return {direction:'flat',tone:'neutral',text:'無變化'} as const
  }
  const up = delta > 0
  const tone = redOnIncrease.has(key) ? up ? 'red' : 'green'
    : greenOnIncrease.has(key) ? up ? 'green' : 'red' : 'neutral'
  const unit = key === 'body_fat_percent' ? '百分點' : bodyLabels[key].match(/（([^）]+)）$/)?.[1] ?? ''
  return {direction:up ? 'up' : 'down',tone,text:fmtAmount(Math.abs(delta),metric,unit)} as const
}

import { bodyKeys,bodyLabels,fmt,fmtAmount,validDate,validTime,value,type Body } from './domain'

export type BodyKey = typeof bodyKeys[number]
const positiveOnly = new Set<BodyKey>(['weight_kg','body_fat_percent','bmi'])
const redOnIncrease = new Set<BodyKey>(['weight_kg','body_fat_percent','fat_mass_kg','bmi','visceral_fat_level'])
const greenOnIncrease = new Set<BodyKey>(['muscle_mass_kg','skeletal_muscle_kg','lean_mass_kg'])
type Measurement = {row:Body; value:number; delta?:number}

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
      if (reading == null || !value.safeParse(reading).success || (positiveOnly.has(key) && reading === 0)) continue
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

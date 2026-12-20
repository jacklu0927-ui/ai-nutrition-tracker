import {empty, energy, keys, localParts, now, today, validDate, type Body, type Nutrient, type Settings} from './domain'

const positive = (value:number|null|undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

export function energyEstimate(settings:Settings, height:number|null, weight:number|null, manualBmr:number|null, measurement:Body|undefined) {
  const calculated = positive(settings.age) && settings.age >= 18 && positive(height) && positive(weight)
    ? energy(settings.age,settings.sex,height,weight,settings.factor).bmr : null
  const measured = measurement?.bmr_kcal
  const bmr = positive(manualBmr) ? manualBmr : positive(measured) ? measured : positive(calculated) ? calculated : null
  const source = positive(manualBmr) ? '手動設定' : positive(measured) ? '身體測量' : bmr != null ? 'Mifflin–St Jeor 公式' : '資料不足'
  return {bmr, source, measurement:source === '身體測量' ? measurement : undefined,
    tdee:positive(settings.tdee) ? settings.tdee : bmr == null ? null : Math.round(bmr * settings.factor),
    manualTdee:positive(settings.tdee)}
}

export function suggestNutrition(plan:Settings['plan'], estimate:ReturnType<typeof energyEstimate>) {
  const {bmr,tdee} = estimate
  if (plan === '自訂' || plan === '單純飲食紀錄' || !positive(tdee)) return null
  if (plan === '溫和減脂' && (!positive(bmr) || tdee <= bmr)) return null
  const target = Math.round(plan === '溫和減脂' && bmr != null ? Math.max(bmr,tdee - Math.min(300,tdee * .10))
    : plan === '增肌' ? tdee + Math.min(250,tdee * .08) : tdee)
  const protein = Math.round(target * (plan === '維持體重' ? .20 : .25) / 4)
  const fat = Math.round(target * .30 / 9)
  const carbs = Math.round((target - protein * 4 - fat * 9) / 4)
  return {...empty(),calories:target,protein,fat,carbs,saturated_fat:Math.floor(target * .10 / 9),
    trans_fat:Math.floor(target * .01 / 9 * 10) / 10,fiber:25,sodium:2000}
}

const goalValues = ({plan,goals,addedSugar}:Settings) => ({plan,goals,addedSugar})
export function goalHistory(settings:Settings) {
  return settings.goalHistory ?? (settings.goalsSince && validDate.safeParse(settings.goalsSince).success
    ? [{date:settings.goalsSince,savedAt:null,...goalValues(settings)}] : [])
}

export function goalsOn(settings:Settings,date:string,currentDay = today()) {
  if (!settings.goalsSince && date >= currentDay) return settings
  return goalHistory(settings).reduce<ReturnType<typeof goalHistory>[number]|undefined>((latest,row) =>
    row.date <= date && (!latest || row.date > latest.date) ? row : latest,undefined)
}

export function activeGoal(settings:Settings,key:Nutrient,date:string,currentDay = today()) {
  const active = goalsOn(settings,date,currentDay)
  return active?.plan === '單純飲食紀錄' ? null : active?.goals[key] ?? null
}

export function dailyGoalReference(settings:Settings,date:string,currentDay = today()) {
  const active = goalsOn(settings,date,currentDay)
  if (!active) return null
  return {
    mode:active.plan,
    effective_from:'date' in active ? active.date : null,
    targets:active.plan === '單純飲食紀錄' ? null : active.goals,
    added_sugar_g:active.plan === '單純飲食紀錄' ? null : active.addedSugar,
  }
}

export function confirmGoals(current:Settings,next:Settings,savedAt = now()):Settings {
  const history = goalHistory(current)
  const changed = current.plan !== next.plan || current.addedSugar !== next.addedSugar ||
    keys.some(key => current.goals[key] !== next.goals[key])
  if (!changed && history.length) return {...next,goalHistory:history}
  if (!changed && next.plan === '單純飲食紀錄') return next
  const date = localParts(new Date(savedAt)).date
  const newer = history.filter(row => row.date > date).sort((a,b) => b.date.localeCompare(a.date))[0]
  return {...next,...(newer ? goalValues({...next,...newer}) : {}),goalsSince:newer?.date ?? date,
    goalHistory:[...history.filter(row => row.date !== date),{date,savedAt,...goalValues(next)}]}
}

export function mergeGoalHistory(local:Settings,incoming:Settings):Settings {
  const rows = new Map(goalHistory(local).map(row => [row.date,row]))
  for (const row of goalHistory(incoming)) {
    const existing = rows.get(row.date)
    if (!existing || (existing.savedAt && row.savedAt && Date.parse(row.savedAt) > Date.parse(existing.savedAt))) rows.set(row.date,row)
  }
  const history = [...rows.values()].sort((a,b) => b.date.localeCompare(a.date))
  const latest = history[0]
  const unknownLocal = !local.goalsSince && (local.plan !== '單純飲食紀錄' || local.addedSugar != null || keys.some(key => local.goals[key] != null))
  return latest && !unknownLocal
    ? {...local,plan:latest.plan,goals:latest.goals,addedSugar:latest.addedSugar,goalsSince:latest.date,goalHistory:history}
    : {...local,goalHistory:history}
}

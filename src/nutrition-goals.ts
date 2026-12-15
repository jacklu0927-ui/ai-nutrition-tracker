import {empty, energy, today, type Body, type Nutrient, type Settings} from './domain'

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

export function activeGoal(settings:Settings,key:Nutrient,date:string, currentDay = today()) {
  if (settings.plan === '單純飲食紀錄' || date < (settings.goalsSince ?? currentDay)) return null
  return settings.goals[key] ?? null
}

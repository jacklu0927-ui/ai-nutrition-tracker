import {z} from 'zod'
import {bodyMeasurementIndex,effectiveBody} from './body-changes'
import {defaults,empty,factors,settingsSchema,today,type Body,type Settings} from './domain'
import {confirmGoals,suggestNutrition} from './nutrition-goals'

export const onboardingKey = 'nutrition-onboarding-personalization-1'
const number = z.number().nonnegative().finite()
const draftSchema = z.object({
  returning:z.boolean(),
  step:z.number().int().min(0).max(7),
  personal:z.object({
    age:number.nullable().optional(),
    sex:settingsSchema.shape.sex.optional(),
    height:number.nullable().optional(),
    weight:number.nullable().optional(),
    factor:z.number().refine(value => factors.some(factor => factor === value)).optional(),
  }),
  plan:settingsSchema.shape.plan.optional(),
  choice:z.enum(['keep','later','suggest','custom','record']),
  custom:z.object({goals:settingsSchema.shape.goals,addedSugar:number.nullable()}).optional(),
  keepConfirmed:z.boolean(),
})
export type OnboardingDraft = z.infer<typeof draftSchema>
const storageSchema = z.union([z.literal('completed'),draftSchema])

export function loadOnboarding() {
  try {
    const raw = localStorage.getItem(onboardingKey)
    return raw == null ? undefined : storageSchema.parse(JSON.parse(raw))
  } catch {return undefined}
}
export function storeOnboarding(state:OnboardingDraft|'completed') {
  localStorage.setItem(onboardingKey,JSON.stringify(state))
}
export function startOnboarding(returning:boolean):OnboardingDraft {
  return {returning,step:0,personal:{},choice:returning ? 'keep' : 'later',keepConfirmed:false}
}

export function describeOnboarding(settings:Settings,rows:readonly Body[],draft:OnboardingDraft,date = today()) {
  const profile = {...settings,...draft.personal}
  const plan = draft.plan ?? settings.plan
  const body = effectiveBody(bodyMeasurementIndex(rows),profile,date)
  const proposal = suggestNutrition(plan,body.estimate)
  const suggested = proposal && {goals:{...proposal,sugar:settings.goals.sugar},addedSugar:settings.addedSugar}
  const custom = draft.custom ?? {goals:{...(suggested?.goals ?? (draft.returning ? settings.goals : empty()))},addedSugar:settings.addedSugar}
  return {profile,plan,body,suggested,custom}
}

export function onboardingSettings(current:Settings,draft:OnboardingDraft,shown:ReturnType<typeof describeOnboarding>,at?:string) {
  const checked = draftSchema.parse(draft)
  const {age,height,weight} = checked.personal
  if ((age != null && (!Number.isInteger(age) || age < 1 || age > 130)) ||
      (height != null && (height < 40 || height > 300)) || (weight != null && (weight < 2 || weight > 700))) {
    throw Error('請回到個人資料檢查年齡、身高及體重。')
  }
  const personal = {...current,...checked.personal}
  if (checked.choice === 'keep') {
    if (shown.plan !== current.plan && !checked.keepConfirmed) throw Error('請確認保留原本的模式及正式目標。')
    return settingsSchema.parse(personal)
  }
  if (checked.choice === 'later' && !checked.returning && shown.plan === defaults.plan) return settingsSchema.parse(personal)
  if (checked.choice === 'record' && shown.plan !== '單純飲食紀錄') throw Error('請先選擇單純記錄飲食。')
  const targets = checked.choice === 'suggest' ? shown.suggested : checked.choice === 'custom' ? shown.custom : undefined
  if (checked.choice === 'suggest' && !targets) throw Error('資料不足，無法採用建議目標。')
  if ((checked.choice === 'suggest' || checked.choice === 'custom') && shown.plan === '單純飲食紀錄') throw Error('僅記錄模式不需設定目標。')
  return confirmGoals(current,settingsSchema.parse({...personal,...targets,plan:shown.plan}),at)
}

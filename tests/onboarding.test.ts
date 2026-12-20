import {expect,it} from 'vitest'
import {defaults,empty} from '../src/domain'
import {confirmGoals,goalsOn} from '../src/nutrition-goals'
import {describeOnboarding,onboardingSettings,startOnboarding} from '../src/onboarding-model'

const date = '2026-12-30'
const at = date + 'T01:00:00Z'
const old = confirmGoals(defaults,{...defaults,plan:'自訂',goals:{...empty(),calories:1880,sugar:26},addedSugar:8},'2026-12-23T03:00:00Z')

it('R06 保留自訂模式、既有覆寫及歷史，模式不一致須明確確認',() => {
  const current = {...old,bodyOverrides:{weight_kg:59}}
  const draft = {...startOnboarding(true),plan:'維持體重' as const,personal:{age:40,weight:65}}
  const shown = describeOnboarding(current,[],draft,date)
  expect(shown.body.reading('weight_kg').value).toBe(59)
  expect(() => onboardingSettings(current,draft,shown,at)).toThrow('請確認保留原本的模式及正式目標')
  const result = onboardingSettings(current,{...draft,keepConfirmed:true},shown,at)
  expect(result).toEqual({...current,age:40,weight:65})
})

it('R06 採用既有公式的建議才建立台灣日期快照，總糖和添加糖分開',() => {
  const draft = {...startOnboarding(true),plan:'維持體重' as const,choice:'suggest' as const,personal:{age:32,sex:'女' as const,height:168,weight:65,factor:1.375}}
  const shown = describeOnboarding(old,[],draft,date)
  expect(shown.suggested?.goals.calories).toBeGreaterThan(0)
  const saved = onboardingSettings(old,draft,shown,at)
  expect(saved.goalsSince).toBe(date)
  expect(saved.goals).toEqual(shown.suggested?.goals)
  expect(saved).toMatchObject({goals:{sugar:26},addedSugar:8})
  expect(goalsOn(saved,'2026-12-29',date)?.goals.calories).toBe(1880)
})

it('R06 資料不足無建議，無效輸入拒絕，單純記錄無須建立目標',() => {
  const starting = startOnboarding(false)
  const draft = {...starting,plan:'溫和減脂' as const,choice:'suggest' as const}
  const shown = describeOnboarding(defaults,[],draft,date)
  expect(shown.suggested).toBeNull()
  expect(() => onboardingSettings(defaults,draft,shown,at)).toThrow('資料不足')
  expect(() => onboardingSettings(defaults,{...starting,personal:{age:200}},shown,at)).toThrow('檢查年齡')
  const record = {...starting,plan:'單純飲食紀錄' as const,choice:'record' as const}
  expect(onboardingSettings(defaults,record,describeOnboarding(defaults,[],record,date),at)).toEqual(defaults)
})

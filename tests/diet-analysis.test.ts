import { expect, it } from 'vitest'
import { analyzeDiet } from '../src/diet-analysis'
import { defaults, newFood, type Settings } from '../src/domain'

const date = '2026-12-16'
const settings:Settings = {...defaults,plan:'自訂',goalsSince:date,goals:{
  ...defaults.goals,calories:1800,carbs:200,protein:90,fat:60,saturated_fat:20,trans_fat:0,sugar:40,fiber:25,sodium:2000,
}}

it('uses different rules for energy targets, minimums and limits', () => {
  const food = {...newFood(date),calories:2080,carbs:240,protein:90,fat:80,saturated_fat:25,
    trans_fat:.2,sugar:45,fiber:10,sodium:1800}
  const findings = analyzeDiet([food],settings,date,date,true)
  expect(findings).toContainEqual(expect.objectContaining({key:'calories',status:'over',text:'熱量已超出目標 280 大卡。'}))
  expect(findings).toContainEqual(expect.objectContaining({key:'carbs',status:'over'}))
  expect(findings).toContainEqual(expect.objectContaining({key:'protein',status:'met'}))
  expect(findings).toContainEqual(expect.objectContaining({key:'fiber',status:'under'}))
  expect(findings).toContainEqual(expect.objectContaining({key:'trans_fat',status:'over'}))
  expect(findings).toContainEqual(expect.objectContaining({key:'sugar',text:expect.stringContaining('總糖')}))
  expect(findings.some(row => row.key === 'sodium')).toBe(false)
  expect(findings.filter(row => ['calories','fat','saturated_fat'].includes(row.key) && row.advice)).toHaveLength(1)
})

it('waits for completion before evaluating lows or confirmed attainment', () => {
  const food = {...newFood(date),calories:900,protein:90,fiber:0,sodium:0}
  const open = analyzeDiet([food],settings,date,date,false)
  expect(open.map(item => item.status)).toEqual(['progress'])
  expect(open[0].text).toContain('0 公克')
  const done = analyzeDiet([food],settings,date,date,true)
  expect(done.map(({key,status}) => [key,status])).toEqual([['calories','under'],['fiber','under'],['protein','met']])
})

it('accepts known partial excess while withholding low and positive conclusions', () => {
  const food = {...newFood(date),calories:2100,sodium:2400,protein:100,fiber:0}
  const blank = newFood(date)
  for (const completed of [false,true]) {
    const findings = analyzeDiet([food,blank],settings,date,date,completed)
    expect(findings.filter(item => item.status !== 'progress').map(({key,status}) => [key,status])).toEqual([
      ['calories','over'],['sodium','over'],
    ])
    expect(findings[0].text).toContain('已知小計')
  }
})

it('ignores absent goals, empty days and history before goals took effect', () => {
  const earlier = '2026-12-15'
  const food = {...newFood(earlier),calories:2300,protein:0}
  expect(analyzeDiet([food],settings,earlier,date,true)).toEqual([])
  expect(analyzeDiet([food],settings,date,date,true)).toEqual([])
  expect(analyzeDiet([food],{...settings,goalsSince:earlier,goals:defaults.goals},earlier,date,true)).toEqual([])
  expect(analyzeDiet([] ,settings,date,date,true)).toEqual([])
  expect(analyzeDiet([newFood(date)],settings,date,date,true)).toEqual([])
})

it('counts grouped foods once', () => {
  const group = {id:'meal',name:'午餐',time:null}
  const grouped = [
    {...newFood(date),mealGroup:group,calories:1100,protein:50,fiber:13},
    {...newFood(date),mealGroup:group,calories:750,protein:40,fiber:12},
  ]
  const findings = analyzeDiet(grouped,settings,date,date,true)
  expect(findings[0].text).toBe('熱量已超出目標 50 大卡。')
  expect(findings.filter(item => item.status === 'met').map(item => item.key)).toEqual(['protein','fiber'])
})

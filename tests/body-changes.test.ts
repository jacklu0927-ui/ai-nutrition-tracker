import {expect,it} from 'vitest'
import {bodyChange,bodyMeasurementIndex} from '../src/body-changes'
import {bodySchema,type Body} from '../src/domain'

const row = (id:string,date:string,fields:Partial<Body> = {}) =>
  bodySchema.parse({id,date,source:'體重計',notes:'',calculatedBMI:false,calculatedRatio:false,...fields})

it('uses the requested directions, tones, units and display precision', () => {
  expect(bodyChange('weight_kg',79.4-79.2)).toEqual({direction:'up',tone:'red',text:'0.2 公斤'})
  expect(bodyChange('weight_kg',79-79.2)).toEqual({direction:'down',tone:'green',text:'0.2 公斤'})
  expect(bodyChange('body_fat_percent',24.2-23.9)).toEqual({direction:'up',tone:'red',text:'0.3 百分點'})
  expect(bodyChange('muscle_mass_kg',.5)).toEqual({direction:'up',tone:'green',text:'0.5 公斤'})
  expect(bodyChange('skeletal_muscle_kg',-.5)).toEqual({direction:'down',tone:'red',text:'0.5 公斤'})
  expect(bodyChange('bmr_kcal',12.4)).toEqual({direction:'up',tone:'neutral',text:'12 大卡'})
  expect(bodyChange('bmi',-.2)).toEqual({direction:'down',tone:'green',text:'0.2'})
  expect(bodyChange('visceral_fat_level',1.6)?.text).toBe('2')
  for (const delta of [0,-0,-.04,.04]) expect(bodyChange('weight_kg',delta)).toEqual({direction:'flat',tone:'neutral',text:'無變化'})
  expect(bodyChange('weight_kg',undefined)).toBeUndefined()
})

it('compares each valid field to its own previous event without using future or duplicate rows', () => {
  const first = row('first','2026-12-14',{weight_kg:79.0,body_fat_percent:23.9})
  const older = row('apple:older','2026-12-15',{time:'08:00',weight_kg:79.2,muscle_mass_kg:57,sample_id:'older'})
  const duplicate = {...older,id:'apple:duplicated'}
  const latest = row('latest','2026-12-15',{time:'18:00',weight_kg:79.4,body_fat_percent:24.2,muscle_mass_kg:57.5})
  const invalid = {...row('invalid','2026-12-15',{time:'19:00'}),weight_kg:NaN,muscle_mass_kg:-1}
  const future = row('future','2026-12-16',{weight_kg:77})
  const index = bodyMeasurementIndex([latest,first,invalid,older,duplicate,future])
  expect(index.rows).toHaveLength(5)
  expect(index.latest('weight_kg','2026-12-15')?.row.id).toBe(latest.id)
  expect(index.latest('weight_kg','2026-12-15')?.delta).toBeCloseTo(.2)
  expect(index.latest('body_fat_percent')?.delta).toBeCloseTo(.3)
  expect(index.latest('muscle_mass_kg')?.delta).toBeCloseTo(.5)
  expect(index.forRow(first,'weight_kg')?.delta).toBeUndefined()
  expect(index.latest('bmr_kcal')).toBeUndefined()
  expect(index.latest('weight_kg','2026-12-16','2026-12-16')?.delta).toBeCloseTo(-2.4)
})

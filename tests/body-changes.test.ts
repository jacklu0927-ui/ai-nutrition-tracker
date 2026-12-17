import {expect,it} from 'vitest'
import {bmiLevel,bodyChange,bodyMeasurementIndex,calculateBMI,displayBMI,effectiveBody} from '../src/body-changes'
import {bodySchema,defaults,type Body} from '../src/domain'

const row = (id:string,date:string,fields:Partial<Body> = {}) =>
  bodySchema.parse({id,date,source:'體重計',notes:'',calculatedBMI:false,calculatedRatio:false,...fields})

it.each([[18.49,'過輕'],[18.5,'適中'],[23.99,'適中'],[24,'過重'],[26.99,'過重'],[27,'輕度肥胖'],
  [29.99,'輕度肥胖'],[30,'中度肥胖'],[34.99,'中度肥胖'],[35,'重度肥胖']] as const)('classifies BMI %s as %s', (value,label) => {
  expect(bmiLevel(value,18)?.label).toBe(label)
})

it('guards BMI inputs and displays values below a threshold without rounding across it', () => {
  expect(bmiLevel(24,17)).toBeUndefined()
  expect(bmiLevel(24,null)).toBeUndefined()
  expect(bmiLevel(NaN,32)).toBeUndefined()
  expect(calculateBMI(170,null)).toBeNull()
  expect(calculateBMI(null,70)).toBeNull()
  expect(calculateBMI(17.2,70)).toBeNull()
  expect(calculateBMI(170,Infinity)).toBeNull()
  expect(displayBMI(23.99)).toBe('23.99')
  expect(displayBMI(23.999)).toBe('< 24')
  expect(displayBMI(24)).toBe('24.0')
})

it('uses independent readings, fallback and explicit overrides without filling history', () => {
  const first = row('first','2026-12-14',{body_fat_percent:24.2,bmr_kcal:1670})
  const latest = row('latest','2026-12-15',{weight_kg:79.4,height_cm:0})
  const future = row('future','2026-12-16',{height_cm:180,weight_kg:77,bmi:25.3})
  const index = bodyMeasurementIndex([first,latest,future])
  const settings = {...defaults,age:32,height:172,weight:79}
  const current = effectiveBody(index,settings,'2026-12-15')
  expect(current.reading('weight_kg')).toMatchObject({value:79.4,row:latest})
  expect(current.reading('height_cm')).toEqual({value:172,source:'個人資料備用值'})
  expect(current.reading('body_fat_percent').row).toBe(first)
  expect(current.reading('bmi').value).toBeCloseTo(79.4 / 1.72 ** 2)
  expect(current.reading('bmr_kcal')).toMatchObject({value:1670,row:first})
  expect(effectiveBody(index,settings,'2026-12-16').reading('bmi')).toMatchObject({value:25.3,row:future})
  const manual = effectiveBody(index,{...settings,bodyOverrides:{weight_kg:75}},'2026-12-15')
  expect(manual.reading('weight_kg')).toEqual({value:75,source:'手動覆寫'})
  const historical = effectiveBody(index,{...settings,bodyOverrides:{weight_kg:75}},'2026-12-15',true)
  expect(historical.reading('weight_kg').value).toBe(79.4)
  expect(historical.reading('bmi').value).toBeNull()
  expect(effectiveBody(index,settings,'2026-12-14',true).reading('weight_kg').value).toBeNull()
})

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

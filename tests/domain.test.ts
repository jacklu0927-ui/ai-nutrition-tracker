import { describe, expect, it } from 'vitest'
import { applePayload, daysIn, duplicate, energy, fmt, fmtAmount, localParts, newFood, parseFood, parseHealth, scale, shift, total } from '../src/domain'

it('formats readings by metric without changing the precision of totals or averages', () => {
  expect(fmtAmount(79.40000000000001,'weight_kg','公斤')).toBe('79.4 公斤')
  expect(fmt(79,'weight_kg')).toBe('79.0')
  expect(fmt(22.04,'bmi')).toBe('22.0')
  expect(fmtAmount(4.116580375879566,'walking_running_distance_km','km')).toBe('4.12 km')
  expect(fmt(4.1,'walking_running_distance_km')).toBe('4.10')
  expect(fmt(0.8,'waist_hip_ratio')).toBe('0.80')
  expect(fmtAmount(191.2730000000001,'active_energy_kcal','大卡')).toBe('191 大卡')
  expect(fmtAmount(1528.446000000001,'resting_energy_kcal','大卡')).toBe('1,528 大卡')
  expect(fmt(38,'protein')).toBe('38')
  expect(fmt(38.45,'protein')).toBe('38.5')
  expect(fmt(170,'height_cm')).toBe('170')
  expect(fmt(1820.51,'tdee')).toBe('1,821')
  expect(fmt(1500.5,'sodium')).toBe('1,501')
  expect(fmt(1234.56,'flights_climbed')).toBe('1,235')
  expect(fmt(3.25,'flights_climbed','average')).toBe('3.3')
  expect(fmt(1234.56,'steps','average')).toBe('1,235')
  expect(fmt(0,'walking_running_distance_km')).toBe('0.00')
  expect(fmt(0.004,'walking_running_distance_km')).toBe('<0.01')
  expect(fmt(-0.04,'protein')).toBe('>-0.1')
  expect(fmt(0.4,'percent')).toBe('<1')
  expect(fmt(0,'calories')).toBe('0')
  for (const missing of [null,undefined,NaN,Infinity]) expect(fmtAmount(missing,'weight_kg','公斤')).toBe('—')
  const nutrients = total([{...newFood(),calories:1234.26},{...newFood(),calories:0.26}])
  expect(fmt(nutrients.calories,'calories')).toBe('1,235')
  expect(fmt((190.6 + 191.6) / 2,'active_energy_kcal','average')).toBe('191')
})
import { csv } from '../src/files'

describe('台灣日期和營養格式', () => {
  it('跨午夜、跨時區與閏日', () => {
    expect(localParts(new Date('2026-12-14T15:59:59Z'))).toEqual({date:'2026-12-14',time:'23:59'})
    expect(localParts(new Date('2026-12-14T16:00:00Z'))).toEqual({date:'2026-12-15',time:'00:00'})
    expect(parseFood('{"name":"測試飲料","date":"2026-12-14T23:30:00-08:00"}')[0]).toMatchObject({date:'2026-12-15',time:'15:30'})
    expect(parseFood('{"food":"測試飲料","date":"2026-12-14T12:00:00"}')[0]).toMatchObject({date:'2026-12-14',time:'12:00'})
    expect(shift('2028-03-01',-1)).toBe('2028-02-29')
    expect(daysIn({start:'2026-12-30',end:'2027-01-01'})).toHaveLength(3)
  })
  it('保留明確日期及未知時間，缺日期才採今日', () => {
    const [dated,undated] = parseFood('[{"food":"A","date":"2026-12-14"},{"food":"B"}]','2026-12-15')
    expect(dated).toMatchObject({date:'2026-12-14',time:null})
    expect(undated).toMatchObject({date:'2026-12-15',time:null})
    expect(parseFood('{"food":"A","date":"2026-12-14T04:00:00+08:00","time":null}')[0].time).toBeNull()
  })
  it('舊版捷徑、Markdown、多筆、別名及明確的零', () => {
    const text = '~~~'.replaceAll('~',String.fromCharCode(96)) + 'json\n[{"food":"A","calories":103,"protein":0,"fiber":null},{"name":"B"}]\n' + String.fromCharCode(96).repeat(3)
    const entries = parseFood(text)
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({food:'A', calories:103, protein:0, fiber:null, carbs:null})
    expect(entries[1].food).toBe('B')
  })
  it('驗證名稱、日期及非負有限數值', () => {
    for (const raw of ['{}','{"food":"A","calories":"3"}','{"food":"A","fat":-1}','{"food":"A","fat":1e999}','{"food":"A","date":"2026-02-31"}','{"food":"A","time":"24:00"}','[{"food":"A"},{}]','(function(){})()']) expect(() => parseFood(raw)).toThrow()
  })
  it('按食用份量換算並保留未知及確定零', () => {
    const row = {...newFood(),calories:20.6,protein:0}
    expect(scale(row,120,600)).toMatchObject({calories:103,protein:0,fiber:null})
    expect(() => scale(row,0,600)).toThrow()
  })
  it('當日聚合保留未知和已知零', () => {
    expect(total([]).calories).toBeNull()
    expect(total([{calories:103,protein:0},{calories:null},{calories:20}])).toMatchObject({calories:123,protein:0,fiber:null})
  })
  it('比較匯入 ID 及完整內容指紋', () => {
    const [one,two,three] = parseFood('[{"id":"original","food":"A","calories":0},{"food":"a","calories":0},{"food":"A","calories":null}]')
    expect(duplicate(one,two)).toBe(true)
    expect(duplicate(one,three)).toBe(false)
    expect(duplicate(one,{...three,externalId:'original'})).toBe(true)
  })
  it('計算 Mifflin–St Jeor 與活動係數', () => {
    expect(energy(40,'男',175,80,1.2)).toEqual({bmr:1699,tdee:2039})
    expect(energy(40,'女',175,80,1.2)).toEqual({bmr:1533,tdee:1840})
    expect(energy(null,'女',175,80,1.2)).toEqual({bmr:null,tdee:null})
  })
  it('依捷徑欄位匯出，未知時間需明確指定', () => {
    const food = {...newFood('2026-12-14'),food:'測試',protein:0}
    expect(() => applePayload(food)).toThrow()
    const payload = applePayload(food,'12:00')
    expect(payload).toMatchObject({date:'2026-12-14T12:00:00+08:00',food:'測試',protein:0,fiber:null,saturated_fat:null})
    expect(payload).not.toHaveProperty('notes')
  })
  it('Apple 健康交換格式驗證日期範圍和數值', () => {
    const header = {schema_version:1,type:'apple_health_import',timezone:'Asia/Taipei',
      exported_at:'2026-12-15T09:00:00+08:00',range:{start:'2026-12-14',end:'2026-12-15'}}
    expect(parseHealth(JSON.stringify({...header,activity_daily:[{date:'2026-12-14',steps:0}]})).activity_daily[0]).toMatchObject({steps:0,resting_energy_kcal:null})
    expect(() => parseHealth(JSON.stringify({...header,activity_daily:[{date:'2026-12-13',steps:10}]}))).toThrow()
    expect(() => parseHealth(JSON.stringify({...header,body_measurements:[{date:'2026-12-14',weight_kg:-10}]}))).toThrow()
  })
  it('CSV 使用 BOM，處理引號和公式前綴', () => {
    const result = csv([{food:'  =1+1',note:'A"B',known:0,number:-2}])
    expect(result).toBe('\uFEFF"food","note","known","number"\r\n"\'  =1+1","A""B","0","-2"')
  })
})

it('accepts shortcut aliases and valid rows independently, with resting energy opt in', async () => {
  const {previewHealthImport,filterRestingEnergy} = await import('../src/domain')
  const date = '2026-12-14'
  const result = previewHealthImport(JSON.stringify({
    schemaVersion:1,type:'apple_health_import',timezone:'Asia/Taipei',exportedAt:date + 'T22:00:00+08:00',
    range:{startDate:date,endDate:date},
    nutritionDaily:[{date,'calories (kcal)':0}],
    bodyMeasurements:[{date,'體重 (kg)':68,'bodyFat (%)':23,'BMI (kg/m²)':22}],
    activityDaily:[{date,stepCount:0,'activeEnergy (kcal)':40,'restingEnergy (kcal)':100},{date,steps:'invalid'}],
    samples:[{date,metric:'restingEnergy',source:'fixture',unit:'kcal',value:100}],
  }))
  expect(result.skipped).toHaveLength(1)
  expect(result.batch.nutrition_daily[0]).toMatchObject({calories:0,fiber:null})
  expect(result.batch.body_measurements[0]).toMatchObject({weight_kg:68,body_fat_percent:23,bmi:22,height_cm:null})
  expect(filterRestingEnergy(result.batch,false).activity_daily[0]).toMatchObject({steps:0,active_energy_kcal:40,resting_energy_kcal:null})
  expect(filterRestingEnergy(result.batch,false).samples).toHaveLength(0)
  expect(filterRestingEnergy(result.batch,true)).toEqual(result.batch)
  expect(previewHealthImport(JSON.stringify({...result.batch,activity_daily:null})).batch.body_measurements).toHaveLength(1)
})

it('phase two preserves legacy trans fat null and detects conflicting Health aliases', async () => {
  const {applePayload,parseFood,previewHealthImport} = await import('../src/domain')
  const day = '2026-12-14'
  const [legacy,updated] = parseFood('[{"food":"舊資料"},{"food":"新資料","trans_fat":0}]',day)
  expect(legacy.trans_fat).toBeNull()
  expect(updated.trans_fat).toBe(0)
  expect(applePayload(updated,'12:00')).not.toHaveProperty('trans_fat')
  const wire = {
    schemaversion:1,type:'applehealthimport',timezone:'Asia/Taipei',exportedat:day+'T12:00:00+08:00',
    range:{start:day,end:day},nutritiondaily:[{date:day,saturatedfatg:3}],activitydaily:[{date:day,activekcal:42,resting_kcal:123}],
    bodymeasurements:[{date:day,waisthip_ratio:0.8}],unsupported:['fatmasskg','waisthipratio'],
  }
  const {batch} = previewHealthImport(JSON.stringify(wire))
  expect(batch.nutrition_daily[0].saturated_fat).toBe(3)
  expect(batch.activity_daily[0]).toMatchObject({active_energy_kcal:42,resting_energy_kcal:123})
  expect(batch.body_measurements[0].waist_hip_ratio).toBe(0.8)
  expect(batch.unsupported).toEqual(['fat_mass_kg','waist_hip_ratio'])
  const conflict = previewHealthImport(JSON.stringify({...wire,nutritiondaily:[{date:day,protein:2,proteing:1}]}))
  expect(conflict.skipped[0]).toContain('欄位衝突')
  expect(conflict.batch.nutrition_daily).toHaveLength(0)
  expect(conflict.batch.body_measurements).toHaveLength(1)
})

it('normalizes known underscore omissions in shortcut rows and unsupported metrics', async () => {
  const {previewHealthImport} = await import('../src/domain')
  const date = '2026-12-14', source = '測試捷徑', exported_at = date + 'T12:00:00+08:00'
  const header = {schema_version:1,type:'applehealthimport',timezone:'Asia/Taipei',exported_at,range:{start:date,end:date}}
  const bodyAliases = [
    ['bodyfatpercent','body_fat_percent',23.4],['leanmasskg','lean_mass_kg',54],
    ['fatmasskg','fat_mass_kg',null],['musclemasskg','muscle_mass_kg',36.5],
    ['skeletalmusclekg','skeletal_muscle_kg',29],['waterpercent','water_percent',55.2],
    ['visceralfatlevel','visceral_fat_level',4],['bmrkcal','bmr_kcal',1450],
    ['hipcm','hip_cm',90],['waisthipratio','waist_hip_ratio',0.81],['waisthip_ratio','waist_hip_ratio',0.81],
  ] as const
  const wire = {
    ...header,
    nutrition_daily:[{date,source,saturatedfatg:0,saturated_fat_g:0}],
    activity_daily:[{date,source,walkingrunningdistance_km:3.25,walking_running_distance_km:3.25,unknownmetric:17}],
    body_measurements:[{date,source,...Object.fromEntries(bodyAliases.map(([alias,,value]) => [alias,value])),waist_hip_ratio:0.81}],
    unsupported:['saturatedfatg','walkingrunningdistance_km',...bodyAliases.map(([alias]) => alias),'unknownmetric'],
  }
  const {batch,skipped,corrections} = previewHealthImport(JSON.stringify(wire))
  expect(skipped).toEqual([])
  expect(batch).toMatchObject({...header,type:'apple_health_import'})
  expect(batch.nutrition_daily[0]).toMatchObject({date,source,saturated_fat:0})
  expect(batch.activity_daily[0]).toMatchObject({date,source,walking_running_distance_km:3.25})
  expect(batch.activity_daily[0]).not.toHaveProperty('unknownmetric')
  expect(batch.body_measurements[0]).toMatchObject({date,source,...Object.fromEntries(bodyAliases.map(([,canonical,value]) => [canonical,value]))})
  expect(batch.unsupported).toEqual(['saturated_fat_g','walking_running_distance_km',...bodyAliases.map(([,canonical]) => canonical),'unknownmetric'])
  expect(corrections).toContain('applehealthimport → apple_health_import')

  const conflicts = previewHealthImport(JSON.stringify({
    ...wire,
    nutrition_daily:[{date,source,saturatedfatg:1,saturated_fat_g:0}],
    activity_daily:[{date,source,walkingrunningdistance_km:0,walking_running_distance_km:null}],
    body_measurements:[{date,source,waisthipratio:0.7,waist_hip_ratio:0.8},{date,source,hipcm:90}],
  }))
  expect(conflicts.skipped).toHaveLength(3)
  expect(conflicts.skipped.every(message => message.includes('欄位衝突'))).toBe(true)
  expect(conflicts.batch.nutrition_daily).toEqual([])
  expect(conflicts.batch.activity_daily).toEqual([])
  expect(conflicts.batch.body_measurements).toMatchObject([{date,source,hip_cm:90}])
  expect(() => previewHealthImport(JSON.stringify({...wire,type:'applehealthimports'}))).toThrow()
})

it('validates distance and flight counts without guessing values or dropping flights when resting energy is excluded', async () => {
  const {previewHealthImport,filterRestingEnergy} = await import('../src/domain')
  const date = '2026-12-16'
  const raw = JSON.stringify({
    schema_version:1,type:'apple_health_import',timezone:'Asia/Taipei',exported_at:date + 'T20:00:00+08:00',
    range:{start:date,end:date},
    activity_daily:[
      {date,source:'步數來源',steps:6200,walking_running_distance_km:-1,flights_climbed:'overflow'},
      {date,source:'樓梯來源',resting_kcal:1530,flights_climbed:0},
    ],
  }).replace('"overflow"','1e400')
  const {batch,skipped} = previewHealthImport(raw)
  expect(skipped).toEqual([expect.stringContaining('walking_running_distance_km、flights_climbed')])
  expect(batch.activity_daily[0]).toMatchObject({steps:6200,walking_running_distance_km:null,flights_climbed:null})
  expect(filterRestingEnergy(batch,false).activity_daily[1]).toMatchObject({source:'樓梯來源',resting_energy_kcal:null,flights_climbed:0})
})

it('classifies activity completeness by Taipei export day, metric coverage, and explicit source status', async () => {
  const {previewHealthImport,filterRestingEnergy} = await import('../src/domain')
  const date = '2026-11-30'
  const all = {date,steps:0,active_kcal:0,resting_kcal:0,walkingrunningdistance_km:0,flights_climbed:0}
  const preview = (exported_at:string) => previewHealthImport(JSON.stringify({
    schema_version:1,type:'apple_health_import',timezone:'Asia/Taipei',exported_at,range:{start:date,end:date},
    activity_daily:[
      {...all,source:'有完整依據',completeness:'complete'},
      {...all,source:'來源未確認'},
      {...all,source:'已知部分時段',completeness:'partial'},
      {...all,source:'缺少爬樓梯段數',flights_climbed:null,completeness:'complete'},
      {date,source:'無資料',steps:null,completeness:'complete'},
    ],
    nutrition_daily:[{date,calories:120,completeness:'complete'}],
  }))
  const beforeMidnight = preview('2026-11-30T15:59:59Z')
  expect(beforeMidnight.skipped).toEqual([])
  expect(beforeMidnight.batch.activity_daily.map(row => row.completeness)).toEqual(['partial','partial','partial','partial'])
  const afterMidnight = preview('2026-11-30T16:00:00Z')
  expect(afterMidnight.batch.activity_daily.map(row => row.completeness)).toEqual(['complete','unknown','partial','partial'])
  expect(afterMidnight.batch.activity_daily[0]).toMatchObject({date,steps:0,walking_running_distance_km:0,flights_climbed:0})
  expect(filterRestingEnergy(afterMidnight.batch,false).activity_daily[0]).toMatchObject({completeness:'complete',resting_energy_kcal:null})
  expect(beforeMidnight.batch.nutrition_daily[0].completeness).toBe('complete')
})

it('selects the newest positive measurement independently and preserves legacy manual settings', async () => {
  const {bodySchema,latestGoalMeasurements,goalBodyOverrides,defaults} = await import('../src/domain')
  const row = (date:string, values:Record<string,unknown>) => bodySchema.parse({id:date,date,source:'測試',notes:'',calculatedBMI:false,calculatedRatio:false,...values})
  const prior = row('2026-12-13',{height_cm:172,weight_kg:70,lean_mass_kg:50,bmi:23})
  const latest = row('2026-12-14',{height_cm:0,weight_kg:69,body_fat_percent:22,bmr_kcal:1500})
  const selected = latestGoalMeasurements([prior,latest])
  expect(selected.height_cm?.height_cm).toBe(172)
  expect(selected.weight_kg?.weight_kg).toBe(69)
  expect(selected.body_fat_percent?.body_fat_percent).toBe(22)
  expect(selected.bmi?.bmi).toBe(23)
  expect(selected.bmr_kcal?.bmr_kcal).toBe(1500)
  expect(selected.lean_mass_kg?.lean_mass_kg).toBe(50)
  expect(latestGoalMeasurements([prior]).body_fat_percent).toBeUndefined()
  expect(goalBodyOverrides({...defaults,height:175})).toEqual({height_cm:175})
  expect(goalBodyOverrides({...defaults,height:175,bodyOverrides:{}})).toEqual({})
})

it('uses BMR priority, optional manual TDEE and dated nutrition goals', async () => {
  const {energyEstimate,suggestNutrition,activeGoal} = await import('../src/nutrition-goals')
  const {defaults,bodySchema} = await import('../src/domain')
  const body = bodySchema.parse({id:'fixture',date:'2026-12-13',source:'測試',bmr_kcal:1500,notes:'',calculatedBMI:false,calculatedRatio:false})
  const settings = {...defaults,age:32,sex:'男' as const}
  expect(energyEstimate(settings,172,70,1600,body)).toMatchObject({bmr:1600,tdee:1920,source:'手動設定'})
  expect(energyEstimate({...settings,factor:1.55},null,null,null,body)).toMatchObject({bmr:1500,tdee:2325,measurement:body})
  expect(energyEstimate(settings,172,70,null,undefined)).toMatchObject({bmr:1620,tdee:1944})
  expect(energyEstimate(settings,null,70,null,undefined)).toMatchObject({bmr:null,tdee:null})
  expect(energyEstimate({...settings,tdee:2150},null,null,null,body).tdee).toBe(2150)
  const e = energyEstimate(settings,172,70,null,undefined)
  expect(suggestNutrition('單純飲食紀錄',e)).toBeNull()
  const maintenance = suggestNutrition('維持體重',e)!
  expect(suggestNutrition('溫和減脂',e)!.calories).toBeLessThan(maintenance.calories!)
  expect(suggestNutrition('增肌',e)!.calories).toBeGreaterThan(maintenance.calories!)
  expect(Math.abs(maintenance.calories! - (maintenance.protein!*4 + maintenance.carbs!*4 + maintenance.fat!*9))).toBeLessThanOrEqual(2)
  expect(maintenance.sugar).toBeNull()
  const saved = {...settings,plan:'維持體重' as const,goals:maintenance,goalsSince:'2026-12-15'}
  expect(activeGoal(saved,'calories','2026-12-14')).toBeNull()
  expect(activeGoal(saved,'calories','2026-12-15')).toBe(1944)
})

it('imports AI provenance, legacy fields and fenced batches without inventing nutrition', () => {
  const fence = String.fromCharCode(96).repeat(3)
  const payload = JSON.stringify([
    {name:'測試名稱',source:'Gemini',estimated:true,trans_fat:null,protein:0,notes:'來自標示'},
    {food:'測試品項',source:'Claude',estimated:false,calories:100},
    {food:'舊版來源',source:'ChatGPT 估算'},
  ])
  const rows = parseFood(fence+'json\n'+payload+'\n'+fence,'2026-12-14')
  expect(rows.map(row => row.source)).toEqual(['Gemini','Claude','ChatGPT 估算'])
  expect(rows[0]).toMatchObject({food:'測試名稱',protein:0,trans_fat:null,calories:null,notes:'來自標示'})
  expect(rows[1].estimated).toBe(false)
  expect(parseFood('{"food":"通用"}')[0].source).toBe('AI 估算')
  expect(() => parseFood('{ invalid')).toThrow('JSON 語法錯誤')
  expect(() => parseFood('{}')).toThrow('缺少食物名稱')
  expect(() => parseFood('{"food":"茶","date":"2026-13-40"}')).toThrow('日期或時間格式錯誤')
  expect(() => parseFood('{"food":"茶","protein":-2}')).toThrow('非負數字')
  expect(() => parseFood('{"food":"茶","unit":50}')).toThrow('單位不合法')
  expect(() => parseFood('[null]')).toThrow('不支援的資料格式')
})

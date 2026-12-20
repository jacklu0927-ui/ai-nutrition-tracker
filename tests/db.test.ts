import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createBackup, deleteMealGroup, detachMealFoods, groupFoods, importAIBody, importHealth, inspectBackup, NutritionDB, photoBlob, restoreBackup, saveFoodBatch, selectDaily, updateMealGroup } from '../src/db'
import { bodySchema, defaults, empty, newFood, parseFood, parseHealth, states, total, type Food } from '../src/domain'
import { previewBodyImport } from '../src/ai-body'

it('stores AI measurements atomically, deduplicates repeated readings and preserves non-null fields', async () => {
  const date = '2026-12-14'
  const first = {date,time:null,source:'體脂計報告',sample_id:'event1',weight_kg:70,body_fat_percent:23}
  const otherDay = {...first,date:'2026-12-15',weight_kg:71}
  await expect(importAIBody([first,{...first,date:null}],db)).rejects.toThrow()
  expect(await db.bodyMeasurements.count()).toBe(0)
  const parsed = previewBodyImport(JSON.stringify([first,first,otherDay]))
  expect(await importAIBody(parsed,db)).toEqual({added:2,updated:0,skipped:1})
  expect(await importAIBody([{...first,weight_kg:69,body_fat_percent:null}],db)).toEqual({added:0,updated:1,skipped:0})
  expect(await db.bodyMeasurements.where('date').equals(date).first()).toMatchObject({source:'體脂計報告',time:null,weight_kg:69,body_fat_percent:23})
  expect(await db.healthImportHistory.count()).toBe(0)
})

let db:NutritionDB
beforeEach(() => {db = new NutritionDB('test-' + crypto.randomUUID())})
afterEach(async () => {await db.delete()})
it('餐點關聯保留食物、健康寫入狀態及備份，僅實際變更時重開完成狀態', async () => {
  const date = '2026-12-15', nextDate = '2026-12-16'
  const first = {...newFood(date,'午餐'),food:'豆腐',time:'12:01',calories:100.125,protein:null,photoId:'meal-photo',exportState:states[3],exportedBefore:true}
  const second = {...newFood(date,'午餐'),food:'茶',time:'12:12',calories:0,protein:0}
  const separate = {...newFood(date,'午餐'),food:'另一份餐點',calories:50}
  await db.photos.add({id:'meal-photo',blob:new Blob(['photo'],{type:'image/jpeg'})})
  await db.foodEntries.bulkAdd([first,second,separate])
  await db.dailyStatuses.bulkAdd([{date,completed:true},{date:nextDate,completed:true}])
  const meals = await groupFoods([first.id,second.id],'午餐組合',db)
  expect(await db.foodEntries.get(first.id)).toMatchObject({...first,mealGroup:{id:meals,name:'午餐組合',time:'12:01'}})
  expect(await db.foodEntries.get(separate.id)).not.toHaveProperty('mealGroup')
  expect(total(await db.foodEntries.toArray())).toMatchObject({calories:150.125,protein:0})
  expect((await db.dailyStatuses.get(date))?.completed).toBe(true)
  expect(await updateMealGroup({id:meals,name:'新名稱',date,meal:'午餐',time:'12:01'},db)).toBe(false)
  expect((await db.foodEntries.get(second.id))?.time).toBe('12:12')
  expect((await db.dailyStatuses.get(date))?.completed).toBe(true)
  expect(await updateMealGroup({id:meals,name:'新名稱',date:nextDate,meal:'晚餐',time:'19:30'},db)).toBe(true)
  expect(await db.foodEntries.get(first.id)).toMatchObject({date:nextDate,meal:'晚餐',time:'19:30',exportState:states[3]})
  expect((await db.dailyStatuses.get(date))?.completed).toBe(false)
  expect((await db.dailyStatuses.get(nextDate))?.completed).toBe(false)
  const full = await createBackup(true,db), light = await createBackup(false,db)
  for (const backup of [light,full]) {
    await restoreBackup(backup,'replace',db)
    expect(await db.foodEntries.get(first.id)).toMatchObject({mealGroup:{id:meals,name:'新名稱'},photoId:backup === full ? 'meal-photo' : null})
    expect(await db.foodEntries.count()).toBe(3)
  }
  const conflict = JSON.parse(full)
  conflict.data.foodEntries = [{...conflict.data.foodEntries.find((food:Food) => food.id === first.id),
    id:'new-member',mealGroup:{id:meals,name:'與現有餐點衝突',time:'19:30'}}]
  await expect(restoreBackup(JSON.stringify(conflict),'merge',db)).rejects.toThrow('同一餐點')
  expect(await db.foodEntries.count()).toBe(3)
  await db.dailyStatuses.put({date:nextDate,completed:true})
  await detachMealFoods(meals,second.id,db)
  expect(await db.foodEntries.get(second.id)).not.toHaveProperty('mealGroup')
  expect((await db.dailyStatuses.get(nextDate))?.completed).toBe(true)
  await deleteMealGroup(meals,db)
  expect(await db.foodEntries.get(first.id)).toBeUndefined()
  expect(await db.foodEntries.count()).toBe(2)
  expect(await db.photos.count()).toBe(0)
})

it('同一餐點 JSON 各次儲存具獨立關聯，舊式陣列仍維持獨立', async () => {
  const date = '2026-12-15'
  const payload = {type:'meal',schema_version:1,name:'下午餐',date,time:'14:00',meal:'午餐',foods:[
    {food:'米飯',calories:100,date:null,meal:null},{food:'配菜',calories:null,protein:0},
  ]}
  const rows = parseFood(JSON.stringify(payload))
  expect(rows).toMatchObject([{date,time:'14:00',meal:'午餐',mealGroup:{name:'下午餐'}},{date,meal:'午餐',protein:0}])
  expect(() => parseFood(JSON.stringify({...payload,foods:[{food:'跨日食物',date:'2026-12-16'}]}))).toThrow('相同日期和餐別')
  await saveFoodBatch(rows,false,db)
  await expect(saveFoodBatch(rows,false,db)).rejects.toThrow('重複')
  await saveFoodBatch(rows,true,db)
  const saved = await db.foodEntries.toArray()
  expect(new Set(saved.map(food => food.mealGroup?.id)).size).toBe(2)
  expect(total(saved).calories).toBe(200)
  expect(parseFood(JSON.stringify(payload.foods)).every(food => !food.mealGroup)).toBe(true)
})

function batch(override:Record<string,unknown> = {}) {
  return parseHealth(JSON.stringify({
    schema_version:1,type:'apple_health_import',timezone:'Asia/Taipei',
    exported_at:'2026-12-15T10:00:00+08:00',range:{start:'2026-12-13',end:'2026-12-15'},
    nutrition_daily:[{date:'2026-12-14',calories:103,protein:0,source:'來源 A',completeness:'complete',method:'daily_total'}],
    ...override,
  }))
}
it('Apple 營養快照與本機飲食總量各自計算，重匯不累加', async () => {
  await db.foodEntries.add({...newFood('2026-12-14'),food:'測試茶',calories:103})
  await importHealth(batch(),db)
  await importHealth(batch(),db)
  const records = await db.healthNutritionDaily.toArray()
  expect(records).toHaveLength(1)
  expect(await db.healthImportHistory.count()).toBe(1)
  expect(selectDaily(records,['calories'],'2026-12-14').calories?.calories).toBe(103)
  expect(total(await db.foodEntries.toArray()).calories).toBe(103)
  expect(await db.foodEntries.count()).toBe(1)
})
it('Apple 匯入回報實際新增、更新、略過，交易失敗不回報成功', async () => {
  expect(await importHealth(batch(),db)).toMatchObject({added:1,updated:0,skipped:0,duplicate:false})
  expect(await importHealth(batch(),db)).toMatchObject({added:0,updated:0,skipped:1,duplicate:true})
  const date = '2026-12-14'
  const newer = batch({exported_at:'2026-12-16T10:00:00+08:00',nutrition_daily:[
    {date,source:'來源 A',calories:90,protein:0,completeness:'complete',method:'daily_total'},
    {date,source:'空白來源',calories:null},
  ]})
  expect(await importHealth(newer,db)).toMatchObject({added:0,updated:1,skipped:1,duplicate:false})
  const older = batch({exported_at:'2026-12-14T10:00:00+08:00'})
  expect(await importHealth(older,db)).toMatchObject({added:0,updated:0,skipped:1,duplicate:false})
  const broken = batch({nutrition_daily:[{date,source:'新來源',calories:150}],body_measurements:[{date,weight_kg:66}]})
  const fail = () => {throw Error('模擬匯入交易失敗')}
  db.bodyMeasurements.hook('creating',fail)
  try {
    await expect(importHealth(broken,db)).rejects.toThrow('模擬匯入交易失敗')
  } finally {db.bodyMeasurements.hook('creating').unsubscribe(fail)}
  expect(await db.healthNutritionDaily.count()).toBe(1)
  expect(await db.healthImportHistory.count()).toBe(2)
})
it('依來源、完整性和時間選擇單項快照，保留完整值和可用來源', async () => {
  await importHealth(batch(),db)
  await importHealth(batch({
    exported_at:'2026-12-16T09:00:00+08:00',
    nutrition_daily:[
      {date:'2026-12-14',calories:30,protein:4,fiber:8,source:'來源 A',completeness:'partial',method:'estimate'},
      {date:'2026-12-14',calories:50,source:'來源 B',completeness:'unknown',method:'selected_source'},
    ],
  }),db)
  const compare = () => db.healthNutritionDaily.toArray().then(rows => selectDaily(rows,['calories','protein','fiber'],'2026-12-14'))
  let result = await compare()
  expect(result.calories?.calories).toBe(103)
  expect(result.protein?.protein).toBe(0)
  expect(result.fiber?.fiber).toBe(8)
  await importHealth(batch({exported_at:'2026-12-17T09:00:00+08:00',nutrition_daily:[
    {date:'2026-12-14',calories:120,source:'來源 A',completeness:'complete',method:'daily_total'},
  ]}),db)
  result = await compare()
  expect(result.calories?.calories).toBe(120)
  expect(result.protein?.protein).toBe(0)
  const rows = await db.healthNutritionDaily.toArray()
  expect(selectDaily(rows,['calories'],'2026-12-14','來源 B').calories?.calories).toBe(50)
})
it('逐欄採用較新且同等品質的每日彙總，保留缺值與其他來源的資料', async () => {
  const date = '2026-12-14', source = '來源 A'
  const newest = batch({exported_at:'2026-12-17T09:00:00+08:00',unsupported:['saturatedfatg','walkingrunningdistance_km'],
    nutrition_daily:[{date,source,calories:0,protein:null,completeness:'complete',method:'daily_total'}],
    activity_daily:[{date,source,steps:0,active_kcal:null,method:'daily_total'}],
  })
  await importHealth(newest,db)
  await importHealth(batch({exported_at:'2026-12-16T09:00:00+08:00',
    nutrition_daily:[
      {date,source,calories:380,protein:13,saturatedfatg:2,completeness:'complete',method:'daily_total'},
      {date,source:'來源 B',calories:900},
    ],
    activity_daily:[
      {date,source,steps:6000,active_kcal:95,walkingrunningdistance_km:4,method:'daily_total'},
      {date:'2026-12-15',source,steps:9},
    ],
  }),db)
  await importHealth(newest,db)
  const nutrition = await db.healthNutritionDaily.toArray()
  const n = selectDaily(nutrition,['calories','protein','saturated_fat'],date,source)
  expect([n.calories?.calories,n.protein?.protein,n.saturated_fat?.saturated_fat]).toEqual([0,13,2])
  expect(selectDaily(nutrition,['calories'],date,'來源 B').calories?.calories).toBe(900)
  expect(await db.healthActivityDaily.count()).toBe(0)
  expect(await db.healthImportHistory.count()).toBe(2)
})

it('有穩定識別的身體測量只更新有效欄位，保留手動及不同測量事件', async () => {
  const date = '2026-12-14', source = '體重計', sample_id = 'stable-measurement'
  const manual = {id:'manual',date,source:'手動輸入',bmr_kcal:1550,muscle_mass_kg:30}
  await db.bodyMeasurements.put(bodySchema.parse({...manual,notes:'',calculatedBMI:false,calculatedRatio:false}))
  const original = batch({nutrition_daily:[],body_measurements:[{date,source,sample_id,time:'08:00',weight_kg:70,
    bmr_kcal:1480,muscle_mass_kg:29,skeletal_muscle_kg:20,water_percent:54,visceral_fat_level:4}]})
  const update = batch({nutrition_daily:[],unsupported:['bmrkcal','waterpercent'],body_measurements:[
    {date,source,sample_id,time:'08:00',weight_kg:69,bmr_kcal:null,water_percent:null,visceral_fat_level:0},
    {date,source,sample_id,time:'09:00',weight_kg:68},
    {date:'2026-12-15',source,sample_id,time:'08:00',weight_kg:67},
    {date,source:'另一台秤',sample_id,time:'08:00',weight_kg:66},
  ]})
  await importHealth(original,db)
  await importHealth(update,db)
  await importHealth(original,db)
  await importHealth(update,db)
  const rows = await db.bodyMeasurements.toArray()
  expect(rows).toHaveLength(5)
  expect(rows.find(row => row.source === source && row.date === date && row.time === '08:00')).toMatchObject({
    weight_kg:69,bmr_kcal:1480,muscle_mass_kg:29,skeletal_muscle_kg:20,water_percent:54,visceral_fat_level:0,
  })
  expect(rows).toContainEqual(expect.objectContaining({date,time:'09:00',weight_kg:68,bmr_kcal:null}))
  expect(rows).toContainEqual(expect.objectContaining({date:'2026-12-15',weight_kg:67,bmr_kcal:null}))
  expect(rows).toContainEqual(expect.objectContaining({source:'另一台秤',weight_kg:66,bmr_kcal:null}))
  expect(await db.bodyMeasurements.get('manual')).toMatchObject(manual)
})

it('舊活動紀錄可從備份還原，新匯入只保留營養與身體資料', async () => {
  const date = '2026-12-16', source = 'Apple Watch', exportedAt = date + 'T20:00:00+08:00'
  const range = {start:date,end:date}
  const distance = 4.116580375879566
  const weight = 79.40000000000001
  const food = {...newFood(date),food:'原始精度測試',calories:1234.26}
  await db.foodEntries.add(food)
  const legacyRow = {id:'old-activity',date,source,exportedAt,range,steps:0,flights_climbed:6,walking_running_distance_km:distance}
  const initial = JSON.parse(await createBackup(false,db))
  initial.data.healthActivityDaily = [legacyRow]
  await restoreBackup(JSON.stringify(initial),'replace',db)
  const snapshots = await db.healthActivityDaily.toArray()
  expect(snapshots).toMatchObject([legacyRow])
  const incoming = batch({range,exported_at:exportedAt,nutrition_daily:[{date,calories:0}],body_measurements:[{date,weight_kg:weight}]})
  const withActivity = {...incoming,activity_daily:snapshots,samples:[
    {date,source,metric:'exercise_minutes',unit:'分鐘',value:5},
    {date,source,metric:'weight_kg',unit:'kg',value:weight},
  ]}
  expect(await importHealth(withActivity,db)).toMatchObject({added:3,skipped:2})
  expect(await importHealth(withActivity,db)).toMatchObject({duplicate:true})
  expect(await db.healthSamples.toArray()).toMatchObject([{metric:'weight_kg'}])
  for (const includePhotos of [true,false]) {
    const backup = await createBackup(includePhotos,db)
    await restoreBackup(backup,'replace',db)
    expect(await db.healthActivityDaily.toArray()).toEqual(snapshots)
    expect((await db.foodEntries.get(food.id))?.calories).toBe(1234.26)
    expect((await db.bodyMeasurements.toArray())[0]?.weight_kg).toBe(weight)
  }
  const legacy = JSON.parse(await createBackup(true,db))
  for (const item of legacy.data.healthActivityDaily) {
    delete item.walking_running_distance_km
    delete item.flights_climbed
  }
  await restoreBackup(JSON.stringify(legacy),'replace',db)
  expect(await db.healthActivityDaily.toArray()).toContainEqual(expect.objectContaining({date,source,steps:0,
    walking_running_distance_km:null,flights_climbed:null}))
})

it('整批匯入碰到重複時回滾，經確認後可另存一筆', async () => {
  const entries = parseFood('[{"food":"測試","calories":103},{"food":"測試","calories":103}]')
  await expect(saveFoodBatch(entries,false,db)).rejects.toThrow('重複')
  expect(await db.foodEntries.count()).toBe(0)
  await saveFoodBatch(entries,true,db)
  expect(await db.foodEntries.count()).toBe(2)
  expect(await db.importHistory.count()).toBe(1)
})
it('同日期與餐別的修正匯入須確認，原紀錄與未知時間保持原值', async () => {
  const original = parseFood('{"food":"便當","date":"2026-12-14","calories":100}')
  const correction = parseFood('{"food":"便當","date":"2026-12-14","calories":90}')
  await saveFoodBatch(original,false,db)
  await expect(saveFoodBatch(correction,false,db)).rejects.toThrow('重複')
  expect(await db.foodEntries.toArray()).toMatchObject([{calories:100,time:null,meal:''}])
})
it('匯入只重設受影響的完成日期，備份及還原保留每日狀態', async () => {
  const affected = '2026-12-14', historical = '2026-12-13'
  await db.dailyStatuses.bulkAdd([{date:affected,completed:true},{date:historical,completed:true}])
  const entries = parseFood('[{"food":"測試","calories":0},{"food":"測試","calories":0}]',affected)
  await expect(saveFoodBatch(entries,false,db)).rejects.toThrow('重複')
  expect(await db.dailyStatuses.get(affected)).toEqual({date:affected,completed:true})
  await expect(saveFoodBatch(entries,true,db)).resolves.toBe(true)
  expect(await db.dailyStatuses.get(affected)).toEqual({date:affected,completed:false})
  const backup = await createBackup(true,db)
  await db.dailyStatuses.clear()
  await restoreBackup(backup,'replace',db)
  expect(await db.dailyStatuses.toArray()).toEqual([
    {date:historical,completed:true}, {date:affected,completed:false},
  ])
  expect(await db.foodEntries.count()).toBe(2)
})
it('完整照片備份、輕量、合併、覆蓋與驗證失敗回滾', async () => {
  const food = {...newFood(),food:'測試備份',photoId:'photo'}
  await db.photos.add({id:'photo',blob:new Blob(['fixture'],{type:'image/jpeg'})})
  await db.foodEntries.add(food)
  const full = await createBackup(true,db), light = await createBackup(false,db)
  await db.foodEntries.update(food.id,{food:'目前資料'})
  await restoreBackup(full,'merge',db)
  expect((await db.foodEntries.get(food.id))?.food).toBe('目前資料')
  await restoreBackup(light,'replace',db)
  expect((await db.foodEntries.get(food.id))?.photoId).toBeNull()
  expect(await db.photos.count()).toBe(0)
  await restoreBackup(full,'replace',db)
  const restoredPhoto = await db.photos.get('photo')
  expect(restoredPhoto && await (await import('../src/db')).photoBlob(restoredPhoto).text()).toBe('fixture')
  const invalid = JSON.parse(full)
  invalid.data.photos = []
  await expect(restoreBackup(JSON.stringify(invalid),'replace',db)).rejects.toThrow()
  const unchanged = inspectBackup(await createBackup(true,db)).data
  expect(unchanged).toEqual(inspectBackup(full).data)
  const collision = JSON.parse(full)
  collision.data.photos[0].base64 = btoa('changed')
  collision.data.foodEntries[0].id = 'different-food'
  await expect(restoreBackup(JSON.stringify(collision),'merge',db)).rejects.toThrow('內容不同')
  expect(inspectBackup(await createBackup(true,db)).data).toEqual(unchanged)
  const abortWrite = () => { throw Error('模擬還原寫入失敗') }
  db.foodEntries.hook('creating',abortWrite)
  try {
    await expect(restoreBackup(full,'replace',db)).rejects.toThrow('模擬還原寫入失敗')
  } finally {
    db.foodEntries.hook('creating').unsubscribe(abortWrite)
  }
  expect(inspectBackup(await createBackup(true,db)).data).toEqual(unchanged)
})

it('完整備份還原各資料表，舊版備份補齊相容欄位並保留匯出確認狀態', async () => {
  const date = '2026-12-14', at = date + 'T12:00:00+08:00'
  await importHealth(batch({
    body_measurements:[{date,weight_kg:65,bmr_kcal:1400}],
    activity_daily:[{date,steps:0,active_energy_kcal:null}],
    samples:[{date,source:'測試來源',metric:'weight_kg',value:65,unit:'kg'}],
  }),db)
  await saveFoodBatch(parseFood(JSON.stringify({id:'external',food:'測試餐點',date,trans_fat:0})),true,db)
  const [food] = await db.foodEntries.toArray()
  await db.foodEntries.update(food.id,{photoId:'photo',exportState:states[3],exportedBefore:true,exportConfirmedAt:at})
  await db.healthExportHistory.add({id:'confirmed',at,foodId:food.id,state:states[3]})
  await db.foodTemplates.add({...empty(),id:'favorite',food:'測試收藏',quantity:1,unit:'份',favorite:true,basis:'portion',source:'手動輸入',estimated:false})
  await db.photos.add({id:'photo',blob:new Blob(['fixture'],{type:'image/jpeg'})})
  await db.medicalCheckups.add({id:'lab',date,item:'測試健檢',result:'測試結果',unit:'',reference:'',notes:'',photoId:'photo'})
  await db.dailyStatuses.add({date,completed:true})
  await db.userSettings.add({...defaults,plan:'維持體重',goals:{...empty(),calories:2000,trans_fat:0},goalsSince:date,bodyOverrides:{height_cm:170},addedSugar:20})
  const archived = JSON.parse(await createBackup(true,db))
  archived.data.healthActivityDaily = [{id:'legacy-activity',date,source:'舊來源',steps:0,exportedAt:at,range:{start:date,end:date}}]
  await restoreBackup(JSON.stringify(archived),'replace',db)
  const full = await createBackup(true,db)
  const snapshot = inspectBackup(full).data
  expect(Object.values(snapshot).every(rows => rows.length > 0)).toBe(true)
  await db.transaction('rw',db.tables,async () => {await Promise.all(db.tables.map(table => table.clear()))})
  await restoreBackup(full,'merge',db)
  expect(inspectBackup(await createBackup(true,db)).data).toEqual(snapshot)

  for (const version of [1,2]) {
    const legacy = JSON.parse(full)
    legacy.database_version = version
    delete legacy.data.foodEntries[0].exportedBefore
    delete legacy.data.foodEntries[0].exportConfirmedAt
    delete legacy.data.foodEntries[0].trans_fat
    delete legacy.data.userSettings[0].addedSugar
    delete legacy.data.userSettings[0].goalHistory
    await restoreBackup(JSON.stringify(legacy),'replace',db)
    expect(await db.foodEntries.get(food.id)).toMatchObject({exportState:states[3],exportedBefore:true,trans_fat:null})
    expect(await db.userSettings.get('settings')).toMatchObject({addedSugar:null,goals:{calories:2000}})
    expect(await db.dailyStatuses.get(date)).toEqual({date,completed:true})
  }
})
it.each([1,2])('v%i 到 v3 migration 保留飲食、照片、收藏、健康、營養目標及設定', async version => {
  const legacy = new Dexie(db.name)
  legacy.version(version).stores({
    foodEntries:'id,date,meal,source,exportState,photoId' + (version === 2 ? ',externalId,updatedAt' : ''),
    foodTemplates:'id,food,favorite', bodyMeasurements:'id,date,source', dailyStatuses:'date', userSettings:'id', photos:'id',
    healthNutritionDaily:'id,date,[date+source]', healthActivityDaily:'id,date,[date+source]',
  })
  await legacy.open()
  const date = '2026-12-14'
  const row = {...newFood(date),food:'舊資料',photoId:'photo',exportState:states[3]}
  const {externalId: _legacyId,exportedBefore: _legacyExport,trans_fat: _legacyFat,...old} = row
  const {trans_fat: _oldGoalFat,...goals} = {...empty(),calories:1800}
  const {addedSugar: _oldAddedSugar,...settings} = {...defaults,goals,goalsSince:date,readShortcut:'舊查詢名稱',writeShortcut:'舊寫入名稱'}
  const {trans_fat: _oldTemplateFat,...template} = {...empty(),id:'favorite',food:'舊收藏',favorite:true}
  const body = {id:'body',date,source:'手動輸入',weight_kg:65}
  const status = {date,completed:true}
  const nutrition = {id:'nutrition',date,source:'舊來源',calories:400}
  const activity = {id:'activity',date,source:'舊來源',steps:0,active_energy_kcal:null}
  try {
    await legacy.table('foodEntries').add(version === 1 ? old : {...old,externalId:'original-id',exportedBefore:true})
    await legacy.table('userSettings').add(settings)
    await legacy.table('foodTemplates').add(template)
    await legacy.table('bodyMeasurements').add(body)
    await legacy.table('dailyStatuses').add(status)
    await legacy.table('healthNutritionDaily').add(nutrition)
    await legacy.table('healthActivityDaily').add(activity)
    await legacy.table('photos').add({id:'photo',blob:new Blob(['legacy-photo'],{type:'image/jpeg'})})
  } finally {legacy.close()}
  await db.open()
  expect(await db.foodEntries.get(row.id)).toEqual({...old,externalId:version === 1 ? null : 'original-id',exportedBefore:true,trans_fat:null})
  expect(await db.userSettings.get('settings')).toEqual({...settings,goalHistory:[{date:settings.goalsSince,savedAt:null,plan:settings.plan,goals:{...settings.goals,trans_fat:null},addedSugar:null}],addedSugar:null,goals:{...goals,trans_fat:null}})
  expect(await db.foodTemplates.get('favorite')).toEqual({...template,trans_fat:null})
  expect(await db.bodyMeasurements.get('body')).toEqual(body)
  expect(await db.dailyStatuses.get(date)).toEqual(status)
  expect(await db.healthNutritionDaily.get('nutrition')).toEqual(nutrition)
  expect(await db.healthActivityDaily.get('activity')).toEqual(activity)
  const photo = await db.photos.get('photo')
  expect(photo && await photoBlob(photo).text()).toBe('legacy-photo')
})

it('uses Taipei measurement dates to identify backfilled records', async () => {
  const {isBackfilledMeasurement,bodySchema} = await import('../src/domain')
  const body = bodySchema.parse({id:'example',date:'2026-12-14',recordedAt:'2026-12-14T17:00:00Z',notes:'',calculatedBMI:false,calculatedRatio:false})
  expect(isBackfilledMeasurement(body)).toBe(true)
})

it('保存台灣日期的完整目標快照，並以正式無目標模式中止前一組目標', async () => {
  const {activeGoal,confirmGoals,goalHistory} = await import('../src/nutrition-goals')
  const initial = {...defaults,plan:'自訂' as const,goalsSince:'2026-12-19',goals:{...empty(),calories:2100}}
  const save = (settings:typeof initial,calories:number,at:string) =>
    confirmGoals(settings,{...settings,goals:{...settings.goals,calories}},at) as typeof initial
  const intermediate = save(initial,1950,'2026-12-21T16:00:00Z')
  const final = save(save(intermediate,1900,'2026-12-22T03:00:00Z'),1800,'2026-12-24T16:00:00Z')
  expect(goalHistory(final).map(row => [row.date,row.goals.calories])).toEqual([['2026-12-19',2100],['2026-12-22',1900],['2026-12-25',1800]])
  expect(['18','19','21','22','24','25'].map(day => activeGoal(final,'calories','2026-12-'+day,'2026-12-25'))).toEqual([null,2100,2100,1900,1900,1800])
  const stopped = confirmGoals(final,{...final,plan:'單純飲食紀錄'},'2026-12-25T16:01:00Z')
  expect(activeGoal(stopped,'calories','2026-12-26')).toBeNull()
  expect(activeGoal(stopped,'calories','2026-12-25')).toBe(1800)
})

it('舊版設定重開只遷移一次，完整與輕量備份保留歷史且無效備份不覆蓋', async () => {
  const legacy = {...defaults,plan:'自訂' as const,goalsSince:'2026-12-19',goals:{...empty(),calories:2100}}
  await db.userSettings.put(legacy)
  for (let i = 0; i < 2; i++) {
    db.close()
    await db.open()
    expect((await db.userSettings.get('settings'))?.goalHistory).toMatchObject([{date:'2026-12-19',savedAt:null,goals:{calories:2100}}])
  }
  const {confirmGoals} = await import('../src/nutrition-goals')
  const current = confirmGoals(legacy,{...legacy,goals:{...legacy.goals,calories:1900}},'2026-12-22T03:00:00Z')
  await db.userSettings.put(current)
  const incoming = confirmGoals(current,{...current,goals:{...current.goals,calories:1800}},'2026-12-22T04:00:00Z')
  const backup = JSON.parse(await createBackup(true,db))
  backup.data.userSettings = [incoming]
  await restoreBackup(JSON.stringify(backup),'merge',db)
  const merged = {...incoming,goalHistory:[...(incoming.goalHistory ?? [])].reverse()}
  expect(await db.userSettings.get('settings')).toMatchObject(merged)
  const light = await createBackup(false,db)
  expect(inspectBackup(light).data.userSettings[0]?.goalHistory).toEqual(merged.goalHistory)
  await restoreBackup(light,'replace',db)
  backup.data.userSettings[0].goalHistory.push(incoming.goalHistory?.[0])
  await expect(restoreBackup(JSON.stringify(backup),'replace',db)).rejects.toThrow()
  expect(await db.userSettings.get('settings')).toMatchObject(merged)
})

it('收藏使用正式食物資料，並行操作、備份及取消保留同一筆食物', async () => {
  const {reuseFood,setFoodFavorite} = await import('../src/food-library-data')
  const row = {...newFood('2026-12-16','早餐'),food:'茶飲',quantity:1,unit:'杯',calories:0,protein:null,time:'09:30',notes:'當次備註',advice:'本次建議',photoId:'photo'}
  await db.foodEntries.put(row)
  await Promise.all([setFoodFavorite(row,undefined,true,db),setFoodFavorite(row,undefined,true,db)])
  const [template] = await db.foodTemplates.toArray()
  expect(await db.foodTemplates.count()).toBe(1)
  expect(template).toMatchObject({favorite:true,calories:0,protein:null,quantity:1,unit:'杯'})
  expect(template).not.toHaveProperty('date')
  const draft = reuseFood(row,'2026-12-15')
  expect(draft).toMatchObject({date:'2026-12-15',time:null,meal:'',photoId:null,notes:'',advice:'',exportedBefore:false})
  expect(draft.id).not.toBe(row.id)
  const raw = await createBackup(false,db)
  await setFoodFavorite({...template,quantity:2,calories:30},template.id,true,db)
  expect(await db.foodTemplates.count()).toBe(2)
  expect(await db.foodTemplates.get(template.id)).toEqual(template)
  await setFoodFavorite(template,template.id,false,db)
  expect(await db.foodTemplates.get(template.id)).toMatchObject({favorite:false})
  await restoreBackup(raw,'replace',db)
  expect(await db.foodTemplates.get(template.id)).toEqual(template)
  expect(await db.foodEntries.get(row.id)).toEqual({...row,photoId:null})
  await expect(setFoodFavorite({...row,quantity:null},undefined,true,db)).rejects.toThrow()
})

it('最近食用以實際日期排序且不混合同名配方，使用固定基準換算', async () => {
  const {recentFoods,recalculatePortion} = await import('../src/food-library-data')
  const base = {...newFood('2026-12-16'),food:'鮪魚飯糰',quantity:1,unit:'個',calories:270.123456,protein:10,carbs:40,fat:8,sodium:0}
  const other = {...newFood('2026-12-15'),...base,id:'other',date:'2026-12-15',fat:5}
  expect(recentFoods([{...base,id:'old',date:'2026-12-14'},other,base],'鮪魚').map(row => row.id)).toEqual([base.id,'other'])
  for (const factor of [2,0.5,1]) {
    expect(recalculatePortion(base,factor,'個')).toMatchObject({calories:270.123456*factor,protein:10*factor,carbs:40*factor,fat:8*factor,sodium:0,fiber:null})
  }
  expect(recalculatePortion(base,300,'g')).toBeUndefined()
  expect(recalculatePortion({...base,quantity:0},2,'個')).toBeUndefined()
  expect(recalculatePortion({...base,unit:'公克',quantity:500},1,'公斤')).toMatchObject({protein:20})
})

it('R27 匯出逐日正式營養目標、同日最新快照及僅紀錄模式', async () => {
  const {activeGoal,confirmGoals,dailyGoalReference} = await import('../src/nutrition-goals')
  const first = confirmGoals(defaults,{...defaults,plan:'自訂',goals:{...empty(),calories:2100,sugar:40},addedSugar:0},'2026-12-20T16:00:00Z')
  const second = confirmGoals(first,{...first,goals:{...first.goals,calories:1900}},'2026-12-22T03:00:00Z')
  const final = confirmGoals(second,{...second,goals:{...second.goals,calories:1800}},'2026-12-22T04:00:00Z')
  const stopped = confirmGoals(final,{...final,plan:'單純飲食紀錄'},'2026-12-24T16:00:00Z')
  const reference = (day:string) => dailyGoalReference(stopped,day,'2026-12-26')
  expect(reference('2026-12-20')).toBeNull()
  expect(reference('2026-12-21')).toMatchObject({mode:'自訂',effective_from:'2026-12-21',targets:{calories:2100,sugar:40,fiber:null},added_sugar_g:0})
  expect(reference('2026-12-24')).toMatchObject({effective_from:'2026-12-22',targets:{calories:1800}})
  expect(reference('2026-12-25')).toEqual({mode:'單純飲食紀錄',effective_from:'2026-12-25',targets:null,added_sugar_g:null})
  for (const day of ['2026-12-20','2026-12-21','2026-12-22','2026-12-24','2026-12-25']) {
    expect(reference(day)?.targets?.calories ?? null).toBe(activeGoal(stopped,'calories',day,'2026-12-26'))
  }
})

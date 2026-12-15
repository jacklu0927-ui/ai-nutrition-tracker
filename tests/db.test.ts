import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createBackup, importHealth, NutritionDB, restoreBackup, saveFoodBatch, selectDaily } from '../src/db'
import { newFood, parseFood, parseHealth, states, total } from '../src/domain'

let db:NutritionDB
beforeEach(() => {db = new NutritionDB('test-' + crypto.randomUUID())})
afterEach(async () => {await db.delete()})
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
  expect(selectDaily(records,['calories'],'2026-12-14').calories?.calories).toBe(103)
  expect(total(await db.foodEntries.toArray()).calories).toBe(103)
  expect(await db.foodEntries.count()).toBe(1)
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
it('身體與活動匯入保留來源與指紋，活動來源不相加', async () => {
  const data = batch({body_measurements:[{date:'2026-12-14',weight_kg:70,source:'秤'}],activity_daily:[
    {date:'2026-12-14',steps:300,source:'手錶',method:'estimate'},
    {date:'2026-12-14',steps:200,source:'手機',method:'selected_source'},
  ],samples:[{date:'2026-12-14',source:'手錶',metric:'steps',unit:'步',value:350,sample_id:'stable'}]})
  await importHealth(data,db)
  await importHealth(data,db)
  expect(await db.bodyMeasurements.count()).toBe(1)
  expect(await db.healthSamples.count()).toBe(1)
  expect(selectDaily(await db.healthActivityDaily.toArray(),['steps'],'2026-12-14').steps?.steps).toBe(200)
  expect((await db.healthImportHistory.toArray())[0].approximate).toBe(true)
})
it('整批匯入碰到重複時回滾，經確認後可另存一筆', async () => {
  const entries = parseFood('[{"food":"測試","calories":103},{"food":"測試","calories":103}]')
  await expect(saveFoodBatch(entries,false,db)).rejects.toThrow('重複')
  expect(await db.foodEntries.count()).toBe(0)
  await saveFoodBatch(entries,true,db)
  expect(await db.foodEntries.count()).toBe(2)
  expect(await db.importHistory.count()).toBe(1)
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
  expect(await (await db.photos.get('photo'))?.blob.text()).toBe('fixture')
  const invalid = JSON.parse(full)
  invalid.data.photos = []
  await expect(restoreBackup(JSON.stringify(invalid),'replace',db)).rejects.toThrow()
  expect(await db.foodEntries.count()).toBe(1)
})
it('v1 到 v3 migration 保留飲食、舊匯出確認及照片索引', async () => {
  const legacy = new Dexie(db.name)
  legacy.version(1).stores({foodEntries:'id,date,meal,source,exportState,photoId'})
  await legacy.open()
  const row = {...newFood(),food:'舊資料',exportState:states[3]}
  const {externalId: _legacyId,exportedBefore: _legacyExport,trans_fat: _legacyFat,...old} = row
  await legacy.table('foodEntries').add(old)
  legacy.close()
  await db.open()
  expect(await db.foodEntries.get(row.id)).toMatchObject({food:'舊資料',externalId:null,exportedBefore:true,trans_fat:null,exportState:states[3]})
})

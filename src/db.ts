import Dexie, { type Table } from 'dexie'
import { z } from 'zod'
import { aiBodyRecordSchema } from './ai-body'
import { goalHistory,mergeGoalHistory } from './nutrition-goals'
import {
  activityRow, bodyInput, bodyKeys, bodySchema, dbPhotoSchema, defaults, possibleFoodImportDuplicate, foodSchema, id, appleKeys, labSchema,
  mealGroupSchema, mealPlacementSchema, now, rangeSchema, readJson, sampleSchema, settingsSchema, stamp, states, supportedHealthSample, statusSchema, templateSchema, nutritionRow,
  type Body, type Food, type HealthImport, type Lab, type Settings, type Template, type Range, type MealPlacement,
} from './domain'

const snapshotMeta = z.object({ id: z.string().min(1), exportedAt: stamp, range: rangeSchema })
const nutritionSnapshot = nutritionRow.extend(snapshotMeta.shape)
const activitySnapshot = activityRow.extend(snapshotMeta.shape)
const healthSample = sampleSchema.extend({ id: z.string().min(1) })
const importLog = z.object({ id: z.string().min(1), at: stamp, count: z.number().int().nonnegative() })
const healthLog = importLog.extend({ timezone: z.literal("Asia/Taipei").optional(), range: rangeSchema, exportedAt: stamp, sources: z.array(z.string()), unsupported: z.array(z.string()), approximate: z.boolean() })
const exportLog = z.object({ id: z.string().min(1), at: stamp, foodId: z.string().min(1), state: z.enum(states) })
type Photo = z.infer<typeof dbPhotoSchema> | {id:string,bytes:ArrayBuffer,mime:string}
export function photoBlob(photo:Photo) {
  return 'blob' in photo ? photo.blob : new Blob([photo.bytes],{type:photo.mime})
}
type Status = z.infer<typeof statusSchema>
export type NutritionDay = z.infer<typeof nutritionSnapshot>
export type ActivityDay = z.infer<typeof activitySnapshot>

const baseStores = {
  foodEntries: 'id,date,meal,source,exportState,photoId', foodTemplates: 'id,food,favorite',
  bodyMeasurements: 'id,date,source', medicalCheckups: 'id,date,item,photoId',
  healthNutritionDaily: 'id,date,[date+source]', healthActivityDaily: 'id,date,[date+source]',
  healthSamples: 'id,date,metric,source', healthImportHistory: 'id,at', healthExportHistory: 'id,foodId,at',
  dailyStatuses: 'date', userSettings: 'id', photos: 'id', importHistory: 'id,at',
}
export const DB_VERSION = 3
export class NutritionDB extends Dexie {
  foodEntries!: Table<Food, string>
  foodTemplates!: Table<Template, string>
  bodyMeasurements!: Table<Body, string>
  medicalCheckups!: Table<Lab, string>
  healthNutritionDaily!: Table<NutritionDay, string>
  healthActivityDaily!: Table<ActivityDay, string>
  healthSamples!: Table<z.infer<typeof healthSample>, string>
  healthImportHistory!: Table<z.infer<typeof healthLog>, string>
  healthExportHistory!: Table<z.infer<typeof exportLog>, string>
  dailyStatuses!: Table<Status, string>
  userSettings!: Table<Settings, string>
  photos!: Table<Photo, string>
  importHistory!: Table<z.infer<typeof importLog>, string>

  constructor(name = 'ai-nutrition-tracker') {
    super(name)
    this.version(1).stores(baseStores)
    this.version(2).stores({ foodEntries: baseStores.foodEntries + ',externalId,updatedAt' }).upgrade(async tx => {
      await tx.table('foodEntries').toCollection().modify(food => {
        food.externalId ??= null
        food.exportedBefore ??= food.exportState === states[3]
      })
    })
    this.version(DB_VERSION).stores({}).upgrade(async tx => {
      await tx.table('foodEntries').toCollection().modify(row => {row.trans_fat ??= null})
      await tx.table('foodTemplates').toCollection().modify(row => {row.trans_fat ??= null})
      await tx.table('userSettings').toCollection().modify(row => {
        if (row.goals) row.goals.trans_fat ??= null
        row.addedSugar ??= null
      })
    })
    this.on('ready', () => this.transaction('rw',this.userSettings,async () => {
      const settings = await this.userSettings.get('settings')
      if (settings) {
        const migrated = withGoalHistory(settings)
        if (migrated !== settings) await this.userSettings.put(migrated)
      }
    }), true)
  }
}
export const db = new NutritionDB()

function withGoalHistory(settings:Settings):Settings {
  if (settings.goalHistory) return settings
  const history = goalHistory(settings)
  return history.length ? {...settings,goalHistory:history} : settings
}

export async function setDailyCompleted(date: string, completed: boolean) {
  const status = statusSchema.parse({date, completed})
  await db.transaction('rw', db.foodEntries, db.dailyStatuses, async () => {
    if (completed && !await db.foodEntries.where('date').equals(date).count()) throw Error('請先新增當日飲食紀錄。')
    await db.dailyStatuses.put(status)
  })
}

async function reopenDays(database: NutritionDB, dates: string[]) {
  const completed = (await database.dailyStatuses.bulkGet([...new Set(dates)]))
    .filter((status): status is Status => status?.completed === true)
  await database.dailyStatuses.bulkPut(completed.map(status => ({...status, completed:false})))
  return completed.length > 0
}

function checkMealGroups(foods:Food[]) {
  const placements = new Map<string,string>()
  for (const food of foods) {
    if (!food.mealGroup) continue
    const {id,name,time} = food.mealGroup
    const placement = JSON.stringify([name,time,food.date,food.meal])
    if (placements.has(id) && placements.get(id) !== placement) throw Error('同一餐點的名稱、日期、時間或餐別不一致。')
    placements.set(id,placement)
  }
}

const mealMembers = (database:NutritionDB, groupId:string) =>
  database.foodEntries.filter(food => food.mealGroup?.id === groupId).toArray()

export async function groupFoods(ids:string[],name:string,database = db) {
  const selected = [...new Set(ids)]
  if (selected.length < 2) throw Error('請選擇至少兩筆飲食。')
  return database.transaction('rw',database.foodEntries,async () => {
    const foods = (await database.foodEntries.bulkGet(selected)).filter((food):food is Food => food != null)
    const first = foods[0]
    if (foods.length !== selected.length || foods.some(food => food.mealGroup || food.date !== first.date || food.meal !== first.meal)) {
      throw Error('只能合併同一天、同餐別的獨立飲食。')
    }
    const time = foods.flatMap(food => food.time ? [food.time] : []).sort()[0] ?? null
    const mealGroup = mealGroupSchema.parse({id:id(),name,time})
    await database.foodEntries.bulkPut(foods.map(food => ({...food,mealGroup})))
    return mealGroup.id
  })
}

export async function updateMealGroup(placement:MealPlacement,database = db) {
  const {date,meal,...mealGroup} = mealPlacementSchema.parse(placement)
  return database.transaction('rw',database.foodEntries,database.dailyStatuses,async () => {
    const foods = await mealMembers(database,mealGroup.id)
    if (!foods.length) throw Error('找不到這份餐點。')
    const timeChanged = foods[0].mealGroup?.time !== mealGroup.time
    const placementChanged = timeChanged || foods.some(food => food.date !== date || food.meal !== meal)
    await database.foodEntries.bulkPut(foods.map(food => ({
      ...food,date,meal,mealGroup,time:timeChanged ? mealGroup.time : food.time,
    })))
    return placementChanged && reopenDays(database,[date,...foods.map(food => food.date)])
  })
}

export async function detachMealFoods(groupId:string,foodId?:string,database = db) {
  await database.transaction('rw',database.foodEntries,async () => {
    const foods = (await mealMembers(database,groupId)).filter(food => !foodId || food.id === foodId)
    await database.foodEntries.bulkPut(foods.map(({mealGroup: _group,...food}) => food))
  })
}

export async function deleteMealGroup(groupId:string,database = db) {
  return database.transaction('rw',[database.foodEntries,database.medicalCheckups,database.photos,database.dailyStatuses], async () => {
    const foods = await mealMembers(database,groupId)
    await database.foodEntries.bulkDelete(foods.map(food => food.id))
    for (const photo of new Set(foods.flatMap(food => food.photoId ? [food.photoId] : []))) await removeUnusedPhoto(photo,database)
    return reopenDays(database,foods.map(food => food.date))
  })
}

export async function saveFoodBatch(rows: Food[], allowDuplicates: boolean, database = db) {
  const validated = z.array(foodSchema).min(1).max(2000).parse(rows)
  checkMealGroups(validated)
  return database.transaction('rw', database.foodEntries, database.importHistory, database.dailyStatuses, async () => {
    const all = await database.foodEntries.toArray()
    const groupIds = new Map<string,string>()
    const accepted: Food[] = []
    for (const row of validated) {
      if (!allowDuplicates && [...all, ...accepted].some(other => possibleFoodImportDuplicate(row, other))) {
        throw Error('發現可能重複的紀錄，請確認後再匯入')
      }
      if (row.mealGroup && !groupIds.has(row.mealGroup.id)) groupIds.set(row.mealGroup.id,id())
      const mealGroup = row.mealGroup && {...row.mealGroup,id:groupIds.get(row.mealGroup.id)!}
      accepted.push({ ...row, mealGroup, id: id() })
    }
    await database.foodEntries.bulkAdd(accepted)
    await database.importHistory.add({id: id(), at: now(), count: accepted.length})
    return reopenDays(database, accepted.map(row => row.date))
  })
}

export async function recordExport(foodId: string, state: Food['exportState']) {
  await db.transaction('rw', db.foodEntries, db.healthExportHistory, async () => {
    const food = await db.foodEntries.get(foodId)
    if (!food) throw Error('找不到飲食紀錄')
    if ((state === states[3] || state === states[4]) && food.exportState !== states[2]) throw Error('這筆飲食目前沒有待確認的寫入。')
    const at = now()
    await db.foodEntries.update(foodId, {exportState: state, exportedBefore: food.exportedBefore || state === states[3],
      ...(state === states[3] ? {exportConfirmedAt:at} : {}), updatedAt: at})
    await db.healthExportHistory.add({id: id(), at, foodId, state})
  })
}

export async function saveWithPhoto(table: 'foodEntries' | 'medicalCheckups', row: Food | Lab, blob?: Blob) {
  const collection: Table<Food | Lab, string> = db.table(table)
  const bytes = blob && await blob.arrayBuffer()
  return db.transaction('rw', [db.foodEntries, db.medicalCheckups, db.photos, db.dailyStatuses], async () => {
    const stored = await collection.get(row.id)
    const previous = stored?.photoId
    const photoId = blob ? id() : row.photoId
    if (!blob && photoId && !await db.photos.get(photoId)) throw Error('找不到原照片，請移除照片後再儲存')
    const exportStatus = stored && 'exportState' in stored ? {exportState:stored.exportState,exportedBefore:stored.exportedBefore,exportConfirmedAt:stored.exportConfirmedAt} : {}
    let placement = {}
    if (table === 'foodEntries' && 'food' in row) {
      const group = stored && 'food' in stored ? stored.mealGroup : row.mealGroup
      if (group) {
        const anchor = stored && 'food' in stored ? stored : (await mealMembers(db,group.id))[0]
        if (!anchor) throw Error('找不到這份餐點。請關閉編輯後再試。')
        placement = {date:anchor.date,meal:anchor.meal,mealGroup:anchor.mealGroup}
      } else placement = {mealGroup:undefined}
    }
    const validated = (table === 'foodEntries' ? foodSchema : labSchema).parse({ ...row, ...placement, ...exportStatus, photoId })
    if (blob && bytes && photoId) await db.photos.add({id: photoId, bytes, mime:blob.type})
    await collection.put(validated)
    if (previous && previous !== photoId) await removeUnusedPhoto(previous)
    return table === 'foodEntries' && reopenDays(db, stored ? [stored.date, validated.date] : [validated.date])
  })
}
export async function deleteWithPhoto(table: 'foodEntries' | 'medicalCheckups', key: string) {
  const collection: Table<Food | Lab, string> = db.table(table)
  return db.transaction('rw', [db.foodEntries, db.medicalCheckups, db.photos, db.dailyStatuses], async () => {
    const old = await collection.get(key)
    await collection.delete(key)
    if (old?.photoId) await removeUnusedPhoto(old.photoId)
    return table === 'foodEntries' && !!old && reopenDays(db, [old.date])
  })
}
async function removeUnusedPhoto(photoId: string,database = db) {
  const foodCount = await database.foodEntries.where('photoId').equals(photoId).count()
  const labCount = await database.medicalCheckups.where('photoId').equals(photoId).count()
  if (!foodCount && !labCount) await database.photos.delete(photoId)
}

type Snapshot = NutritionDay | ActivityDay
const completenessRank = { partial: 0, unknown: 1, complete: 2 } as const
const methodRank = { estimate: 0, selected_source: 1, daily_total: 2 } as const
export function compareSnapshots(a: Snapshot, b: Snapshot) {
  return completenessRank[a.completeness] - completenessRank[b.completeness]
    || methodRank[a.method] - methodRank[b.method]
    || Date.parse(a.exportedAt) - Date.parse(b.exportedAt)
    || a.source.localeCompare(b.source)
}
export function selectDaily<T extends Snapshot, K extends keyof T>(rows: T[], fields: readonly K[], date: string, source?: string) {
  const ordered = rows.filter(r => r.date === date && (!source || r.source === source)).sort((a,b) => compareSnapshots(b,a))
  return Object.fromEntries(fields.map(k => [k, ordered.find(row => row[k] != null) ?? null])) as Record<K, T | null>
}
export async function importHealth(input: HealthImport, database = db) {
  const batch = {...input, activity_daily:[], samples:input.samples.filter(row => supportedHealthSample(row.metric))}
  const exportedAt = batch.exported_at
  const range = batch.range
  const nutritionRows = batch.nutrition_daily.filter(row => appleKeys.some(key => row[key] != null))
  const bodyRows = batch.body_measurements.filter(row => bodyKeys.some(key => row[key] != null))
  const records = [...nutritionRows,...bodyRows,...batch.samples]
  const counts = {added:0,updated:0,skipped:input.nutrition_daily.length + input.activity_daily.length + input.body_measurements.length + input.samples.length - records.length,duplicate:false}
  if (!records.length) return counts
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(batch)))
  const importId = 'apple:' + Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,'0')).join('')
  return database.transaction('rw', [
    database.healthNutritionDaily, database.bodyMeasurements,
    database.healthSamples, database.healthImportHistory,
  ], async () => {
    if (await database.healthImportHistory.get(importId)) return {...counts,duplicate:true,skipped:counts.skipped + records.length}
    for (const row of nutritionRows) {
      counts[await upsertSnapshot(database.healthNutritionDaily, row, appleKeys, {exportedAt, range})]++
    }
    for (const row of bodyRows) counts[await upsertBodyMeasurement(database,row,'apple:')]++
    for (const row of batch.samples) {
      const fingerprint = JSON.stringify([row.date, row.time ?? null, row.value, row.unit])
      const next = {...row,id:JSON.stringify([row.source,row.metric,row.sample_id ?? fingerprint])}
      counts[await writeHealthRecord(database.healthSamples,next,await database.healthSamples.get(next.id))]++
    }
    if (!counts.added && !counts.updated) return counts
    await database.healthImportHistory.add({
      id: importId, at: now(), count: counts.added + counts.updated, range, exportedAt, timezone:batch.timezone,
      sources: [...new Set(records.map(r => r.source))], unsupported: batch.unsupported,
      approximate: [...bodyRows, ...batch.samples].some(r => !r.sample_id) ||
        nutritionRows.some(r => r.method !== 'daily_total' || r.completeness !== 'complete'),
    })
    return counts
  })
}

async function upsertBodyMeasurement(database:typeof db,row:z.output<typeof bodyInput>,prefix:string) {
  const fingerprint = JSON.stringify([row.date, row.time ?? null, ...Object.entries(row).filter(([key]) => !['date', 'time', 'sample_id', 'source'].includes(key))])
  const baseId = prefix + JSON.stringify([row.source, row.sample_id ?? fingerprint])
  let previous = await database.bodyMeasurements.get(baseId)
  let measurementId = baseId
  if (previous && (previous.date !== row.date || (previous.time != null && row.time != null && previous.time !== row.time))) {
    measurementId = prefix + JSON.stringify([row.source,row.sample_id,row.date,row.time ?? null])
    previous = await database.bodyMeasurements.get(measurementId)
  }
  const readings = Object.fromEntries(bodyKeys.filter(key => row[key] != null).map(key => [key,row[key]]))
  const next = bodySchema.parse({
    notes:'',calculatedBMI:false,calculatedRatio:false,
    ...row,...previous,...readings,time:row.time ?? previous?.time ?? null,id:measurementId,
  })
  return writeHealthRecord(database.bodyMeasurements,next,previous)
}

export async function importAIBody(rows:unknown[],database = db) {
  const valid = z.array(aiBodyRecordSchema.refine(row => bodyKeys.some(key => row[key] != null),'至少需要一項測量數值')).min(1).max(2000).parse(rows)
  return database.transaction('rw',database.bodyMeasurements,async () => {
    const counts = {added:0,updated:0,skipped:0}
    for (const row of valid) counts[await upsertBodyMeasurement(database,row,'body-ai:')]++
    return counts
  })
}

async function writeHealthRecord<T>(table:Table<T,string>,next:T,previous:T|undefined): Promise<'added'|'updated'|'skipped'> {
  if (previous && JSON.stringify(previous) === JSON.stringify(next)) return 'skipped'
  await table.put(next)
  return previous ? 'updated' : 'added'
}

async function upsertSnapshot<T extends Snapshot>(
  table: Table<T, string>, row: Omit<T, 'id' | 'range' | 'exportedAt'>,
  metrics: readonly (keyof typeof row)[], context: Pick<T, 'range' | 'exportedAt'>,
) {
  const recordedMetrics = metrics.filter(key => row[key] != null)
  const newKey = JSON.stringify([row.date, row.source, context.range.start, context.range.end, row.completeness, row.method, recordedMetrics])
  const previous = await table.get(newKey)
  const next = { ...row, ...context, id: newKey } as T
  if (previous && compareSnapshots(next, previous) <= 0) return 'skipped' as const
  return writeHealthRecord(table,next,previous)
}

const photoWire = z.object({id: z.string().min(1), mime: z.enum(['image/jpeg', 'image/png', 'image/webp']), base64: z.base64()})
const backupFood = foodSchema.extend({exportedBefore:z.boolean().optional()}).transform(row => ({
  ...row, exportedBefore:row.exportedBefore ?? (row.exportState === states[3]),
}))
const backupData = z.object({
  foodEntries: z.array(backupFood), foodTemplates: z.array(templateSchema), bodyMeasurements: z.array(bodySchema),
  medicalCheckups: z.array(labSchema), healthNutritionDaily: z.array(nutritionSnapshot), healthActivityDaily: z.array(activitySnapshot),
  healthSamples: z.array(healthSample), healthImportHistory: z.array(healthLog), healthExportHistory: z.array(exportLog),
  dailyStatuses: z.array(statusSchema), userSettings: z.array(settingsSchema).max(1),
  photos: z.array(photoWire), importHistory: z.array(importLog),
}).superRefine((data, ctx) => {
  try {checkMealGroups(data.foodEntries)} catch (error) {
    ctx.addIssue({code:'custom',path:['foodEntries'],message:(error as Error).message})
  }
  const photoIds = new Set(data.photos.map(p => p.id))
  if ([...data.foodEntries, ...data.medicalCheckups].some(r => r.photoId && !photoIds.has(r.photoId))) {
    ctx.addIssue({code: 'custom', path: ['photos'], message: '備份缺少紀錄引用的照片'})
  }
  for (const [key, rows] of Object.entries(data)) {
    const ids = rows.map(row => 'id' in row ? row.id : row.date)
    if (new Set(ids).size !== ids.length) ctx.addIssue({code: 'custom', path: [key], message: '備份含有重複主鍵'})
  }
})
const backupSchema = z.object({
  schema_version: z.literal(1), database_version: z.number().int().min(1).max(DB_VERSION),
  type: z.literal('nutrition_tracker_backup'), created_at: stamp, data: backupData,
})
export const MAX_BACKUP = 96 * 1024 * 1024
const PHOTO_LIMIT = 5 * 1024 * 1024
export async function createBackup(includePhotos: boolean, database = db) {
  const schemas = backupData.shape
  const data: Record<string, unknown[]> = {}
  await database.transaction('r', database.tables, async () => {
    for (const key of Object.keys(schemas)) {
      data[key] = key === 'photos' && !includePhotos ? [] : key === 'userSettings'
        ? (await database.userSettings.toArray()).map(withGoalHistory) : await database.table(key).toArray()
    }
  })
  if (includePhotos) {
    let size = 0
    data.photos = await Promise.all((data.photos as Photo[]).map(async photo => {
      const {id} = photo
      const blob = photoBlob(photo)
      if (blob.size > PHOTO_LIMIT) throw Error('備份中有照片超過單檔限制')
      size += blob.size
      if (size > MAX_BACKUP * 0.73) throw Error('照片總量超出備份限制，可改用輕量備份')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      for (let offset = 0; offset < bytes.length; offset += 16384) binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384))
      return {id, mime: blob.type, base64: btoa(binary)}
    }))
  } else {
    data.foodEntries = (data.foodEntries as Food[]).map(row => ({ ...row, photoId: null }))
    data.medicalCheckups = (data.medicalCheckups as Lab[]).map(row => ({ ...row, photoId: null }))
  }
  const json = JSON.stringify(backupSchema.parse({
    schema_version: 1, database_version: DB_VERSION, type: 'nutrition_tracker_backup', created_at: now(), data,
  }))
  if (new Blob([json]).size > MAX_BACKUP) throw Error('備份超過大小限制')
  return json
}
export function inspectBackup(raw: string) {
  const backup = backupSchema.parse(readJson(raw, MAX_BACKUP))
  backup.data.userSettings = backup.data.userSettings.map(withGoalHistory)
  const settings = backup.data.userSettings[0]
  if (settings?.goalsSince) {
    const latest = [...goalHistory(settings)].sort((a,b) => b.date.localeCompare(a.date))[0]
    if (!latest || latest.date !== settings.goalsSince || latest.plan !== settings.plan ||
      latest.addedSugar !== settings.addedSugar || JSON.stringify(latest.goals) !== JSON.stringify(settings.goals)) {
      throw Error('備份的目前營養目標與歷史不一致')
    }
  }
  return backup
}
export async function restoreBackup(raw: string, mode: 'merge' | 'replace', database = db) {
  const { data } = inspectBackup(raw)
  const photos = data.photos.map(row => {
    if (row.base64.length > Math.ceil(PHOTO_LIMIT / 3) * 4) throw Error('備份照片超過單檔限制')
    const decoded = Uint8Array.from(atob(row.base64), c => c.charCodeAt(0))
    if (decoded.length > PHOTO_LIMIT) throw Error('備份照片超過單檔限制')
    return { id: row.id, bytes:decoded.buffer, mime:row.mime }
  })
  await database.transaction('rw', database.tables, async () => {
    if (mode === 'replace') await Promise.all(database.tables.map(table => table.clear()))
    if (mode === 'merge') {
      const existingFoods = await database.foodEntries.toArray()
      const existingIds = new Set(existingFoods.map(food => food.id))
      checkMealGroups([...existingFoods,...data.foodEntries.filter(food => !existingIds.has(food.id))])
      for (const incoming of photos) {
        const existing = await database.photos.get(incoming.id)
        if (!existing) continue
        const blob = photoBlob(existing)
        if (blob.type !== incoming.mime || blob.size !== incoming.bytes.byteLength) throw Error('備份照片與現有照片的識別碼相同，但內容不同，無法合併。')
        const original = new Uint8Array('bytes' in existing ? existing.bytes : await Dexie.waitFor(blob.arrayBuffer()))
        const replacement = new Uint8Array(incoming.bytes)
        if (original.some((byte,index) => byte !== replacement[index])) throw Error('備份照片與現有照片的識別碼相同，但內容不同，無法合併。')
      }
    }
    for (const [key, rows] of Object.entries({ ...data, photos })) {
      const table = database.table(key)
      if (mode === 'replace') {
        await table.bulkPut(rows)
        continue
      }
      for (const row of rows) {
        const pk = 'id' in row ? row.id : row.date
        const present = await table.get(pk)
        if (!present) await table.add(row)
        else if (key === 'userSettings') await database.userSettings.put(mergeGoalHistory(settingsSchema.parse(present),settingsSchema.parse(row)))
      }
    }
  })
}
export function clearDatabase() {
  return db.transaction('rw', db.tables, () => Promise.all(db.tables.map(table => table.clear())))
}
export async function markBackup(at: string) {
  await db.transaction('rw', db.userSettings, async () => {
    await db.userSettings.put({ ...(await db.userSettings.get('settings') ?? defaults), backupAt: at })
  })
}

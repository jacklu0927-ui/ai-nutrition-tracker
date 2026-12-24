import { GuideButton } from './guide'
import { useReloadDraft } from './reload-guard'
import { useEffect, useId, useState, type CSSProperties, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, Bookmark, ChevronDown, MoreHorizontal, Star, Utensils } from 'lucide-react'
import {
  applePayload, unitLabel, possibleFoodImportDuplicate, empty, errorText, fmt, foodSchema, id, keys, names, newFood, now, nutrientColor,
  nutrition, previewFoodImport, type FoodImportDraft, shortcut, sources, states, templateSchema, today, validDate, displayUnit, total, fmtAmount,
  type Food, type Nutrient, type Settings, type Template,
} from './domain'
import { db, deleteWithPhoto, photoBlob, recordExport, saveFoodBatch, saveWithPhoto } from './db'
import { foodPrompt } from './food-prompt'
import { AIImportInput,AIImportLayout } from './ai-import'
import { clipboardWrite } from './files'
import { JsonClearButton, Empty, Field, Modal, Notice, NumberField, NutrientFields, PhotoField, Toggle, Warning, useConfirmation, useSubmit, type Notify } from './ui'
import { FoodNutrition } from './nutrition-view'
import { foodBasisKey, matchingFood, recentFoods, recalculatePortion, reuseFood, setFoodFavorite, templateDraft } from './food-library-data'

const available = (settings: Settings, meal: string) => [...new Set([meal, ...settings.meals.filter(m => !m.hidden).map(m => m.name)])].filter(Boolean)
const primaryNutrition = ['calories','protein','carbs','fat'] as const
const otherNutrition = keys.filter(key => !primaryNutrition.some(primary => primary === key))
function FoodSource({value,change}:{value:string,change:(source:string)=>void}) {
  const list = useId()
  return <Field label="資料來源"><input required maxLength={160} list={list} value={value} onChange={e => change(e.target.value)}/>
    <datalist id={list}>{sources.map(source => <option key={source} value={source}/>)}</datalist></Field>
}
type Common = {settings:Settings, close:()=>void, notify:Notify}
function revealInvalidFoodField(event:FormEvent<HTMLFormElement>) {
  if (!(event.target instanceof HTMLElement)) return
  for (let region = event.target.closest('details'); region; region = region.parentElement?.closest('details') ?? null) region.open = true
}
function FoodBasics({food,settings,change,grouped}: {food:FoodImportDraft,settings:Settings,change:(patch:Partial<Food>)=>void,grouped?:boolean}) {
  return <>
    <Field label="食物名稱"><input required maxLength={160} value={food.food} onChange={e => change({food:e.target.value})} placeholder="例如：無糖豆漿"/></Field>
    <div className="form-grid food-basic-fields">
      <Field label="日期"><span className="food-date-input"><span aria-hidden="true">{food.date ? food.date.replaceAll('-','/') : '選擇日期'}</span>
        <input aria-label="日期" required disabled={grouped} type="date" value={food.date ?? ''} onClick={e => {try {e.currentTarget.showPicker?.()} catch { /* native picker */ }}} onChange={e => change({date:e.target.value})}/>
      </span></Field>
      <Field label="時間（可留空）"><span className="food-date-input"><span aria-hidden="true">{food.time ?? '選擇時間'}</span>
        <input aria-label="時間（可留空）" type="time" value={food.time ?? ''} onClick={e => {try {e.currentTarget.showPicker?.()} catch { /* native picker */ }}} onChange={e => change({time:e.target.value || null})}/>
      </span></Field>
      <Field label="餐別"><select disabled={grouped} value={food.meal} onChange={e => change({meal:e.target.value})}><option value="">未指定餐別</option>{available(settings,food.meal).map(m => <option key={m}>{m}</option>)}</select></Field>
      <div className="form-grid food-portion"><NumberField label="份量" value={food.quantity} change={quantity => change({quantity})} positive/>
      <Field label="單位"><input value={food.unit} onChange={e => change({unit:e.target.value})} placeholder="份、g、ml"/></Field></div>
    </div>
  </>
}
export function FoodPreviewMetrics({food}:{food:Pick<Food,(typeof primaryNutrition)[number]>}) {
  return <dl className="food-preview-metrics">{primaryNutrition.map(key =>
    <div key={key} style={{'--nutrient':nutrientColor(key)} as CSSProperties}><dt>{names[key]}</dt><dd><strong>{fmt(food[key],key)}</strong>{food[key] != null && <> <small>{displayUnit(key)}</small></>}</dd></div>
  )}</dl>
}
function FavoriteStar({food,match,notify}: {food:Parameters<typeof setFoodFavorite>[0],match?:Template,notify:Notify}) {
  const [feedback,setFeedback] = useState('')
  const favorite = match?.favorite ?? false
  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(''),1600)
    return () => window.clearTimeout(timer)
  },[feedback])
  const save = useSubmit(async () => {
    setFeedback('')
    await setFoodFavorite(match ?? food,match?.id,!favorite)
    setFeedback(favorite ? '已取消收藏' : '已加入收藏')
    notify(favorite ? '已取消收藏' : '已加入收藏')
  })
  return <><button type="button" className="icon-button food-star" aria-label="收藏食物" aria-pressed={favorite}
    disabled={save.busy} onClick={() => void save.submit()}><Star size={20} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true"/></button>
    {feedback && <span className="food-star-feedback" role="status">{feedback}</span>}
    {save.error && <span className="food-star-error" role="alert">{save.error}</span>}
  </>
}
function OtherNutrition({food,change}: {food:Pick<Food,Nutrient>,change:(patch:Partial<Pick<Food,Nutrient>>)=>void}) {
  const count = otherNutrition.filter(key => food[key] != null).length
  return <details className="panel food-disclosure"><summary><span>其他營養</span><small>{count ? '已填 ' + count + ' 項' : '選填'}</small></summary>
    <NutrientFields value={food} change={change} fields={otherNutrition}/>
  </details>
}
export function FoodEditor({initial, settings, close, notify, persisted = false, ingest, libraryBasis}: Common & {initial:Food, persisted?:boolean, ingest:()=>void, libraryBasis?:Template|Food}) {
  const [food, setFood] = useState(initial)
  const [photo, setPhoto] = useState<Blob>()
  const [processing,setProcessing] = useState(false)
  const {confirm,confirmation} = useConfirmation()
  const change = (patch:Partial<Food>) => setFood(previous => ({...previous, ...patch}))
  const [manualFields,setManualFields] = useState<Nutrient[]>([])
  const [portionMessage,setPortionMessage] = useState('')
  const templates = useLiveQuery(() => db.foodTemplates.toArray(),[],[])
  const adjusted = libraryBasis && recalculatePortion(libraryBasis,food.quantity,food.unit)
  const unchanged = libraryBasis && food.food === libraryBasis.food && food.source === libraryBasis.source && food.estimated === libraryBasis.estimated
    && (adjusted ? keys.every(key => adjusted[key] === food[key]) : foodBasisKey(food) === foodBasisKey(libraryBasis))
  const favoriteBasis = unchanged ? libraryBasis : food
  const match = ('basis' in favoriteBasis ? templates.find(row => row.id === favoriteBasis.id && foodBasisKey(row) === foodBasisKey(favoriteBasis)) : undefined)
    ?? matchingFood(templates,favoriteBasis)
  const editNutrition = (patch:Partial<Food>) => {
    if (libraryBasis) setManualFields(fields => [...new Set([...fields,...keys.filter(key => Object.hasOwn(patch,key))])])
    change(patch)
  }
  const editBasics = (patch:Partial<Food>) => {
    if (!libraryBasis || (!Object.hasOwn(patch,'quantity') && !Object.hasOwn(patch,'unit'))) {change(patch);return}
    const next = {...food,...patch}
    const scaled = recalculatePortion(libraryBasis,next.quantity,next.unit)
    setPortionMessage(!scaled ? '無法依原始份量及單位換算，請核對營養數值。' : manualFields.length ? '已保留手動修改的營養數值。' : '')
    if (scaled) for (const key of manualFields) scaled[key] = food[key]
    change({...patch,...scaled})
  }
  const submit = useSubmit(async () => {
    const reopened = await saveWithPhoto('foodEntries', foodSchema.parse({...food, updatedAt:now()}), photo)
    notify((persisted ? '飲食紀錄已更新' : '飲食紀錄已儲存') + (reopened ? '，請重新確認受影響日期的飲食紀錄。' : ''))
    close()
  })
  const dirty = !!photo || JSON.stringify(food) !== JSON.stringify(initial)
  useReloadDraft(dirty)
  const leave = async (next:()=>void) => {
    if (submit.busy) return
    if (!dirty) {next();return}
    if (await confirm({title:'放棄變更',message:'這次輸入的內容尚未儲存，確定要離開？',accept:'放棄變更',danger:true})) next()
  }
  return <><Modal title={persisted ? '編輯飲食' : '新增飲食'} page editor submitId="food-editor" saving={submit.busy || processing} action={libraryBasis && <span className="editor-star"><FavoriteStar food={favoriteBasis} match={match} notify={notify}/></span>} close={() => void leave(close)}>
    <form className="stack food-editor" id="food-editor" onSubmit={submit.submit} onInvalidCapture={revealInvalidFoodField}>
      {!persisted && !food.mealGroup && <button className="button food-editor-import" type="button" onClick={() => void leave(ingest)}>匯入 AI 飲食紀錄 <ArrowRight size={16}/></button>}
      <section className="panel stack"><h2>基本資訊</h2>{food.mealGroup && <small>日期和餐別可在餐點詳細頁調整。</small>}<FoodBasics {...{food,settings}} change={editBasics} grouped={!!food.mealGroup}/>{portionMessage && <Notice>{portionMessage}</Notice>}</section>
      <section className="panel stack"><h2>主要營養</h2>
        <NutrientFields value={food} change={editNutrition} fields={primaryNutrition}/></section>
      <OtherNutrition food={food} change={editNutrition}/>
      <details className="panel food-disclosure"><summary>更多資訊</summary><div className="stack">
        <FoodSource value={food.source} change={source => change({source})}/>
        <h3>照片附件（選填）</h3><PhotoField photoId={food.photoId} blob={photo} processing={setProcessing} change={(blob, clear) => {setPhoto(blob); if (clear) change({photoId:null})}}/>
        <Toggle label="營養數值為估算" checked={food.estimated} change={estimated => change({estimated})}/>
        <Field label="飲食建議"><textarea rows={2} value={food.advice} onChange={e => change({advice:e.target.value})}/></Field>
        <Field label="備註"><textarea rows={2} value={food.notes} onChange={e => change({notes:e.target.value})}/></Field>
      </div></details>
      {persisted && <Notice>修改此紀錄後，Apple 健康中的樣本需另外更新。</Notice>}
      <Warning message={submit.error}/>
    </form>
  </Modal>{confirmation}</>
}
export function FoodImport({settings, close, notify}:Common) {
  const [raw, setRaw] = useState('')
  const [rows, setRows] = useState<FoodImportDraft[]>([])
  const [allow, setAllow] = useState(false)
  const [merge,setMerge] = useState(false)
  const [mealName,setMealName] = useState('')
  const existing = useLiveQuery(() => db.foodEntries.toArray(), [], [])
  const missingDate = rows.some(row => !validDate.safeParse(row.date).success)
  const suspect = rows.map((row,index) => {
    if (!row.date) return false
    const current = {...row,date:row.date}
    return existing.some(prior => possibleFoodImportDuplicate(current,prior)) ||
      rows.slice(0,index).some(prior => prior.date != null && possibleFoodImportDuplicate(current,{...prior,date:prior.date}))
  })
  const submit = useSubmit(async () => {
    if (missingDate) throw Error('請先選擇每筆紀錄的日期。')
    if (merge && rows.some(row => row.date !== rows[0].date || row.meal !== rows[0].meal)) {
      throw Error('合併的食物必須屬於同一天、同餐別。請調整明細或分別儲存。')
    }
    const time = rows[0].mealGroup ? rows[0].mealGroup.time : rows.find(row => row.time)?.time ?? null
    const mealGroup = merge ? {id:id(),name:mealName,time} : undefined
    const reopened = await saveFoodBatch(rows.map(row => foodSchema.parse({...row,mealGroup})), allow)
    notify('已匯入 ' + rows.length + ' 筆飲食' + (reopened ? '，請重新確認受影響日期的飲食紀錄。' : ''))
    close()
  })
  useReloadDraft(raw.length > 0 || rows.length > 0)
  const duplicateCount = suspect.filter(Boolean).length
  const phase = rows.length === 0 ? 0 : submit.busy ? 2 : 1
  return <AIImportLayout topic="food" title="匯入 AI 飲食紀錄" phase={phase} close={close}>
      {rows.length === 0 ? <AIImportInput raw={raw} setRaw={setRaw} parse={previewFoodImport} prompt={foodPrompt}
        instruction="將指令與餐點資料傳給 AI。可補充烹調方式、實際食用份量及未食用的部分，讓營養估算更準確。"
        accept={next => {setRows(next);setAllow(false);setMerge(!!next[0].mealGroup);setMealName(next[0].mealGroup?.name ?? '')}}/> : <form className="stack" onSubmit={submit.submit} onInvalidCapture={revealInvalidFoodField}>
        <div className="import-review between wrap">
          <div><h2>預覽 {fmt(rows.length,'count')} 筆飲食</h2>{duplicateCount > 0 && !allow && <p className="muted">{fmt(duplicateCount,'count')} 筆待確認重複</p>}</div>
          <button type="button" className="button" onClick={() => {setRows([]);setAllow(false)}}>返回 JSON</button>
          <JsonClearButton disabled={submit.busy} onClick={() => {setRows([]);setRaw('');setAllow(false)}}/>
        </div>
        {(rows.length > 1 || rows[0].mealGroup) && <section className="panel stack" aria-label="餐點儲存方式">
          <div className="segments">
            <button type="button" aria-pressed={!merge} onClick={() => setMerge(false)}>分別儲存</button>
            <button type="button" aria-pressed={merge} onClick={() => setMerge(true)}>合併為一份餐點</button>
          </div>
          {merge && <Field label="餐點名稱"><input required maxLength={160} value={mealName} onChange={event => setMealName(event.target.value)}/></Field>}
        </section>}
        {rows.map((row, i) => {
          const change = (patch:Partial<Food>) => {
            setRows(previous => previous.map((r,j) => {
              if (i === j) return {...r,...patch,date:patch.date === undefined ? r.date : patch.date || null}
              if (merge && row.mealGroup && patch.date && !r.date) return {...r,date:patch.date}
              return r
            }))
            setAllow(false)
          }
          return <section className="panel stack import-item" key={row.id}>
            <header className="import-item-heading"><small>第 {i + 1} 筆</small><h3>{row.food || '食物名稱未填'}</h3>
              <p className="muted">{[row.date ?? '日期待確認',row.time,row.meal || '未指定餐別',row.quantity == null ? null : fmt(row.quantity) + ' ' + unitLabel(row.unit),row.source].filter(Boolean).join(' · ')}</p>
            </header>
            <FoodPreviewMetrics food={row}/>
            {suspect[i] && <Warning message="發現可能重複的紀錄。若是修正已儲存的內容，請編輯原紀錄。"/>}
            <details className="food-disclosure import-edit" open={!row.date || undefined}><summary>編輯基本資料</summary><div className="stack">
              <FoodBasics food={row} {...{settings,change}}/>
              <FoodSource value={row.source} change={source => change({source})}/>
              <label className="check"><input type="checkbox" checked={row.estimated} onChange={e => change({estimated:e.target.checked})}/>營養數值為估算</label>
            </div></details>
            <details className="food-disclosure"><summary>完整營養資訊</summary><NutrientFields value={row} change={change}/></details>
            <details className="food-disclosure"><summary>備註與飲食建議 {Boolean(row.notes || row.advice) && <small>已填寫</small>}</summary><Field label="備註"><textarea rows={2} value={row.notes} onChange={e => change({notes:e.target.value})}/></Field><Field label="飲食建議"><textarea rows={2} value={row.advice} onChange={e => change({advice:e.target.value})}/></Field></details>
          </section>
        })}
        {suspect.some(Boolean) && <label className="check"><input type="checkbox" checked={allow} onChange={e => setAllow(e.target.checked)}/>確認可能重複的資料確實另有食用</label>}
        {missingDate && <Notice>請為日期待確認的紀錄選擇用餐日期。</Notice>}
        <Warning message={submit.error}/>
        <div className="import-save"><button className="button primary food-full-action" disabled={submit.busy || missingDate || (suspect.some(Boolean) && !allow)}>確認匯入 {fmt(rows.length,'count')} 筆</button></div>
      </form>}
  </AIImportLayout>
}
export function FoodThumbnail({photoId}:{photoId:string}) {
  const photo = useLiveQuery(() => db.photos.get(photoId),[photoId])
  return photo ? <LocalPhoto blob={photoBlob(photo)} thumbnail/> : null
}
export function FoodList({foods, open, openMeal, showMeal = true, thumbnails}: {foods:Food[], open:(row:Food)=>void, openMeal?:(id:string)=>void, showMeal?:boolean, thumbnails?:boolean}) {
  const groups = new Map<string,Food[]>()
  if (openMeal) for (const row of foods) {
    if (!row.mealGroup) continue
    const members = groups.get(row.mealGroup.id)
    if (members) members.push(row)
    else groups.set(row.mealGroup.id,[row])
  }
  return <div className="food-list">{foods.map(row => {
    const group = row.mealGroup
    if (openMeal && group) {
      const members = groups.get(group.id)!
      if (members[0] !== row) return null
      const sum = total(members)
      const photo = members.find(member => member.photoId)?.photoId
      const incomplete = keys.some(key => sum[key] != null && members.some(member => member[key] == null))
      return <button key={group.id} className="food-row meal-summary-row" onClick={() => openMeal(group.id)}>
        {photo && <FoodThumbnail photoId={photo}/>}
        <span className="food-meta"><strong>{group.name}</strong><small>{group.time ?? '時間未填'} · {fmt(members.length,'count')} 項食物{incomplete && ' · 含已知小計'}</small>
          <small>{(['protein','carbs','fat'] as const).map(key => names[key] + ' ' + fmtAmount(sum[key],key,displayUnit(key))).join(' · ')}</small></span>
        <span className="food-kcal">{fmtAmount(sum.calories,'calories','大卡')}</span>
      </button>
    }
    return <button key={row.id} className="food-row" onClick={() => open(row)}>
    {thumbnails && row.photoId && <FoodThumbnail photoId={row.photoId}/>}
    <span className="food-meta"><strong>{row.food}</strong><small>{[row.time ?? '時間未填', showMeal && row.meal, row.quantity == null ? '' : fmt(row.quantity) + ' ' + unitLabel(row.unit), row.estimated ? '估算' : ''].filter(Boolean).join(' · ')}</small></span>
    <span className="food-kcal">{fmt(row.calories,'calories')}{row.calories != null && <> <small>大卡</small></>}</span>
    </button>
  })}</div>
}
export function FoodDetails({food, settings, close, edit, copy, favorite, notify}:Common & {
  food:Food, edit:()=>void, copy:()=>void, favorite:()=>void,
}) {
  const [time, setTime] = useState(food.time ?? '')
  const [confirmed, setConfirmed] = useState(false)
  const [problem, setProblem] = useState('')
  const [recordProblem,setRecordProblem] = useState('')
  const [manual, setManual] = useState('')
  const [copyFailed,setCopyFailed] = useState(false)
  const {confirm,confirmation} = useConfirmation()
  const current = useLiveQuery(() => db.foodEntries.get(food.id), [food.id], food) ?? food
  const photo = useLiveQuery(() => current.photoId ? db.photos.get(current.photoId) : undefined, [current.photoId])
  const previous = current.exportedBefore || current.exportState === states[3]
  const matchingTemplate = useLiveQuery(async () => {
    const candidates = await db.foodTemplates.where('food').equals(current.food).toArray()
    return candidates.find(item => item.basis === 'portion' && item.source === current.source &&
      item.quantity === (current.quantity ?? 1) && item.unit === (current.unit || '份') && item.estimated === current.estimated &&
      keys.every(key => (item[key] ?? null) === (current[key] ?? null)))
  },[current])

  const checkTime = () => {
    if (!current.time && !confirmed) throw Error('請先確認 Apple 健康樣本時間')
    return applePayload(current, current.time ?? time)
  }
  const checkDuplicate = () => !previous || confirm({title:'再次寫入 Apple 健康',message:'這筆飲食曾確認寫入 Apple 健康。再次執行捷徑可能產生重複樣本。',accept:'繼續寫入'})
  const launch = async () => {
    await recordExport(food.id,states[2])
    window.location.href = shortcut(settings.writeShortcut)
  }
  const write = useSubmit(async () => {
    const payload = JSON.stringify(checkTime(),null,2)
    if (!await checkDuplicate()) return
    setProblem('')
    setManual(payload)
    setCopyFailed(false)
    try {await clipboardWrite(payload)} catch {
      setCopyFailed(true)
      setProblem('無法複製到剪貼簿。請先手動複製下方 JSON，再開啟捷徑。')
      return
    }
    await launch()
  })
  const manualLaunch = useSubmit(async () => {
    checkTime()
    if (!await checkDuplicate() || !await confirm({title:'開啟 Apple 健康捷徑',message:'已手動複製這筆飲食的 JSON？',accept:'開啟捷徑'})) return
    setProblem('')
    setCopyFailed(false)
    await launch()
  })
  const outcome = async (success:boolean) => {
    try {
      await recordExport(food.id,success ? states[3] : states[4])
      setProblem('')
      notify(success ? '已確認寫入 Apple 健康' : '已記錄未成功寫入')
    } catch (error) {setProblem(errorText(error))}
  }
  const timestamp = useLiveQuery(async () => {
    if (current.exportConfirmedAt) return current.exportConfirmedAt
    const history = await db.healthExportHistory.where('foodId').equals(food.id).toArray()
    return history.filter(item => item.state === states[3]).map(item=>item.at).sort().at(-1)
  },[current.exportConfirmedAt,food.id])
  const appleWrite = <details className="apple-write" data-pending={current.exportState === states[2]}>
        <summary className="quick-link"><strong>Apple 健康</strong><span className="pill">{current.exportState === states[3] ? '已確認寫入 Apple 健康' : current.exportState === states[0] ? '尚未寫入' : current.exportState}</span><ChevronDown size={16} aria-hidden="true"/></summary>
        <div className="stack apple-write-body">
        <GuideButton topic="apple" chapter={2}/>
        <small className="muted">樣本日期 {current.date}{current.time && ' · ' + current.time}</small>
        {timestamp && <p className="muted">上次確認：{new Date(timestamp).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</p>}
        {previous && <Notice>這筆曾確認寫入。再次寫入可能造成重複紀錄；編輯或刪除本機紀錄後，請到 Apple 健康手動處理對應樣本。</Notice>}
        {!current.time && <><Field label="Apple 健康樣本時間"><input type="time" value={time} onChange={e => {setTime(e.target.value);setConfirmed(false);setManual('');setCopyFailed(false)}}/></Field>
          <label className="check"><input type="checkbox" checked={confirmed} onChange={e => {setConfirmed(e.target.checked);setManual('');setCopyFailed(false)}}/>確認使用此樣本時間</label></>}
        {current.exportState !== states[2] && <button className="button primary food-full-action" disabled={write.busy || manualLaunch.busy} onClick={() => void write.submit()}>寫入 Apple 健康</button>}
        {current.exportState === states[2] && <div className="stack">
          <Notice>請在 Apple 健康核對這筆飲食。已成功寫入嗎？</Notice>
          <div className="button-row">
            <button className="button primary" onClick={() => void outcome(true)}>確認已成功寫入</button>
            <button className="button" onClick={() => void outcome(false)}>回報未寫入</button>
          </div>
          <a className="button" href={shortcut(settings.writeShortcut)} onClick={async event => {
            event.preventDefault()
            if (await confirm({title:'重新開啟捷徑',message:'請確認剪貼簿仍是這筆飲食的 JSON。重新執行可能造成重複紀錄。',accept:'重新開啟捷徑'})) window.location.href = shortcut(settings.writeShortcut)
          }}>捷徑未開啟？重新開啟捷徑</a>
          <button className="button plain" disabled={write.busy || manualLaunch.busy} onClick={() => void write.submit()}>寫入 Apple 健康</button>
        </div>}
        <details open={copyFailed || undefined}><summary>其他操作</summary>
          <button className="button" type="button" onClick={() => {
            try {setManual(JSON.stringify(checkTime(),null,2));setProblem('')} catch (error) {setProblem(errorText(error))}
          }}>顯示手動複製 JSON</button>
          {manual && <Field label="匯出 JSON（可手動複製）"><textarea className="code" rows={5} readOnly value={manual} onFocus={e => e.currentTarget.select()}/></Field>}
          {manual && <button className="button" disabled={manualLaunch.busy} onClick={() => void manualLaunch.submit()}>已手動複製，開啟捷徑</button>}
        </details>
        <Warning message={write.error || manualLaunch.error}/>
        <Warning message={problem}/>
        </div>
      </details>
  return <><Modal title={current.food} page close={close} action={<button className="button" onClick={edit}>編輯</button>}>
    <article className="stack food-details">
      <header className="food-page-heading">
        <p><time dateTime={current.date}>{current.date}</time> · {current.time ?? '時間未填'} · {current.meal || '未指定餐別'}</p>
        <h1>{current.food}</h1>
        <p>{[current.quantity == null ? '' : '份量 ' + fmt(current.quantity) + ' ' + unitLabel(current.unit),current.source,current.estimated && !current.source.includes('估算') ? '估算值' : ''].filter(Boolean).join(' · ')}</p>
      </header>
      {photo && <figure className="food-detail-photo"><LocalPhoto blob={photoBlob(photo)}/></figure>}

      <FoodNutrition food={current}/>
      {current.advice && <section className="panel food-advice"><h2>飲食建議</h2><p>{current.advice}</p></section>}
      {current.notes && <section className="panel food-notes"><h2>備註</h2><p>{current.notes}</p></section>}
      <section className="panel food-detail-actions">
        <h2>紀錄操作</h2>
        {appleWrite}
        <button className="quick-link" onClick={copy}>複製飲食 <ArrowRight size={16}/></button>
        <button className="quick-link" onClick={async () => {
          setRecordProblem('')
          if (!matchingTemplate) {favorite();return}
          try {
            await setFoodFavorite(matchingTemplate,matchingTemplate.id,!matchingTemplate.favorite)
            notify(matchingTemplate.favorite ? '已取消收藏' : '已加入收藏')
          } catch (error) {setRecordProblem(errorText(error))}
        }}>{matchingTemplate?.favorite ? '取消收藏' : '加入收藏'} <ArrowRight size={16}/></button>
        <button className="quick-link danger" onClick={async () => {
          setRecordProblem('')
          if (!await confirm({title:'刪除飲食',message:'刪除這筆本機飲食？Apple 健康中的樣本需另外管理。',accept:'確認刪除',danger:true})) return
          try {
            const reopened = await deleteWithPhoto('foodEntries', food.id)
            notify('已刪除飲食' + (reopened ? '，請重新確認受影響日期的飲食紀錄。' : ''))
            close()
          } catch (error) {setRecordProblem(errorText(error))}
        }}>刪除</button>
        <Warning message={recordProblem}/>
      </section>
    </article>
  </Modal>{confirmation}</>
}
export function LocalPhoto({blob,thumbnail}:{blob:Blob,thumbnail?:boolean}) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const address = URL.createObjectURL(blob)
    setUrl(address)
    return () => URL.revokeObjectURL(address)
  }, [blob])
  return url ? <img src={url} alt={thumbnail ? '' : '本機照片'} className={thumbnail ? 'food-thumbnail' : 'photo-preview'} loading={thumbnail ? 'lazy' : undefined}/> : null
}
export function duplicateFood(food:Food, date = today()): Food {
  return {...food, mealGroup:undefined, id:id(), date, time:null, source:'歷史紀錄', createdAt:now(), updatedAt:now(),
    exportState:states[0], exportedBefore:false, exportConfirmedAt:undefined, externalId:null}
}

function TemplateEditor({initial,existing,close,notify}: {initial:Template,existing:boolean,close:()=>void,notify:Notify}) {
  const [draft,setDraft] = useState(initial)
  const {confirm,confirmation} = useConfirmation()
  const patch = (values:Partial<Template>) => setDraft(current => ({...current,...values}))
  const save = useSubmit(async () => {
    const quantity = draft.basis === 'portion' ? draft.quantity : 100
    const unit = draft.basis === '100g' ? 'g' : draft.basis === '100ml' ? 'ml' : draft.unit
    await db.transaction('rw',db.foodTemplates,async () => {
      const current = existing ? await db.foodTemplates.get(initial.id) : undefined
      if (existing && !current) throw Error('這筆食物已刪除，請返回清單。')
      const favorite = current && draft.favorite === initial.favorite ? current.favorite : draft.favorite
      await db.foodTemplates.put(templateSchema.parse({...draft,quantity,unit,favorite}))
    })
    notify('食物已儲存')
    close()
  })
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  useReloadDraft(dirty)
  const leave = async () => {
    if (save.busy) return
    if (!dirty || await confirm({
      title:'放棄變更',message:'這次的食物資料尚未儲存。',accept:'放棄變更',danger:true,
    })) close()
  }
  return <><Modal title={existing ? '編輯自訂食物' : '新增自訂食物'} page editor submitId="template-editor"
    saving={save.busy} saveLabel="儲存食物" close={() => void leave()}>
    <form className="stack food-editor" id="template-editor" onSubmit={save.submit} onInvalidCapture={revealInvalidFoodField}>
      <section className="panel stack"><h2>基本資訊</h2>
        <Field label="食物名稱"><input required maxLength={160} value={draft.food} onChange={event => patch({food:event.target.value})}/></Field>
        <div className="form-grid food-basic-fields">
          <Field label="標示基準"><select value={draft.basis} onChange={event => patch({basis:event.target.value as Template['basis']})}><option value="portion">每份／指定份量</option><option value="100g">每 100 g</option><option value="100ml">每 100 ml</option></select></Field>
          <FoodSource value={draft.source} change={source => patch({source})}/>
          {draft.basis === 'portion' && <><NumberField label="標示份量" value={draft.quantity || null} positive change={quantity => patch({quantity:quantity ?? 0})}/>
            <Field label="標示單位"><input required maxLength={160} value={draft.unit} onChange={event => patch({unit:event.target.value})}/></Field></>}
        </div>
      </section>
      <section className="panel stack"><h2>主要營養</h2><NutrientFields value={draft} change={patch} fields={primaryNutrition}/></section>
      <OtherNutrition food={draft} change={patch}/>
      <section className="panel stack"><h2>其他設定</h2>
        <Toggle label="加入收藏" checked={draft.favorite} change={favorite => patch({favorite})}/>
        <Toggle label="營養數值為估算" checked={draft.estimated} change={estimated => patch({estimated})}/>
      </section>
      <Warning message={save.error}/>
    </form>
  </Modal>{confirmation}</>
}

export function FoodLibrary({date,close,notify,initial,settings,ingest}: Common & {date:string,initial?:Food,ingest:()=>void}) {
  const all = useLiveQuery(() => db.foodTemplates.toArray(),[],[])
  const recent = useLiveQuery(() => db.foodEntries.where('date').belowOrEqual(today()).reverse().limit(100).toArray(),[],[])
  const [filter,setFilter] = useState('')
  const [tab,setTab] = useState<'全部食物'|'收藏'|'最近食用'>('全部食物')
  const [draft,setDraft] = useState<Template>()
  const [fromDetails,setFromDetails] = useState(() => initial ? {...templateDraft(initial),quantity:initial.quantity ?? 1,unit:initial.unit || '份'} : undefined)
  const [selected,setSelected] = useState<{food:Food,basis:Template|Food}>()
  const [menu,setMenu] = useState<string>()
  const [status,setStatus] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(''),1600)
    return () => window.clearTimeout(timer)
  },[status])
  const {confirm,confirmation} = useConfirmation()
  const [problem,setProblem] = useState('')
  useEffect(() => {
    if (!menu) return
    const outside = (event:PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-food-menu]')) setMenu(undefined)
    }
    const escape = (event:KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      document.querySelector<HTMLButtonElement>('[data-food-menu] button[aria-expanded="true"]')?.focus()
      setMenu(undefined)
    }
    document.addEventListener('pointerdown',outside)
    document.addEventListener('keydown',escape)
    return () => {document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)}
  },[menu])
  const query = filter.trim().toLowerCase()
  const templates = all.filter(item => (tab !== '收藏' || item.favorite) && item.food.toLowerCase().includes(query))
  const rows = tab === '最近食用' ? recentFoods(recent,query) : templates
  const select = (basis:Template|Food) => setSelected({basis,food:reuseFood(basis,date)})
  return <>
    <Modal title="食物收藏" page close={close}>
      <div className="stack food-library">
        <header className="food-page-heading"><div className="between wrap"><h1>食物收藏</h1><GuideButton topic="library" chapter={1}/></div></header>
        <section className="library-controls stack">
          <Field label="搜尋食物"><input type="search" value={filter} onChange={event => setFilter(event.target.value)}/></Field>
          <div className="segments">{(['全部食物','收藏','最近食用'] as const).map(mode => <button key={mode} type="button" aria-pressed={tab === mode} onClick={() => {setTab(mode);setMenu(undefined);setStatus('')}}>{mode}</button>)}</div>
          <button className="button" onClick={() => setDraft({...empty(),id:id(),food:'',quantity:1,unit:'份',source:'包裝營養標示',estimated:false,basis:'portion',favorite:tab === '收藏'})}>新增自訂食物</button>
        </section>
        {status && <p className="notice" role="status">{status}</p>}
        {rows.map(row => {
          const template = 'basis' in row ? row : undefined
          return <article className="panel stack library-entry" key={row.id}>
            <div className="library-entry-header"><div><h2>{row.food}</h2>
              <small className="muted">{row.quantity != null && <>每 {fmt(row.quantity)} {unitLabel(row.unit)} · </>}{row.source}</small></div>
              <div className="library-card-controls">
                <FavoriteStar food={row} match={template ?? matchingFood(all,row)} notify={message => {
                  if (tab === '收藏' && message === '已取消收藏') setStatus(message)
                  notify(message)
                }}/>
                {template && <div className="library-menu" data-food-menu>
                  <button type="button" className="icon-button" aria-label="食物操作" aria-expanded={menu === row.id}
                    onClick={() => setMenu(menu === row.id ? undefined : row.id)}><MoreHorizontal size={21}/></button>
                  {menu === row.id && <div className="library-menu-options">
                    <button type="button" className="button plain" onClick={() => {setMenu(undefined);setDraft(template)}}>編輯食物</button>
                    <button type="button" className="button plain danger" onClick={async () => {
                      setMenu(undefined);setProblem('')
                      try {
                        if (await confirm({title:'刪除食物',message:'刪除「' + row.food + '」？已儲存的飲食紀錄會保留。',accept:'確認刪除',danger:true})) {
                          await db.foodTemplates.delete(row.id)
                          notify('已刪除食物')
                        }
                      } catch (error) {setProblem(errorText(error))}
                    }}>刪除食物</button>
                  </div>}
                </div>}
              </div>
            </div>
            <FoodPreviewMetrics food={row}/>
            <button type="button" className="button primary food-full-action" onClick={() => select(row)}>使用</button>
          </article>
        })}
        {!rows.length && <Empty icon={tab === '收藏' ? <Bookmark size={20}/> : <Utensils size={20}/>}
          title={query ? '沒有符合搜尋的食物' : tab === '收藏' ? '尚未加入收藏' : tab === '最近食用' ? '尚無最近食用紀錄' : '尚無食物'}>
          {query && <button className="button plain" onClick={() => setFilter('')}>清除搜尋</button>}
        </Empty>}
        <Warning message={problem}/>
      </div>
    </Modal>
    {(draft || fromDetails) && <TemplateEditor initial={(draft ?? fromDetails)!}
      existing={!!draft && all.some(row => row.id === draft.id)} close={() => {setDraft(undefined);setFromDetails(undefined)}} notify={notify}/>}
    {selected && <FoodEditor key={selected.food.id} initial={selected.food} libraryBasis={selected.basis} settings={settings} close={() => setSelected(undefined)} notify={notify} ingest={ingest}/>}
    {confirmation}
  </>
}

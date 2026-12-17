import { useEffect, useId, useState, type CSSProperties, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, Bookmark, Utensils } from 'lucide-react'
import {
  applePayload, unitLabel, possibleFoodImportDuplicate, empty, errorText, fmt, foodSchema, id, keys, names, newFood, now, nutrientColor,
  nutrition, previewFoodImport, type FoodImportDraft, scale, shortcut, sources, states, templateSchema, today, validDate, displayUnit, total, fmtAmount,
  type Food, type Settings, type Template,
} from './domain'
import { db, deleteWithPhoto, photoBlob, recordExport, saveFoodBatch, saveWithPhoto } from './db'
import { foodPrompt } from './food-prompt'
import { clipboardWrite } from './files'
import { Empty, Field, JsonInput, Modal, Notice, NumberField, NutrientFields, PhotoField, Warning, useConfirmation, useSubmit, type Notify } from './ui'
import { FoodNutrition } from './nutrition-view'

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
export function FoodEditor({initial, settings, close, notify, persisted = false, ingest}: Common & {initial:Food, persisted?:boolean, ingest:()=>void}) {
  const [food, setFood] = useState(initial)
  const [photo, setPhoto] = useState<Blob>()
  const [processing,setProcessing] = useState(false)
  const {confirm,confirmation} = useConfirmation()
  const change = (patch:Partial<Food>) => setFood(previous => ({...previous, ...patch}))
  const submit = useSubmit(async () => {
    const reopened = await saveWithPhoto('foodEntries', foodSchema.parse({...food, updatedAt:now()}), photo)
    notify((persisted ? '飲食紀錄已更新' : '飲食紀錄已儲存') + (reopened ? '，請重新確認受影響日期的飲食紀錄。' : ''))
    close()
  })
  const leave = async (next:()=>void) => {
    if (submit.busy) return
    if (!photo && JSON.stringify(food) === JSON.stringify(initial)) {next();return}
    if (await confirm({title:'放棄變更',message:'這次輸入的內容尚未儲存，確定要離開？',accept:'放棄變更',danger:true})) next()
  }
  const otherCount = otherNutrition.filter(key => food[key] != null).length
  return <><Modal title={persisted ? '編輯飲食' : '新增飲食'} page editor submitId="food-editor" saving={submit.busy || processing} close={() => void leave(close)}>
    <form className="stack food-editor" id="food-editor" onSubmit={submit.submit} onInvalidCapture={revealInvalidFoodField}>
      {!persisted && !food.mealGroup && <button className="button food-editor-import" type="button" onClick={() => void leave(ingest)}>匯入 AI 飲食紀錄 <ArrowRight size={16}/></button>}
      <section className="panel stack"><h2>基本資訊</h2>{food.mealGroup && <small>日期和餐別可在餐點詳細頁調整。</small>}<FoodBasics {...{food,settings,change}} grouped={!!food.mealGroup}/></section>
      <section className="panel stack"><h2>主要營養</h2>
        <NutrientFields value={food} change={change} fields={primaryNutrition}/></section>
      <details className="panel food-disclosure"><summary><span>其他營養</span><small>{otherCount ? '已填 ' + otherCount + ' 項' : '選填'}</small></summary>
        <NutrientFields value={food} change={change} fields={otherNutrition}/>
      </details>
      <details className="panel food-disclosure"><summary>更多資訊</summary><div className="stack">
        <FoodSource value={food.source} change={source => change({source})}/>
        <h3>照片附件（選填）</h3><PhotoField photoId={food.photoId} blob={photo} processing={setProcessing} change={(blob, clear) => {setPhoto(blob); if (clear) change({photoId:null})}}/>
        <label className="check"><input type="checkbox" checked={food.estimated} onChange={e => change({estimated:e.target.checked})}/>營養數值為估算</label>
        <Field label="飲食建議"><textarea rows={2} value={food.advice} onChange={e => change({advice:e.target.value})}/></Field>
        <Field label="備註"><textarea rows={2} value={food.notes} onChange={e => change({notes:e.target.value})}/></Field>
      </div></details>
      {persisted && <Notice>這裡的變更只會儲存在 App。Apple 健康中的樣本需在 Apple 健康自行管理。</Notice>}
      <Warning message={submit.error}/>
    </form>
  </Modal>{confirmation}</>
}
export function FoodImport({settings, close, notify}:Common) {
  const [raw, setRaw] = useState('')
  const [problem, setProblem] = useState('')
  const [rows, setRows] = useState<FoodImportDraft[]>([])
  const [promptText,setPromptText] = useState(foodPrompt)
  const [pending,setPending] = useState(false)
  const [copied,setCopied] = useState(false)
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
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => {
      setPending(false)
      if (!raw.trim()) return
      try {
        const next = previewFoodImport(raw)
        setRows(next);setAllow(false);setMerge(!!next[0].mealGroup);setMealName(next[0].mealGroup?.name ?? '')
      }
      catch (error) {setProblem(errorText(error))}
    },350)
    return () => window.clearTimeout(timer)
  },[pending,raw])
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
  const duplicateCount = suspect.filter(Boolean).length
  const phase = rows.length === 0 ? 0 : submit.busy ? 2 : 1
  return <Modal title="匯入 AI 飲食紀錄" page close={close}>
    <div className="stack food-import">
      <header className="food-page-heading"><h1>匯入 AI 飲食紀錄</h1></header>
      <ol className="import-steps" aria-label="匯入進度">{['匯入資料','確認內容','完成儲存'].map((step,index) =>
        <li key={step} aria-current={phase === index ? 'step' : undefined}>{step}</li>)}</ol>
      {rows.length === 0 ? <>
        <section className="panel stack import-input">
          <JsonInput value={raw} change={value => {setRaw(value);setProblem('');setPending(true)}} error={setProblem}/>
          {pending && <p role="status" className="muted">正在驗證資料</p>}
          <Warning message={problem}/>
        </section>
        <details className="panel food-disclosure" onToggle={event => {if (event.currentTarget.open) setPromptText(foodPrompt())}}><summary>取得 AI 營養分析提示詞</summary>
          <button className="button" type="button" onClick={async () => {const content = foodPrompt();setPromptText(content);try {await clipboardWrite(content);setCopied(true);setProblem('')} catch (error) {setProblem(errorText(error))}}}>{copied ? '已複製提示詞' : '複製提示詞'}</button>
          <Field label="可手動複製的提示詞"><textarea className="code" readOnly value={promptText} rows={8}/></Field>
        </details>
      </> : <form className="stack" onSubmit={submit.submit} onInvalidCapture={revealInvalidFoodField}>
        <div className="import-review between wrap">
          <div><h2>預覽 {fmt(rows.length,'count')} 筆飲食</h2>{duplicateCount > 0 && !allow && <p className="muted">{fmt(duplicateCount,'count')} 筆待確認重複</p>}</div>
          <button type="button" className="button" onClick={() => {setRows([]);setAllow(false)}}>返回 JSON</button>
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
    </div>
  </Modal>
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
  const appleWrite = <section className="panel stack apple-write" data-pending={current.exportState === states[2]}>
        <div className="between wrap"><h2>Apple 健康</h2><span className="pill">{current.exportState === states[3] ? '已確認寫入 Apple 健康' : current.exportState === states[0] ? '尚未寫入' : current.exportState}</span></div>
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
      </section>
  return <><Modal title={current.food} page close={close} action={<button className="button" onClick={edit}>編輯</button>}>
    <article className="stack food-details">
      <header className="food-page-heading">
        <p><time dateTime={current.date}>{current.date}</time> · {current.time ?? '時間未填'} · {current.meal || '未指定餐別'}</p>
        <h1>{current.food}</h1>
        <p>{[current.quantity == null ? '' : '份量 ' + fmt(current.quantity) + ' ' + unitLabel(current.unit),current.source,current.estimated && !current.source.includes('估算') ? '估算值' : ''].filter(Boolean).join(' · ')}</p>
      </header>
      {photo && <figure className="food-detail-photo"><LocalPhoto blob={photoBlob(photo)}/></figure>}

      {current.exportState === states[2] && appleWrite}
      <FoodNutrition food={current}/>
      {current.exportState !== states[2] && appleWrite}
      {current.advice && <section className="panel food-advice"><h2>飲食建議</h2><p>{current.advice}</p></section>}
      {current.notes && <section className="panel food-notes"><h2>備註</h2><p>{current.notes}</p></section>}
      <section className="panel food-detail-actions">
        <h2>紀錄操作</h2>
        <button className="quick-link" onClick={copy}>複製飲食 <ArrowRight size={16}/></button>
        <button className="quick-link" onClick={async () => {
          setRecordProblem('')
          if (!matchingTemplate) {favorite();return}
          try {
            await db.foodTemplates.update(matchingTemplate.id,{favorite:!matchingTemplate.favorite})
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

export function FoodLibrary({date, close, choose, notify, initial}: {
  date:string, close:()=>void, choose:(food:Food)=>void, notify:Notify, initial?:Food,
}) {
  const all = useLiveQuery(() => db.foodTemplates.toArray(), [], [])
  const recent = useLiveQuery(() => db.foodEntries.orderBy('updatedAt').reverse().limit(50).toArray(), [], [])
  const [quantity, setQuantity] = useState<number|null>(null)
  const [active, setActive] = useState<Template>()
  const [filter, setFilter] = useState('')
  const [tab, setTab] = useState<'常用'|'收藏'|'最近食用'>('常用')
  const [draft, setDraft] = useState<Template | null>(initial ? {
    ...nutrition.parse(initial), id:id(), food:initial.food, quantity:initial.quantity ?? 1, unit:initial.unit || '份',
    favorite:true, source:initial.source, basis:'portion', estimated:initial.estimated,
  } : null)
  const {confirm,confirmation} = useConfirmation()
  const [problem, setProblem] = useState('')
  const templates = all.filter(item => (tab !== '收藏' || item.favorite) && item.food.toLowerCase().includes(filter.toLowerCase()))
  const recentMatches = recent.filter((item,index,rows) => item.food.toLowerCase().includes(filter.toLowerCase()) && rows.findIndex(row => row.food === item.food) === index).slice(0,12)
  const recentDates = [...new Set(recentMatches.map(item => item.date))].sort().reverse()
  const patch = (change:Partial<Template>) => setDraft(old => old ? {...old,...change} : null)
  const save = useSubmit(async () => {
    if (!draft) return
    const quantity = draft.basis === 'portion' ? draft.quantity : 100
    const unit = draft.basis === '100g' ? 'g' : draft.basis === '100ml' ? 'ml' : draft.unit
    await db.foodTemplates.put(templateSchema.parse({...draft,quantity,unit}))
    notify('常用食物已儲存')
    setDraft(null)
  })
  const leaveDraft = async (leave:()=>void) => {
    if (save.busy) return
    if (!draft || await confirm({title:'離開常用食物表單',message:'尚未儲存的變更將會捨棄。',accept:'返回',danger:true})) leave()
  }
  return <><Modal title="常用與收藏" page close={() => void leaveDraft(close)}>
    <div className="stack food-library">
      <header className="food-page-heading"><h1>{draft ? (all.some(item => item.id === draft.id) ? '編輯常用食物' : '新增常用食物') : '常用與收藏'}</h1></header>
      {draft ? <form className="panel stack" onSubmit={save.submit}>
        <Field label="常用食物名稱"><input required value={draft.food} onChange={e => patch({food:e.target.value})}/></Field>
        <div className="form-grid">
          <Field label="標示基準"><select value={draft.basis} onChange={e => patch({basis:e.target.value as Template['basis']})}><option value="portion">每份／指定份量</option><option value="100g">每 100 g</option><option value="100ml">每 100 ml</option></select></Field>
          <FoodSource value={draft.source} change={source => patch({source})}/>
          {draft.basis === 'portion' && <><NumberField label="標示份量" value={draft.quantity} positive change={v => patch({quantity:v ?? 0})}/>
            <Field label="標示單位"><input required value={draft.unit} onChange={e => patch({unit:e.target.value})}/></Field></>}
        </div>
        <NutrientFields value={draft} change={patch}/>
        <label className="check"><input type="checkbox" checked={draft.favorite} onChange={e => patch({favorite:e.target.checked})}/>加入收藏</label>
        <label className="check"><input type="checkbox" checked={draft.estimated} onChange={e => patch({estimated:e.target.checked})}/>營養數值為估算</label>
        <Warning message={save.error}/>
        <div className="button-row"><button className="button primary" disabled={save.busy}>儲存常用食物</button><button type="button" className="button" onClick={() => void leaveDraft(() => setDraft(null))}>返回清單</button></div>
      </form> : <>
        <section className="library-controls stack">
          <Field label="搜尋常用食物"><input type="search" value={filter} onChange={e => setFilter(e.target.value)}/></Field>
          <div className="between wrap"><div className="segments">{(['常用','收藏','最近食用'] as const).map(mode => <button key={mode} aria-pressed={tab === mode} onClick={() => {setTab(mode);setActive(undefined)}}>{mode}</button>)}</div>
          <button className="button" onClick={() => setDraft({...empty(), id:id(), food:'', quantity:1, unit:'份', source:'包裝營養標示', estimated:false, basis:'portion', favorite:tab === '收藏'})}>新增自訂食物</button></div>
        </section>
        {tab !== '最近食用' && templates.map(t => <section key={t.id} className="panel stack library-entry">
          <div className="between wrap"><h2>{t.food}</h2>{t.favorite && <span className="pill">已收藏</span>}</div>
          <small className="muted">每 {fmt(t.quantity)} {unitLabel(t.unit)} · {t.source}</small>
          <FoodPreviewMetrics food={t}/>
          <div className="library-entry-actions">
            <button className="button primary" onClick={() => {setActive(t);setQuantity(t.quantity)}}>使用</button>
            <details className="food-disclosure"><summary>更多操作</summary><div className="button-row">
            <button className="button" onClick={() => {setDraft(t);setActive(undefined)}}>編輯</button>
            <button className="button danger" onClick={async () => {try {
              if (await confirm({title:'刪除常用食物',message:'刪除「' + t.food + '」？已儲存的飲食紀錄會保留。',accept:'確認刪除',danger:true})) {
                await db.foodTemplates.delete(t.id)
                if (active?.id === t.id) setActive(undefined)
                notify('已刪除常用食物')
              }
            } catch (e) {setProblem(errorText(e))}}}>刪除</button>
            </div></details>
          </div>
          {active?.id === t.id && <div className="stack"><NumberField label={'食用份量（' + t.unit + '）'} positive value={quantity} change={setQuantity}/>
            <button className="button primary" onClick={() => {
              try {choose({...newFood(date,''), ...scale(t,t.quantity,quantity ?? 0), food:t.food, unit:t.unit,
                quantity, source:t.source, estimated:t.estimated})} catch (e) {setProblem(errorText(e))}
            }}>換算並建立飲食</button></div>}
        </section>)}
        {tab === '最近食用' && recentDates.map(day => <section className="panel stack" key={day}><h2>{day}</h2>
          <FoodList foods={recentMatches.filter(item => item.date === day)} open={r => choose(duplicateFood(r,date))} thumbnails/>
        </section>)}
        {(tab === '最近食用' ? !recentMatches.length : !templates.length) &&
          <Empty icon={tab === '收藏' ? <Bookmark size={20}/> : <Utensils size={20}/>}
            title={filter ? '沒有符合搜尋的食物' : tab === '收藏' ? '尚未加入收藏' : tab === '最近食用' ? '尚無可複製的飲食' : '尚無常用食物'}>
            {filter ? <button className="button plain" onClick={() => setFilter('')}>清除搜尋</button> : tab === '收藏' ?
              '可在飲食詳細頁加入收藏，也可在編輯常用食物時勾選「加入收藏」。' :
              tab === '最近食用' ? '新增飲食後，可以在這裡點選曾吃過的食物複製。' : '新增自訂食物後，可以按記錄的份量換算並快速新增。'}
          </Empty>}
      </>}
      <Warning message={problem}/>
    </div>
  </Modal>{confirmation}</>
}

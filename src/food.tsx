import { useEffect, useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bookmark, Clipboard, Copy, ExternalLink, Pencil, Trash2, Utensils } from 'lucide-react'
import {
  applePayload, unitLabel, duplicate, empty, errorText, fmt, foodSchema, id, names, newFood, now,
  nutrition, parseFood, scale, shortcut, sources, states, templateSchema, today, displayUnit,
  type Food, type Settings, type Template,
} from './domain'
import { db, deleteWithPhoto, photoBlob, recordExport, saveFoodBatch, saveWithPhoto } from './db'
import importPrompt from "../CHATGPT_IMPORT_PROMPT.md?raw"
import { clipboardWrite } from './files'
import { Empty, Field, JsonInput, Modal, Notice, NumberField, NutrientFields, PhotoField, Warning, useSubmit, type Notify } from './ui'

const available = (settings: Settings, meal: string) => [...new Set([meal, ...settings.meals.filter(m => !m.hidden).map(m => m.name)])].filter(Boolean)
function FoodSource({value,change}:{value:string,change:(source:string)=>void}) {
  const list = useId()
  return <Field label="資料來源"><input required maxLength={160} list={list} value={value} onChange={e => change(e.target.value)}/>
    <datalist id={list}>{sources.map(source => <option key={source} value={source}/>)}</datalist></Field>
}
type Common = {settings:Settings, close:()=>void, notify:Notify}
export function FoodEditor({initial, settings, close, notify, persisted = false}: Common & {initial:Food, persisted?:boolean}) {
  const [food, setFood] = useState(initial)
  const [photo, setPhoto] = useState<Blob>()
  const [processing,setProcessing] = useState(false)
  const change = (patch:Partial<Food>) => setFood(previous => ({...previous, ...patch}))
  const submit = useSubmit(async () => {
    const reopened = await saveWithPhoto('foodEntries', foodSchema.parse({...food, updatedAt:now()}), photo)
    notify((persisted ? '飲食紀錄已更新' : '飲食紀錄已儲存') + (reopened ? '，請重新確認受影響日期的飲食紀錄。' : ''))
    close()
  })
  return <Modal title={persisted ? "編輯飲食" : "新增飲食"} editor submitId="food-editor" saving={submit.busy || processing} close={() => {if (submit.busy) return; if ((!photo && JSON.stringify(food) === JSON.stringify(initial)) || window.confirm("要放棄尚未儲存的變更嗎？")) close()}}>
    <form className="stack" id="food-editor" onSubmit={submit.submit}>
      <Field label="食物名稱"><input required maxLength={160} value={food.food} onChange={e => change({food:e.target.value})} placeholder="例如：無糖豆漿"/></Field>
      <div className="form-grid">
        <Field label="日期"><input required type="date" value={food.date} onChange={e => change({date:e.target.value})}/></Field>
        <Field label="時間（可留空）"><input type="time" value={food.time ?? ''} onChange={e => change({time:e.target.value || null})}/></Field>
        <Field label="餐別"><select value={food.meal} onChange={e => change({meal:e.target.value})}><option value="">未指定餐別</option>{available(settings, food.meal).map(m => <option key={m}>{m}</option>)}</select></Field>
        <FoodSource value={food.source} change={source => change({source})}/>
        <NumberField label="份量" value={food.quantity} change={quantity => change({quantity})} positive/>
        <Field label="單位"><input value={food.unit} onChange={e => change({unit:e.target.value})} placeholder="份、g、ml"/></Field>
      </div>
      <div><h3>營養成分</h3><p className="muted">未知可留白，已知為零請填 0。</p></div>
      <NutrientFields value={food} change={change}/>
      <details className="stack"><summary>更多資訊</summary><h3>照片附件（選填）</h3>
      <PhotoField photoId={food.photoId} blob={photo} processing={setProcessing} change={(blob, clear) => {setPhoto(blob); if (clear) change({photoId:null})}}/><label className="check"><input type="checkbox" checked={food.estimated} onChange={e => change({estimated:e.target.checked})}/>營養數值為估算</label><Field label="飲食建議"><textarea rows={2} value={food.advice} onChange={e => change({advice:e.target.value})}/></Field>
      <Field label="備註"><textarea rows={2} value={food.notes} onChange={e => change({notes:e.target.value})}/></Field></details>
      {persisted && <Notice>這裡的變更只會儲存在 App。Apple 健康中的樣本需在 Apple 健康自行管理。</Notice>}
      <Warning message={submit.error}/>
    </form>
  </Modal>
}
export function FoodImport({settings, close, notify}:Common) {
  const [raw, setRaw] = useState('')
  const [problem, setProblem] = useState('')
  const [rows, setRows] = useState<Food[]>([])
  const [pending,setPending] = useState(false)
  const [copied,setCopied] = useState(false)
  const [allow, setAllow] = useState(false)
  const existing = useLiveQuery(() => db.foodEntries.toArray(), [], [])
  const suspect = rows.map((row, index) => [...existing, ...rows.slice(0, index)].some(r => duplicate(row,r)))
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => {
      setPending(false)
      if (!raw.trim()) return
      try {setRows(parseFood(raw));setAllow(false)}
      catch (error) {setProblem(errorText(error))}
    },350)
    return () => window.clearTimeout(timer)
  },[pending,raw])
  const submit = useSubmit(async () => {
    const reopened = await saveFoodBatch(rows, allow)
    notify('已匯入 ' + rows.length + ' 筆飲食' + (reopened ? '，請重新確認受影響日期的飲食紀錄。' : ''))
    close()
  })
  return <Modal title="匯入 AI 飲食紀錄" close={close}>
    <div className="stack">
      {rows.length === 0 ? <>
        <p className="muted">貼上 AI 飲食 JSON 或選擇檔案，即可自動預覽。日期未指定時採台灣今天。</p>
        <JsonInput value={raw} change={value => {setRaw(value);setProblem('');setPending(true)}} error={setProblem}/>
        <details><summary>AI 營養分析提示詞</summary>
          <button className="button" type="button" onClick={async () => {try {await clipboardWrite(importPrompt);setCopied(true);setProblem('')} catch (error) {setProblem(errorText(error))}}}>{copied ? '已複製提示詞' : '複製提示詞'}</button>
          <Field label="可手動複製的提示詞"><textarea className="code" readOnly value={importPrompt} rows={8}/></Field>
        </details>
      </> : <form className="stack" onSubmit={submit.submit}>
        <button type="button" className="button" onClick={() => {setRows([]);setAllow(false)}}>返回 JSON</button>
        {rows.map((row, i) => {
          const change = (patch:Partial<Food>) => {setRows(previous => previous.map((r,j) => i === j ? {...r,...patch} : r));setAllow(false)}
          return <section className="inner-panel stack" key={row.id}>
            <div className="between"><strong>第 {i + 1} 筆</strong><span className="muted">{fmt(row.calories)} {row.calories != null && '大卡'}</span></div>
            {suspect[i] && <Notice>發現可能重複的紀錄。</Notice>}
            <Field label="食物名稱"><input required value={row.food} onChange={e => change({food:e.target.value})}/></Field>
            <div className="form-grid">
              <Field label="日期"><input required type="date" value={row.date} onChange={e => change({date:e.target.value})}/></Field>
              <Field label="時間（可留空）"><input type="time" value={row.time ?? ''} onChange={e => change({time:e.target.value || null})}/></Field>
              <Field label="餐別"><select value={row.meal} onChange={e => change({meal:e.target.value})}><option value="">未指定餐別</option>{available(settings,row.meal).map(m => <option key={m}>{m}</option>)}</select></Field>
              <FoodSource value={row.source} change={source => change({source})}/>
              <NumberField label="份量" value={row.quantity} change={quantity => change({quantity})} positive/>
              <Field label="單位"><input value={row.unit} onChange={e => change({unit:e.target.value})}/></Field>
            </div>
            <label className="check"><input type="checkbox" checked={row.estimated} onChange={e => change({estimated:e.target.checked})}/>營養數值為估算</label>
            <details open><summary>營養成分</summary><NutrientFields value={row} change={change}/></details>
            <details open={!!(row.notes || row.advice) || undefined}><summary>備註與飲食建議</summary><Field label="備註"><textarea rows={2} value={row.notes} onChange={e => change({notes:e.target.value})}/></Field><Field label="飲食建議"><textarea rows={2} value={row.advice} onChange={e => change({advice:e.target.value})}/></Field></details>
          </section>
        })}
        {suspect.some(Boolean) && <label className="check"><input type="checkbox" checked={allow} onChange={e => setAllow(e.target.checked)}/>確認可能重複的資料確實另有食用</label>}
        <Warning message={submit.error}/>
        <button className="button primary" disabled={submit.busy || (suspect.some(Boolean) && !allow)}>確認匯入 {rows.length} 筆</button>
      </form>}
      <Warning message={problem}/>
    </div>
  </Modal>
}
export function FoodList({foods, open, showMeal = true}: {foods:Food[], open:(row:Food)=>void, showMeal?:boolean}) {
  return <div className="food-list">{foods.map(row => <button key={row.id} className="food-row" onClick={() => open(row)}>
    <span className="food-meta"><strong>{row.food}</strong><small>{[row.time ?? '時間未填', showMeal && row.meal, row.quantity == null ? '' : fmt(row.quantity) + ' ' + unitLabel(row.unit), row.estimated ? '估算' : ''].filter(Boolean).join(' · ')}</small></span>
    <span className="food-kcal">{row.calories == null ? '未取得' : <>{fmt(row.calories)} <small>kcal</small></>}</span>
  </button>)}</div>
}
export function FoodDetails({food, settings, close, edit, copy, favorite, notify}:Common & {
  food:Food, edit:()=>void, copy:()=>void, favorite:()=>void,
}) {
  const [time, setTime] = useState(food.time ?? '')
  const [confirmed, setConfirmed] = useState(false)
  const [problem, setProblem] = useState('')
  const [manual, setManual] = useState('')
  const [copyFailed,setCopyFailed] = useState(false)
  const current = useLiveQuery(() => db.foodEntries.get(food.id), [food.id], food) ?? food
  const photo = useLiveQuery(() => current.photoId ? db.photos.get(current.photoId) : undefined, [current.photoId])
  const previous = current.exportedBefore || current.exportState === states[3]

  const checkTime = () => {
    if (!current.time && !confirmed) throw Error('請先確認 Apple 健康樣本時間')
    return applePayload(current, current.time ?? time)
  }
  const checkDuplicate = () => !previous || window.confirm('這筆飲食曾確認寫入 Apple 健康。再次執行捷徑可能產生重複樣本。確認繼續？')
  const launch = async () => {
    await recordExport(food.id,states[2])
    window.location.href = shortcut(settings.writeShortcut)
  }
  const write = useSubmit(async () => {
    const payload = JSON.stringify(checkTime(),null,2)
    if (!checkDuplicate()) return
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
    if (!checkDuplicate() || !window.confirm('已手動複製這筆飲食的 JSON？')) return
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
  return <Modal title={current.food} close={close}>
    <div className="stack">
      <p className="muted">{[current.date, current.time ?? '時間未填', current.meal, current.source, current.estimated ? '估算值' : ''].filter(Boolean).join(' · ')}</p>
      <div className="detail-grid">{Object.entries(nutrition.parse(current)).map(([key,value]) => {
        const nutrient = key as keyof typeof names
        return <div key={key}><small>{names[nutrient]}</small><strong>{fmt(value)}{value != null && ' ' + displayUnit(nutrient)}</strong></div>
      })}</div>
      {current.quantity != null && <p>份量 {fmt(current.quantity)} {unitLabel(current.unit)}</p>}
      {current.notes && <p>備註　{current.notes}</p>}{current.advice && <p>飲食建議　{current.advice}</p>}
      {photo && <LocalPhoto blob={photoBlob(photo)}/>}
      <div className="button-row">
        <button className="button" onClick={edit}><Pencil size={16}/>編輯</button>
        <button className="button" onClick={copy}><Copy size={16}/>複製飲食</button>
        <button className="button" onClick={favorite}><Bookmark size={16}/>收藏</button>
        <button className="button danger" onClick={async () => {
          if (!window.confirm('刪除這筆本機飲食？Apple 健康中的樣本需另外管理。')) return
          try {
            const reopened = await deleteWithPhoto('foodEntries', food.id)
            notify('已刪除飲食' + (reopened ? '，請重新確認受影響日期的飲食紀錄。' : ''))
            close()
          } catch (e) {setProblem(errorText(e))}
        }}><Trash2 size={16}/>刪除</button>
      </div>
      <section className="inner-panel stack">
        <div className="between"><h3>Apple 健康</h3><span className="pill">{current.exportState === states[3] ? '已確認寫入 Apple 健康' : current.exportState}</span></div>
        {timestamp && <p className="muted">上次確認：{new Date(timestamp).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</p>}
        {previous && <Notice>這筆曾確認寫入。再次寫入可能造成重複紀錄；編輯或刪除本機紀錄後，請到 Apple 健康手動處理對應樣本。</Notice>}
        {!current.time && <><Field label="Apple 健康樣本時間"><input type="time" value={time} onChange={e => {setTime(e.target.value);setConfirmed(false);setManual('');setCopyFailed(false)}}/></Field>
          <label className="check"><input type="checkbox" checked={confirmed} onChange={e => {setConfirmed(e.target.checked);setManual('');setCopyFailed(false)}}/>確認使用此樣本時間</label></>}
        <button className="button primary" disabled={write.busy || manualLaunch.busy} onClick={() => void write.submit()}>寫入 Apple 健康</button>
        {current.exportState === states[2] && <div className="stack">
          <Notice>請在 Apple 健康核對這筆飲食。已成功寫入嗎？</Notice>
          <div className="button-row">
            <button className="button" onClick={() => void outcome(true)}>確認已成功寫入</button>
            <button className="button" onClick={() => void outcome(false)}>回報未寫入</button>
          </div>
          <a className="button" href={shortcut(settings.writeShortcut)} onClick={event => {
            if (!window.confirm('請確認剪貼簿仍是這筆飲食的 JSON。重新執行可能造成重複紀錄，確定繼續？')) event.preventDefault()
          }}>捷徑未開啟？重新開啟捷徑</a>
        </div>}
        <details open={copyFailed || undefined}><summary>其他操作</summary>
          <button className="button" type="button" onClick={() => {
            try {setManual(JSON.stringify(checkTime(),null,2));setProblem('')} catch (error) {setProblem(errorText(error))}
          }}>顯示手動複製 JSON</button>
          {manual && <Field label="匯出 JSON（可手動複製）"><textarea className="code" rows={5} readOnly value={manual} onFocus={e => e.currentTarget.select()}/></Field>}
          {manual && <button className="button" disabled={manualLaunch.busy} onClick={() => void manualLaunch.submit()}>已手動複製，開啟捷徑</button>}
        </details>
        <Warning message={write.error || manualLaunch.error}/>
      </section>
      <Warning message={problem}/>
    </div>
  </Modal>
}
export function LocalPhoto({blob}:{blob:Blob}) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const address = URL.createObjectURL(blob)
    setUrl(address)
    return () => URL.revokeObjectURL(address)
  }, [blob])
  return url ? <img src={url} alt="本機照片" className="photo-preview"/> : null
}
export function duplicateFood(food:Food, date = today()): Food {
  return {...food, id:id(), date, time:null, source:'歷史紀錄', createdAt:now(), updatedAt:now(),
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
  const [favorites, setFavorites] = useState(false)
  const [draft, setDraft] = useState<Template | null>(initial ? {
    ...nutrition.parse(initial), id:id(), food:initial.food, quantity:initial.quantity ?? 1, unit:initial.unit || '份',
    favorite:true, source:initial.source, basis:'portion', estimated:initial.estimated,
  } : null)
  const [problem, setProblem] = useState('')
  const patch = (change:Partial<Template>) => setDraft(old => old ? {...old,...change} : null)
  const save = useSubmit(async () => {
    if (!draft) return
    const quantity = draft.basis === 'portion' ? draft.quantity : 100
    const unit = draft.basis === '100g' ? 'g' : draft.basis === '100ml' ? 'ml' : draft.unit
    await db.foodTemplates.put(templateSchema.parse({...draft,quantity,unit}))
    notify('常用食物已儲存')
    setDraft(null)
  })
  return <Modal title="常用與收藏" close={close}>
    <div className="stack">
      {draft ? <form className="stack" onSubmit={save.submit}>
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
        <div className="button-row"><button className="button primary" disabled={save.busy}>儲存常用食物</button><button type="button" className="button" onClick={() => setDraft(null)}>返回</button></div>
      </form> : <>
        <div className="button-row"><button className="button primary" onClick={() => setDraft({...empty(), id:id(), food:'', quantity:1, unit:'份', source:'包裝營養標示', estimated:false, basis:'portion', favorite:false})}>新增自訂食物</button>
          <button className="button" aria-pressed={favorites} onClick={() => setFavorites(!favorites)}>{favorites ? '顯示全部' : '只看收藏'}</button></div>
        <Field label="搜尋常用食物"><input type="search" value={filter} onChange={e => setFilter(e.target.value)}/></Field>
        {all.filter(t => (!favorites || t.favorite) && t.food.toLowerCase().includes(filter.toLowerCase())).map(t => <div key={t.id} className="inner-panel stack">
          <strong>{t.food}{t.favorite && ' · 已收藏'}</strong><small className="muted">每 {t.quantity} {t.unit} · {fmt(t.calories)} {t.calories != null && 'kcal'}</small>
          <div className="button-row">
            <button className="button" onClick={() => {setActive(t);setQuantity(t.quantity)}}>使用</button>
            <button className="button" onClick={() => {setDraft(t);setActive(undefined)}}>編輯</button>
            <button className="button danger" onClick={async () => {try {
              if (window.confirm('刪除這個常用食物？')) {await db.foodTemplates.delete(t.id);if (active?.id === t.id) setActive(undefined);notify('已刪除常用食物')}
            } catch (e) {setProblem(errorText(e))}}}>刪除</button>
          </div>
          {active?.id === t.id && <div className="stack"><NumberField label={'食用份量（' + t.unit + '）'} positive value={quantity} change={setQuantity}/>
            <button className="button primary" onClick={() => {
              try {choose({...newFood(date,''), ...scale(t,t.quantity,quantity ?? 0), food:t.food, unit:t.unit,
                quantity, source:t.source, estimated:t.estimated})} catch (e) {setProblem(errorText(e))}
            }}>換算並建立飲食</button></div>}
        </div>)}
        {!favorites && <><h3>最近食用</h3>
          <FoodList foods={recent.filter((r,i,rows) => r.food.toLowerCase().includes(filter.toLowerCase()) && rows.findIndex(x => x.food === r.food) === i).slice(0,12)} open={r => choose(duplicateFood(r,date))}/>
          {recent.length === 0 && <Empty icon={<Utensils size={20}/>} title="尚無可複製的飲食"/>}</>}
      </>}
      <Warning message={problem}/>
    </div>
  </Modal>
}

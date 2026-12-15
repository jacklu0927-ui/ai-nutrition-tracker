import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownToLine, ExternalLink, FlaskConical, HeartPulse, Plus, Scale } from 'lucide-react'
import {
  activityKeys, activityLabels, bodyKeys, bodyLabels, bodySchema, errorText, fmt, id, appleKeys,
  names, previewHealthImport, filterRestingEnergy, shortcut, today, now, isBackfilledMeasurement, total, displayUnit, type Body, type Food, type Settings,
} from './domain'
import { db, deleteWithPhoto, importHealth, saveWithPhoto, selectDaily } from './db'
import { DateSwitch, Empty, Field, JsonInput, Modal, Notice, NumberField, PhotoField, Warning, useSubmit, type Notify } from './ui'
import { LocalPhoto } from './food'

const round = (n:number) => Math.round(n * 100) / 100

function BodyEditor({initial, date, close, notify}: {initial?:Body, date:string, close:()=>void, notify:Notify}) {
  const [row,setRow] = useState<Body>(() => initial ?? bodySchema.parse({id:id(), date, time:null, source:'手動輸入', recordedAt:now(), notes:'', calculatedBMI:false, calculatedRatio:false}))
  const patch = (update:Partial<Body>) => setRow(previous => ({...previous,...update}))
  const submit = useSubmit(async () => {
    if (row.calculatedBMI && !(row.height_cm && row.weight_kg)) throw Error('計算 BMI 需要身高與體重')
    if (row.calculatedRatio && !(row.waist_cm && row.hip_cm)) throw Error('計算腰臀比需要腰圍與臀圍')
    const bmi = row.calculatedBMI ? round(row.weight_kg! / (row.height_cm! / 100) ** 2) : row.bmi
    const waist_hip_ratio = row.calculatedRatio ? round(row.waist_cm! / row.hip_cm!) : row.waist_hip_ratio
    await db.bodyMeasurements.put(bodySchema.parse({...row,bmi,waist_hip_ratio}))
    notify('身體數據已儲存');close()
  })
  return <Modal title={initial ? '編輯身體數據' : '新增身體數據'} close={close}>
    <form className="stack" onSubmit={submit.submit}>
      <div className="form-grid">
        <Field label="測量日期"><input type="date" required value={row.date} onChange={e => patch({date:e.target.value})}/></Field>
        <Field label="測量時間（可留空）"><input type="time" value={row.time ?? ''} onChange={e => patch({time:e.target.value || null})}/></Field>
        {bodyKeys.map(key => <NumberField key={key} label={bodyLabels[key]} value={row[key]} change={v => patch({[key]:v, ...(key === 'bmi' ? {calculatedBMI:false} : key === 'waist_hip_ratio' ? {calculatedRatio:false} : {})})}/>)}
      </div>
      <label className="check"><input type="checkbox" checked={row.calculatedBMI} onChange={e => patch({calculatedBMI:e.target.checked})}/>以身高與體重計算 BMI</label>
      <label className="check"><input type="checkbox" checked={row.calculatedRatio} onChange={e => patch({calculatedRatio:e.target.checked})}/>以腰圍與臀圍計算腰臀比</label>
      <Field label="備註"><textarea value={row.notes} onChange={e => patch({notes:e.target.value})}/></Field>
      <Warning message={submit.error}/><div className="button-row"><button className="button primary" disabled={submit.busy}>儲存身體數據</button>
        {initial && <button type="button" className="button danger" onClick={async () => {
          if (window.confirm('刪除這筆本機身體數據？')) { try { await db.bodyMeasurements.delete(row.id);notify('身體數據已刪除');close() } catch (e) {notify(errorText(e))} }
        }}>刪除身體數據</button>}</div>
    </form>
  </Modal>
}
function HealthJSON({close,notify}: {close:()=>void,notify:Notify}) {
  const [raw,setRaw] = useState('')
  const [parsed,setParsed] = useState<ReturnType<typeof previewHealthImport>>()
  const [includeResting,setIncludeResting] = useState(false)
  const preview = parsed && filterRestingEnergy(parsed.batch,includeResting)
  const possible = useLiveQuery(async () => {
    if (!parsed) return false
    const {start,end} = parsed.batch.range
    const prior = await Promise.all([db.healthNutritionDaily,db.healthActivityDaily,db.bodyMeasurements].map(table => table.where('date').between(start,end,true,true).toArray()))
    const incoming = [parsed.batch.nutrition_daily,parsed.batch.activity_daily,parsed.batch.body_measurements]
    return prior.some((rows,index) => rows.some(row => incoming[index].some(next => next.date === row.date && next.source === row.source)))
  },[parsed])
  const count = preview ? preview.nutrition_daily.length + preview.activity_daily.length + preview.body_measurements.length + preview.samples.length : 0
  const [problem,setProblem] = useState('')
  const submit = useSubmit(async () => {
    if (!preview) return
    await importHealth(preview);notify('Apple 健康資料已匯入');close()
  })
  return <Modal title="匯入 Apple 健康資料" close={close}>
    <div className="stack">
      {!preview ? <JsonInput value={raw} change={v => {setRaw(v);setProblem('')}} error={setProblem} run={() => {
        try {setParsed(previewHealthImport(raw));setIncludeResting(false);setProblem('')} catch (e) {setProblem(errorText(e))}
      }}/> : <>
        <Notice>查詢期間 {preview.range.start} 至 {preview.range.end}。這批資料會更新 Apple 健康紀錄，可在健康頁查看與本機飲食的差異。</Notice>
        <p className="muted">靜態能量預設略過。確認其紀錄日期後才勾選；缺少有效日期的項目一律略過。</p>
        <label className="check"><input type="checkbox" checked={includeResting} onChange={e => setIncludeResting(e.target.checked)}/>匯入靜態能量</label>
        {!!parsed?.corrections.length && <details><summary>已辨識的欄位別名</summary><p>{parsed.corrections.join("、")}</p></details>}
        {!!parsed?.skipped.length && <details open><summary>略過 {parsed.skipped.length} 筆或欄位</summary><ul>{parsed.skipped.map((reason,index) => <li key={index}>{reason}</li>)}</ul></details>}
        {possible && <Notice>同日期與來源已有資料，可能重複。匯入會依既有規則更新紀錄。</Notice>}
        {preview.activity_daily.some(row => row.completeness !== "complete" || row.steps == null || row.active_energy_kcal == null) && <Notice>部分活動資料未取得或不完整。</Notice>}
        {(!preview.nutrition_daily.length || !preview.body_measurements.length || !preview.activity_daily.length) && <small className="muted">本次未包含：{[!preview.nutrition_daily.length ? "營養" : "",!preview.body_measurements.length ? "身體測量" : "",!preview.activity_daily.length ? "活動" : ""].filter(Boolean).join("、")}</small>}
        {!count && <Notice>目前沒有可匯入的有效資料。</Notice>}
        <div className="detail-grid"><div><small>營養每日資料</small><strong>{preview.nutrition_daily.length}</strong></div><div><small>活動每日資料</small><strong>{preview.activity_daily.length}</strong></div><div><small>身體測量</small><strong>{preview.body_measurements.length}</strong></div><div><small>原始樣本</small><strong>{preview.samples.length}</strong></div></div>
        {!!preview.unsupported.length && <p>捷徑標記不支援或無法取得的項目　{preview.unsupported.join('、')}</p>}
        <details><summary>查看驗證後的 JSON</summary><pre className="code preview-text">{JSON.stringify(preview,null,2)}</pre></details>
        <div className="button-row"><button className="button" onClick={() => setParsed(undefined)}>返回 JSON</button><button className="button primary" disabled={submit.busy || !count} onClick={() => void submit.submit()}>確認匯入健康資料</button></div>
      </>}
      <Warning message={problem || submit.error}/>
    </div>
  </Modal>
}
export function Health({settings,notify,foods}: {settings:Settings,notify:Notify,foods:Food[]}) {
  const [tab,setTab] = useState(/\/(apple|import|update)$/.test(location.hash) ? 'Apple 健康' : '身體數據')
  const [date,setDate] = useState(today)
  const [source,setSource] = useState('')
  const [modal,setModal] = useState<{kind:'import'|'update'}|{kind:'body',row?:Body}|undefined>(() => location.hash.endsWith('/import') ? {kind:'import'} : location.hash.endsWith('/update') ? {kind:'update'} : undefined)
  const bodies = useLiveQuery(() => db.bodyMeasurements.orderBy('date').reverse().toArray().then(rows => rows.sort((a,b) => (b.date+(b.time ?? "")).localeCompare(a.date+(a.time ?? "")))),[],[])
  const data = useLiveQuery(async () => ({
    nutrition: await db.healthNutritionDaily.where('date').equals(date).toArray(),
    activity: await db.healthActivityDaily.where('date').equals(date).toArray(),
    imports: await db.healthImportHistory.orderBy('at').reverse().limit(10).toArray(),
  }),[date])
  const n = selectDaily(data?.nutrition ?? [],appleKeys,date,source)
  const a = selectDaily(data?.activity ?? [],activityKeys,date,source)
  const local = total(foods.filter(f => f.date === date))
  const sources = [...new Set([...(data?.nutrition ?? []),...(data?.activity ?? [])].map(row => row.source))]
  const last = data?.imports[0]
  const close = () => setModal(undefined)
  return <>
    <header className="page-heading"><div><div className="section-tag"><HeartPulse size={15}/>健康數據</div><h1>健康數據</h1></div></header>
    <div className="stack">
      <div className="segments">{['Apple 健康','身體數據'].map(m => <button key={m} aria-pressed={tab === m} onClick={() => setTab(m)}>{m}</button>)}</div>
      {tab === 'Apple 健康' && <>
        <section className="panel stack"><h2>Apple 健康資料交換</h2>

          <button className="button" onClick={() => setModal({kind:"update"})}>更新資料</button>
          <p>{last ? '最近成功匯入 ' + new Date(last.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}) + ' · ' + last.range.start + ' 至 ' + last.range.end : '尚未匯入 Apple 健康資料'}</p>
          {last && <details><summary>匯入詳細資訊</summary>
            {data?.imports.map(batch => <div className="inner-panel stack" key={batch.id}><strong>{batch.range.start} 至 {batch.range.end}</strong><small>匯出時間 {batch.exportedAt} · {batch.timezone ?? 'Asia/Taipei'}</small><small>{batch.sources.join('、') || '未提供來源'} · {batch.count} 筆 · {new Date(batch.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</small>
              {batch.approximate && <p className="muted">包含不完整紀錄、來源估算或依指紋去重的資料，結果可能有誤差。</p>}
              {!!batch.unsupported.length && <p>不支援或無法取得　{batch.unsupported.join('、')}</p>}</div>)}
          </details>}
        </section>
        <section className="panel stack"><div className="between wrap"><h2>每日營養比較</h2><DateSwitch date={date} change={d => {setDate(d);setSource('')}}/></div>
          <Field label="健康資料來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">自動選擇資料來源</option>{sources.map(s => <option key={s}>{s}</option>)}</select></Field>
          <p className="muted">差值為 Apple 健康減去 App。每個項目保留個別來源與資料完整性。</p>
          <div className="table-wrap"><table><thead><tr><th>項目</th><th>App 飲食</th><th>Apple 健康</th><th>差值</th></tr></thead><tbody>{appleKeys.map(k => {
            const row = n[k], apple = row?.[k] ?? null, app = local[k]
            const amount = (v:number|null) => v == null ? '未取得' : fmt(v) + ' ' + displayUnit(k)
            return <tr key={k}><th>{names[k]}</th><td>{amount(app)}</td><td>{amount(apple)}{row && <small>{row.source} · {row.completeness === 'complete' ? '完整' : row.completeness === 'partial' ? '部分' : '完整性未知'}</small>}</td><td>{app != null && apple != null ? amount(apple-app) : '—'}</td></tr>
          })}</tbody></table></div>
        </section>
        <section className="panel stack"><h2>當日活動</h2><p className="muted">步數及能量僅供參考。未佩戴 Apple Watch 時，活動資料可能不完整。數值請搭配來源閱讀。</p>
          <div className="detail-grid">{activityKeys.map(k => <div key={k}><small>{activityLabels[k]}</small><strong>{a[k]?.[k] == null ? '尚無紀錄' : fmt(a[k]?.[k])}</strong>{a[k] && <small>{a[k]?.source} · {a[k]?.method === 'daily_total' ? '捷徑日總量' : a[k]?.method === 'selected_source' ? '指定來源' : '估算'} · {a[k]?.completeness === 'complete' ? '完整' : a[k]?.completeness === 'partial' ? '部分' : '完整性未知'}</small>}</div>)}</div>
        </section>
      </>}
      {tab === '身體數據' && <section className="panel stack">
        <div className="between wrap"><h2>身體測量</h2><button className="button primary" onClick={() => setModal({kind:'body'})}><Plus size={17}/>新增身體數據</button></div>
        {!bodies.length && <Empty icon={<Scale size={22}/>} title="尚無身體測量"/>}
        {bodies.map(row => <details className="inner-panel" key={row.id} open={row.id === bodies[0]?.id}><summary>{row.date}{isBackfilledMeasurement(row) && '（補登）'}{row.time ? ' ' + row.time : ''} · {row.source}{row.weight_kg != null ? ' · ' + fmt(row.weight_kg) + ' 公斤' : ''}</summary>
          <div className="detail-grid">{(['weight_kg','body_fat_percent','bmi','bmr_kcal',...bodyKeys.filter(key => !['weight_kg','body_fat_percent','bmi','bmr_kcal'].includes(key))] as typeof bodyKeys).filter(k => row[k] != null).map(k => <div key={k}><small>{bodyLabels[k]}{(k === 'bmi' && row.calculatedBMI || k === 'waist_hip_ratio' && row.calculatedRatio) ? ' · 計算值' : ''}</small><strong>{fmt(row[k])}</strong></div>)}</div>
          {row.notes && <p>{row.notes}</p>}<button className="button" onClick={() => setModal({kind:'body',row})}>編輯身體數據</button></details>)}
      </section>}
    </div>
    {modal?.kind === 'update' && <Modal title="更新資料" close={close}><div className="stack">
      <a className="quick-link" href={shortcut(settings.readShortcut)}>查詢健康資料<ExternalLink size={17}/></a>
      <button className="quick-link" onClick={() => setModal({kind:'import'})} aria-label="匯入健康 JSON">匯入健康資料<ArrowDownToLine size={17}/></button>
    </div></Modal>}
    {modal?.kind === 'import' && <HealthJSON close={close} notify={notify}/>}
    {modal?.kind === 'body' && <BodyEditor initial={modal.row} date={today()} close={close} notify={notify}/>}
  </>
}

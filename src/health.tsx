import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownToLine, ExternalLink, FlaskConical, HeartPulse, Plus, Scale } from 'lucide-react'
import {
  activityKeys, activityLabels, bodyKeys, bodyLabels, bodySchema, errorText, fmt, id, keys, labSchema,
  names, previewHealthImport, filterRestingEnergy, shortcut, today, total, unitOf, type Body, type Food, type Lab, type Settings,
} from './domain'
import { db, deleteWithPhoto, importHealth, saveWithPhoto, selectDaily } from './db'
import { DateSwitch, Empty, Field, JsonInput, Modal, Notice, NumberField, PhotoField, Warning, useSubmit, type Notify } from './ui'
import { LocalPhoto } from './food'

const labItems = ['空腹血糖','糖化血色素 HbA1c','AST','ALT','三酸甘油脂','LDL','HDL','總膽固醇','肌酸酐','血壓','腹部超音波結果']
const round = (n:number) => Math.round(n * 100) / 100

function BodyEditor({initial, date, close, notify}: {initial?:Body, date:string, close:()=>void, notify:Notify}) {
  const [row,setRow] = useState<Body>(() => initial ?? bodySchema.parse({id:id(), date, time:null, source:'手動輸入', notes:'', calculatedBMI:false, calculatedRatio:false}))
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
function LabEditor({initial,date,close,notify}: {initial?:Lab,date:string,close:()=>void,notify:Notify}) {
  const [row,setRow] = useState<Lab>(() => initial ?? {id:id(),date,item:'',result:'',unit:'',reference:'',notes:'',photoId:null})
  const [photo,setPhoto] = useState<Blob>()
  const [processing,setProcessing] = useState(false)
  const patch = (v:Partial<Lab>) => setRow(old => ({...old,...v}))
  const submit = useSubmit(async () => {await saveWithPhoto('medicalCheckups',labSchema.parse(row),photo);notify('健檢紀錄已儲存');close()})
  return <Modal title={initial ? '編輯健檢紀錄' : '新增健檢紀錄'} close={close}>
    <form className="stack" onSubmit={submit.submit}>
      <div className="form-grid">
        <Field label="健檢日期"><input type="date" required value={row.date} onChange={e => patch({date:e.target.value})}/></Field>
        <Field label="健檢項目"><input required list="lab-items" value={row.item} onChange={e => patch({item:e.target.value})}/></Field>
        <datalist id="lab-items">{labItems.map(item => <option key={item} value={item}/>)}</datalist>
        <Field label="數值或結果"><input required value={row.result} onChange={e => patch({result:e.target.value})}/></Field>
        <Field label="單位"><input value={row.unit} onChange={e => patch({unit:e.target.value})}/></Field>
        <Field label="參考範圍"><input value={row.reference} onChange={e => patch({reference:e.target.value})}/></Field>
      </div>
      <Field label="報告備註"><textarea value={row.notes} onChange={e => patch({notes:e.target.value})}/></Field>
      <h3>健檢報告照片</h3><PhotoField photoId={row.photoId} blob={photo} processing={setProcessing} change={(blob,clear) => {setPhoto(blob);if (clear) patch({photoId:null})}}/>
      <Warning message={submit.error}/>
      <div className="button-row"><button className="button primary" disabled={submit.busy || processing}>儲存健檢紀錄</button>
        {initial && <button type="button" className="button danger" onClick={async () => {
          if (window.confirm('刪除這筆本機健檢紀錄？')) { try { await deleteWithPhoto('medicalCheckups',row.id);notify('健檢紀錄已刪除');close() } catch (e) {notify(errorText(e))} }
        }}>刪除健檢紀錄</button>}</div>
    </form>
  </Modal>
}
function LabRow({row, edit}: {row:Lab,edit:()=>void}) {
  const photo = useLiveQuery(() => row.photoId ? db.photos.get(row.photoId) : undefined,[row.photoId])
  return <article className="inner-panel stack"><div className="between wrap"><div><h3>{row.item}</h3><small className="muted">{row.date} · 手動輸入</small></div><button className="button" onClick={edit}>編輯健檢</button></div>
    <strong>{row.result} {row.unit}</strong>{row.reference && <p>參考範圍　{row.reference}</p>}{row.notes && <p>{row.notes}</p>}
    {photo && <details><summary>檢視報告照片</summary><LocalPhoto blob={photo.blob}/></details>}
  </article>
}
function HealthJSON({close,notify}: {close:()=>void,notify:Notify}) {
  const [raw,setRaw] = useState('')
  const [parsed,setParsed] = useState<ReturnType<typeof previewHealthImport>>()
  const [includeResting,setIncludeResting] = useState(false)
  const preview = parsed && filterRestingEnergy(parsed.batch,includeResting)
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
        <Notice>查詢期間 {preview.range.start} 至 {preview.range.end}。這批資料會更新健康快照，可在健康頁查看與本機飲食的差異。</Notice>
        <label className="check"><input type="checkbox" checked={includeResting} onChange={e => setIncludeResting(e.target.checked)}/>匯入靜態能量</label>
        {!!parsed?.skipped.length && <Notice>略過 {parsed.skipped.length} 筆無效資料。{parsed.skipped.slice(0,5).join('；')}</Notice>}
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
  const [tab,setTab] = useState('Apple 健康')
  const [date,setDate] = useState(today)
  const [source,setSource] = useState('')
  const [modal,setModal] = useState<{kind:'import'}|{kind:'body',row?:Body}|{kind:'lab',row?:Lab}>()
  const bodies = useLiveQuery(() => db.bodyMeasurements.orderBy('date').reverse().toArray(),[],[])
  const labs = useLiveQuery(() => db.medicalCheckups.orderBy('date').reverse().toArray(),[],[])
  const data = useLiveQuery(async () => ({
    nutrition: await db.healthNutritionDaily.where('date').equals(date).toArray(),
    activity: await db.healthActivityDaily.where('date').equals(date).toArray(),
    imports: await db.healthImportHistory.orderBy('at').reverse().limit(10).toArray(),
  }),[date])
  const n = selectDaily(data?.nutrition ?? [],keys,date,source)
  const a = selectDaily(data?.activity ?? [],activityKeys,date,source)
  const local = total(foods.filter(f => f.date === date))
  const sources = [...new Set([...(data?.nutrition ?? []),...(data?.activity ?? [])].map(row => row.source))]
  const last = data?.imports[0]
  const close = () => setModal(undefined)
  return <>
    <header className="page-heading"><div><div className="section-tag"><HeartPulse size={15}/>健康數據</div><h1>健康數據</h1><p>管理身體測量、Apple 健康快照與健檢紀錄</p></div></header>
    <div className="stack">
      <div className="segments">{['Apple 健康','身體數據','健康檢查'].map(m => <button key={m} aria-pressed={tab === m} onClick={() => setTab(m)}>{m}</button>)}</div>
      {tab === 'Apple 健康' && <>
        <section className="panel stack"><h2>Apple 健康資料交換</h2>
          <p className="muted">在 iPhone 執行捷徑並選擇日期範圍。取得 JSON 後回到這裡匯入。健康權限由 iOS 管理。</p>
          <div className="button-row"><a className="button" href={shortcut(settings.readShortcut)}><ExternalLink size={17}/>開啟 {settings.readShortcut}</a><button className="button primary" onClick={() => setModal({kind:'import'})}><ArrowDownToLine size={17}/>匯入健康 JSON</button></div>
          <p>{last ? '最近匯入 ' + new Date(last.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}) + ' · ' + last.range.start + ' 至 ' + last.range.end : '尚未匯入 Apple 健康資料'}</p>
          {last && <details><summary>匯入來源、日期範圍與限制</summary>
            {data?.imports.map(batch => <div className="inner-panel stack" key={batch.id}><strong>{batch.range.start} 至 {batch.range.end}</strong><small>{batch.sources.join('、') || '未提供來源'} · {batch.count} 筆 · {new Date(batch.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</small>
              {batch.approximate && <p className="muted">包含非完整快照、來源估算或依指紋去重的資料，結果可能有誤差。</p>}
              {!!batch.unsupported.length && <p>不支援或無法取得　{batch.unsupported.join('、')}</p>}</div>)}
          </details>}
        </section>
        <section className="panel stack"><div className="between wrap"><h2>每日營養比較</h2><DateSwitch date={date} change={d => {setDate(d);setSource('')}}/></div>
          <Field label="健康資料來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">採用可用的最佳快照</option>{sources.map(s => <option key={s}>{s}</option>)}</select></Field>
          <p className="muted">差值為 Apple 健康減去 App。每個項目保留個別來源與快照品質。</p>
          <div className="table-wrap"><table><thead><tr><th>項目</th><th>App 飲食</th><th>Apple 健康</th><th>差值</th></tr></thead><tbody>{keys.map(k => {
            const row = n[k], apple = row?.[k] ?? null, app = local[k]
            const amount = (v:number|null) => v == null ? '未取得' : fmt(v) + ' ' + unitOf(k)
            return <tr key={k}><th>{names[k]}</th><td>{amount(app)}</td><td>{amount(apple)}{row && <small>{row.source} · {row.completeness === 'complete' ? '完整' : row.completeness === 'partial' ? '部分' : '完整性未知'}</small>}</td><td>{app != null && apple != null ? amount(apple-app) : '—'}</td></tr>
          })}</tbody></table></div>
        </section>
        <section className="panel stack"><h2>當日活動</h2><p className="muted">步數及能量僅供參考。未佩戴 Apple Watch 時，活動資料可能不完整。數值請搭配來源閱讀。</p>
          <div className="detail-grid">{activityKeys.map(k => <div key={k}><small>{activityLabels[k]}</small><strong>{fmt(a[k]?.[k])}</strong>{a[k] && <small>{a[k]?.source} · {a[k]?.method === 'daily_total' ? '捷徑日總量' : a[k]?.method === 'selected_source' ? '指定來源' : '估算'} · {a[k]?.completeness === 'complete' ? '完整' : a[k]?.completeness === 'partial' ? '部分' : '完整性未知'}</small>}</div>)}</div>
        </section>
      </>}
      {tab === '身體數據' && <section className="panel stack">
        <div className="between wrap"><h2>身體測量</h2><button className="button primary" onClick={() => setModal({kind:'body'})}><Plus size={17}/>新增身體數據</button></div>
        {!bodies.length && <Empty icon={<Scale size={22}/>} title="尚無身體測量"/>}
        {bodies.map(row => <details className="inner-panel" key={row.id}><summary>{row.date}{row.time ? ' ' + row.time : ''} · {row.source}{row.weight_kg != null ? ' · ' + fmt(row.weight_kg) + ' kg' : ''}</summary>
          <div className="detail-grid">{bodyKeys.filter(k => row[k] != null).map(k => <div key={k}><small>{bodyLabels[k]}{(k === 'bmi' && row.calculatedBMI || k === 'waist_hip_ratio' && row.calculatedRatio) ? ' · 計算值' : ''}</small><strong>{fmt(row[k])}</strong></div>)}</div>
          {row.notes && <p>{row.notes}</p>}{row.source === '手動輸入' ? <button className="button" onClick={() => setModal({kind:'body',row})}>編輯身體數據</button>
          : <button className="button danger" onClick={async () => {
            if (window.confirm('刪除這筆已匯入的本機測量？')) try {await db.bodyMeasurements.delete(row.id);notify('已刪除本機測量')} catch (e) {notify(errorText(e))}
          }}>刪除本機測量</button>}</details>)}
      </section>}
      {tab === '健康檢查' && <section className="panel stack"><div className="between wrap"><h2>健檢紀錄</h2><button className="button primary" onClick={() => setModal({kind:'lab'})}><Plus size={17}/>新增健檢紀錄</button></div>
        <p className="muted">保留原報告單位和參考範圍。健康判讀請依報告與醫師說明。</p>
        {!labs.length && <Empty icon={<FlaskConical size={22}/>} title="尚無健檢紀錄"/>}
        {labs.map(row => <LabRow row={row} key={row.id} edit={() => setModal({kind:'lab',row})}/>)}
      </section>}
    </div>
    {modal?.kind === 'import' && <HealthJSON close={close} notify={notify}/>}
    {modal?.kind === 'body' && <BodyEditor initial={modal.row} date={today()} close={close} notify={notify}/>}
    {modal?.kind === 'lab' && <LabEditor initial={modal.row} date={today()} close={close} notify={notify}/>}
  </>
}

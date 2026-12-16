import { useState, type CSSProperties } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownToLine, ChevronRight, ExternalLink, Plus, Scale } from 'lucide-react'
import {
  activityKeys, activityLabels, bodyKeys, bodyLabels, bodySchema, errorText, fmt, id, appleKeys,
  names, previewHealthImport, filterRestingEnergy, shift, shortcut, today, now, isBackfilledMeasurement, total, displayUnit, type Body, type Food, type Settings,
} from './domain'
import { db, importHealth, selectDaily } from './db'
import { DateSwitch, Empty, Field, JsonInput, LocalDateField, Modal, Notice, NumberField, Warning, useConfirmation, useSubmit, type Notify } from './ui'
import { HealthSparkline } from './health-sparkline'

const round = (n:number) => Math.round(n * 100) / 100
type BodyKey = typeof bodyKeys[number]
const composition = ['weight_kg','height_cm','body_fat_percent','bmi','fat_mass_kg','water_percent'] as const
const muscle = ['muscle_mass_kg','skeletal_muscle_kg','lean_mass_kg'] as const
const metabolism = bodyKeys.filter(key => ![...composition,...muscle].some(item => item === key))
const measurementDate = (row:Body) => row.date + (row.time ? ' ' + row.time : '') + (isBackfilledMeasurement(row) ? '（補登）' : '')
const bodyName = (key:BodyKey) => bodyLabels[key].split('（')[0]
const bodyUnit = (key:BodyKey) => bodyLabels[key].match(/（([^）]+)）$/)?.[1] ?? ''
const bodyTones = ['var(--nutrient-protein)','var(--nutrient-sugar)','var(--nutrient-fat)','var(--nutrient-fiber)']
const importTones = ['var(--nutrient-protein)','var(--nutrient-carbs)','var(--nutrient-fiber)','var(--nutrient-calories)','var(--nutrient-fat)','var(--nutrient-sodium)']
const activeMetrics = ['steps','active_energy_kcal','resting_energy_kcal'] as const
const extraActivity = activityKeys.filter(key => !activeMetrics.some(metric => key === metric))
const displayDateTime = (at:string) => new Date(at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})
const shortImportTime = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const historyHighlights = ['weight_kg','bmi','body_fat_percent','muscle_mass_kg','skeletal_muscle_kg','bmr_kcal'] as const
function rowSummary(row:Body) {
  const highlights = historyHighlights.filter(key => row[key] != null)
  return highlights.length ? highlights : bodyKeys.filter(key => row[key] != null).slice(0,3)
}

function BodyEditor({initial, date, close, notify}: {initial?:Body, date:string, close:()=>void, notify:Notify}) {
  const [row,setRow] = useState<Body>(() => initial ?? bodySchema.parse({id:id(), date, time:null, source:'手動輸入', recordedAt:now(), notes:'', calculatedBMI:false, calculatedRatio:false}))
  const patch = (update:Partial<Body>) => setRow(previous => ({...previous,...update}))
  const {confirm,confirmation} = useConfirmation()
  const [changed,setChanged] = useState(false)
  const change = (update:Partial<Body>) => {setChanged(true);patch(update)}
  const submit = useSubmit(async () => {
    if (row.calculatedBMI && !(row.height_cm && row.weight_kg)) throw Error('計算 BMI 需要身高與體重')
    if (row.calculatedRatio && !(row.waist_cm && row.hip_cm)) throw Error('計算腰臀比需要腰圍與臀圍')
    const bmi = row.calculatedBMI ? round(row.weight_kg! / (row.height_cm! / 100) ** 2) : row.bmi
    const waist_hip_ratio = row.calculatedRatio ? round(row.waist_cm! / row.hip_cm!) : row.waist_hip_ratio
    await db.bodyMeasurements.put(bodySchema.parse({...row,bmi,waist_hip_ratio}))
    notify('身體數據已儲存');close()
  })
  const fields = (keys:readonly BodyKey[]) => <div className="health-input-list">{keys.map(key =>
    <NumberField key={key} label={bodyLabels[key]} value={row[key]} change={v => change({[key]:v, ...(key === 'bmi' ? {calculatedBMI:false} : key === 'waist_hip_ratio' ? {calculatedRatio:false} : {})})}/>)}</div>
  return <><Modal title={initial ? '編輯身體數據' : '新增身體數據'} page editor submitId="body-editor" saveLabel="儲存身體數據" saving={submit.busy} close={async () => {
    if (!submit.busy && (!changed || await confirm({title:'放棄變更',message:'這次的測量資料尚未儲存。',accept:'放棄變更',danger:true}))) close()
  }}>
    <form className="stack food-editor body-editor" id="body-editor" onSubmit={submit.submit}>
      <section className="panel stack"><h2>測量時間</h2><div className="form-grid health-dates">
        <LocalDateField label="測量日期" required value={row.date} change={date => change({date})}/>
        <LocalDateField label="測量時間（可留空）" time value={row.time ?? ''} change={time => change({time:time || null})}/>
      </div></section>
      <section className="panel stack"><div><h2>體重與身體組成</h2><small className="muted">未知的數值可留白。</small></div>
        {fields(composition)}
        <label className="check"><input type="checkbox" checked={row.calculatedBMI} onChange={e => change({calculatedBMI:e.target.checked})}/>以身高與體重計算 BMI</label>
      </section>
      <details className="panel food-disclosure"><summary>肌肉與去脂體重 <small>{muscle.filter(key => row[key] != null).length} 項已填</small></summary>{fields(muscle)}</details>
      <details className="panel food-disclosure" open={row.calculatedRatio || undefined}><summary>代謝與其他測量 <small>{metabolism.filter(key => row[key] != null).length} 項已填</small></summary>{fields(metabolism)}
        <label className="check"><input type="checkbox" checked={row.calculatedRatio} onChange={e => change({calculatedRatio:e.target.checked})}/>以腰圍與臀圍計算腰臀比</label>
      </details>
      <section className="panel stack"><h2>來源與備註</h2><p className="muted">資料來源 {row.source}</p><Field label="備註"><textarea value={row.notes} onChange={e => change({notes:e.target.value})}/></Field></section>
      <Warning message={submit.error}/>
      {initial && <button type="button" className="button danger" disabled={submit.busy} onClick={async () => {
        if (await confirm({title:'刪除身體測量',message:'刪除這筆本機身體數據？',accept:'確認刪除',danger:true})) {
          try {await db.bodyMeasurements.delete(row.id);notify('身體數據已刪除');close()} catch (error) {notify(errorText(error))}
        }
      }}>刪除身體數據</button>}
    </form>
  </Modal>{confirmation}</>
}
function HealthJSON({close,notify,onResult}: {close:()=>void,notify:Notify,onResult:(value:string)=>void}) {
  const [raw,setRaw] = useState('')
  const [parsed,setParsed] = useState<ReturnType<typeof previewHealthImport>>()
  const [includeResting,setIncludeResting] = useState(false)
  const {confirm,confirmation} = useConfirmation()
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
    await importHealth(preview)
    onResult('已處理 ' + count + ' 筆有效資料 · ' + preview.range.start + ' 至 ' + preview.range.end + (parsed?.skipped.length ? ' · 略過 ' + parsed.skipped.length + ' 筆或欄位' : ''))
    notify('Apple 健康資料已匯入');close()
  })
  const phase = !preview ? 0 : submit.busy ? 2 : 1
  return <><Modal title="匯入 Apple 健康資料" page close={close}>
    <div className="stack">
      <header className="food-page-heading"><h1>匯入 Apple 健康資料</h1><p>使用健康查詢捷徑輸出的 JSON。</p></header>
      <ol className="import-steps" aria-label="匯入進度">{['匯入資料','確認內容','完成儲存'].map((label,index) =>
        <li key={label} aria-current={phase === index ? 'step' : undefined}>{label}</li>)}</ol>
      {!preview ? <section className="panel stack"><h2>匯入資料</h2><JsonInput value={raw} change={v => {setRaw(v);setProblem('')}} error={setProblem} run={() => {
        try {setParsed(previewHealthImport(raw));setIncludeResting(false);setProblem('')} catch (e) {setProblem(errorText(e))}
      }}/></section> : <>
        <section className="panel stack health-preview-title"><div><h2>匯入預覽</h2><p>查詢期間 {preview.range.start} 至 {preview.range.end}</p></div>
        <strong className="health-preview-total">{count} 筆有效紀錄</strong><p className="muted">{preview.timezone} · 匯出於 {displayDateTime(preview.exported_at)}</p></section>
        <section className="panel stack"><div><h2>依資料類型查看</h2><p className="muted">同一則每日活動可能包含步數及多種能量，分類筆數可能重疊。</p></div>
        <dl className="health-preview-counts health-import-counts">{[
          ['身體測量',preview.body_measurements.length],['營養每日資料',preview.nutrition_daily.length],
          ['步數',preview.activity_daily.filter(row => row.steps != null).length],['活動能量',preview.activity_daily.filter(row => row.active_energy_kcal != null).length],
          ['靜態能量',preview.activity_daily.filter(row => row.resting_energy_kcal != null).length],['原始樣本',preview.samples.length],
          ...extraActivity.flatMap(key => {
            const count = preview.activity_daily.filter(row => row[key] != null).length
            return count ? [[activityLabels[key].split('（')[0],count]] : []
          }),
        ].map(([label,value],index) => <div key={label} style={{'--metric-tone':importTones[index % importTones.length]} as CSSProperties}><dt>{label}</dt><dd>{value} 筆</dd></div>)}</dl>
        </section>
        <section className="panel stack"><h2>匯入設定</h2>
          <label className="check"><input type="checkbox" checked={includeResting} onChange={async e => {
            if (!e.target.checked) {setIncludeResting(false);return}
            if (await confirm({title:'確認匯入靜態能量',message:'請確認捷徑輸出的靜態能量日期。日期不明的資料仍會略過。',accept:'啟用匯入'})) setIncludeResting(true)
          }}/>匯入靜態能量</label><p className="muted">靜態能量預設略過。</p>
        </section>
        <section className="panel stack health-import-review"><h2>驗證資訊</h2>
          {!!parsed?.corrections.length && <details><summary>已辨識的欄位別名</summary><p>{parsed.corrections.join('、')}</p></details>}
          {!!parsed?.skipped.length && <details className="health-import-warning" open><summary>略過 {parsed.skipped.length} 筆或欄位</summary><ul>{parsed.skipped.map((reason,index) => <li key={index}>{reason}</li>)}</ul></details>}
          {possible && <p className="health-import-warning">同日期與來源已有資料，可能重複。匯入會依既有規則更新紀錄。</p>}
          {preview.activity_daily.some(row => row.completeness !== 'complete' || row.steps == null || row.active_energy_kcal == null) && <p className="health-import-warning">部分活動資料未取得或不完整。</p>}
          {(!preview.nutrition_daily.length || !preview.body_measurements.length || !preview.activity_daily.length) && <small className="muted">本次未包含：{[!preview.nutrition_daily.length ? '營養' : '',!preview.body_measurements.length ? '身體測量' : '',!preview.activity_daily.length ? '活動' : ''].filter(Boolean).join('、')}</small>}
          {!count && <p className="health-import-warning">目前沒有可匯入的有效資料。</p>}
          {!!preview.unsupported.length && <p>捷徑標記不支援或無法取得的項目　{preview.unsupported.join('、')}</p>}
          <details><summary>查看驗證後的 JSON</summary><pre className="code preview-text">{JSON.stringify(preview,null,2)}</pre></details>
        </section>
        <div className="button-row import-save health-import-save"><button className="button" onClick={() => setParsed(undefined)}>返回 JSON</button><button className="button primary" disabled={submit.busy || !count} onClick={() => void submit.submit()}>確認匯入健康資料</button></div>
      </>}
      <Warning message={problem || submit.error}/>
    </div>
  </Modal>{confirmation}</>
}
export function Health({settings,notify,foods}: {settings:Settings,notify:Notify,foods:Food[]}) {
  const [tab,setTab] = useState(/\/(apple|import|update)$/.test(location.hash) ? 'Apple 健康' : '身體數據')
  const [date,setDate] = useState(today)
  const [source,setSource] = useState('')
  const [modal,setModal] = useState<{kind:'import'|'update'}|{kind:'body',row?:Body}|undefined>(() => location.hash.endsWith('/import') ? {kind:'import'} : location.hash.endsWith('/update') ? {kind:'update'} : undefined)
  const [history,setHistory] = useState<BodyKey|'all'>()
  const [selectedId,setSelectedId] = useState<string>()
  const [importResult,setImportResult] = useState('')
  const bodies = useLiveQuery(() => db.bodyMeasurements.orderBy('date').reverse().toArray().then(rows => rows.sort((a,b) => (b.date+(b.time ?? "")).localeCompare(a.date+(a.time ?? "")))),[],[])
  const data = useLiveQuery(async () => ({
    nutrition: await db.healthNutritionDaily.where('date').equals(date).toArray(),
    activity: await db.healthActivityDaily.where('date').between(shift(date,-6),date,true,true).toArray(),
    imports: await db.healthImportHistory.orderBy('at').reverse().limit(10).toArray(),
  }),[date])
  const n = selectDaily(data?.nutrition ?? [],appleKeys,date,source)
  const a = selectDaily(data?.activity ?? [],activityKeys,date,source)
  const local = total(foods.filter(f => f.date === date))
  const sources = [...new Set([...(data?.nutrition ?? []),...(data?.activity ?? []).filter(row => row.date === date)].map(row => row.source))]
  const last = data?.imports[0]
  const close = () => setModal(undefined)
  const addBody = () => setModal({kind:'body'})
  const latestWeight = bodies.find(row => row.weight_kg != null && row.weight_kg > 0)
  const points = (key:BodyKey) => {
    const byDate = new Map<string,{date:string,value:number}>()
    for (const row of bodies) if (!byDate.has(row.date) && row[key] != null) byDate.set(row.date,{date:row.date,value:row[key]})
    return [...byDate.values()].reverse()
  }
  const steps = Array.from({length:7},(_,index) => shift(date,index-6)).flatMap(day => {
    const value = selectDaily(data?.activity ?? [],['steps'],day,source).steps?.steps
    return value == null ? [] : [{date:day,value}]
  })
  const historyRows = history === 'all' || history == null ? bodies : bodies.filter(row => row[history] != null)
  const monthly = new Map<string,Body[]>()
  for (const row of historyRows) {
    const month = row.date.slice(0,7)
    const group = monthly.get(month)
    if (group) group.push(row)
    else monthly.set(month,[row])
  }
  const historyLabel = history === 'all' || history == null ? '身體測量歷史' : bodyName(history)
  const historyMetric = history === 'all' || history == null ? 'weight_kg' : history
  const historyPoints = points(historyMetric).filter(point => historyMetric !== 'weight_kg' || point.value > 0)
  const latestPoint = historyPoints.at(-1)
  const historyLatest = historyRows.find(row => row.date === latestPoint?.date && row[historyMetric] === latestPoint.value)
  const historyDelta = latestPoint && historyPoints.length > 1 ? latestPoint.value - historyPoints[0].value : null
  const validHistoryCount = historyRows.filter(row => bodyKeys.some(key => row[key] != null)).length
  const selected = bodies.find(row => row.id === selectedId)
  const changeDate = (day:string) => {setDate(day);setSource('')}
  return <div className="analysis-page stack">
    <header className="analysis-heading"><div className="between wrap"><h1>健康數據</h1><button className="button" onClick={() => setModal({kind:'update'})}>更新資料</button></div>
      <p>{last ? <>最近成功匯入 <time dateTime={last.at} title={displayDateTime(last.at)}>{shortImportTime.format(new Date(last.at))}</time></> : '尚未匯入 Apple 健康資料'}</p>
    </header>
    {importResult && <div className="notice between health-import-result"><span role="status">{importResult}</span><button className="button plain" onClick={() => setImportResult('')}>關閉通知</button></div>}
    <div className="stack">
      <div className="segments health-tabs">{['Apple 健康','身體數據'].map(m => <button key={m} aria-pressed={tab === m} onClick={() => setTab(m)}>{m}</button>)}</div>
      {tab === 'Apple 健康' && <>
        <section className="panel stack"><h2>匯入來源</h2>
          <p>{last ? last.range.start + ' 至 ' + last.range.end : '可從更新資料匯入查詢捷徑的結果。'}</p>
          {last && <details><summary>匯入詳細資訊</summary>
            {data?.imports.map(batch => <div className="inner-panel stack" key={batch.id}><strong>{batch.range.start} 至 {batch.range.end}</strong><small>匯出時間 {batch.exportedAt} · {batch.timezone ?? 'Asia/Taipei'}</small><small>{batch.sources.join('、') || '未提供來源'} · {batch.count} 筆 · {new Date(batch.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</small>
              {batch.approximate && <p className="muted">包含不完整紀錄、來源估算或依指紋去重的資料，結果可能有誤差。</p>}
              {!!batch.unsupported.length && <p>不支援或無法取得　{batch.unsupported.join('、')}</p>}</div>)}
          </details>}
        </section>
        <section className="panel stack"><div className="between wrap"><h2>每日營養比較</h2><DateSwitch date={date} change={changeDate}/></div>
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
      {tab === '身體數據' && <>
        <section className="stack">
          <div className="between wrap"><h2>身體組成</h2><button className="button primary" onClick={addBody}><Plus size={17}/>新增身體數據</button></div>
          <button className="health-weight" onClick={() => setHistory('weight_kg')}>
            <span><small>最近有效體重</small><strong>{latestWeight ? fmt(latestWeight.weight_kg) : '尚未記錄'} {latestWeight && <em>公斤</em>}</strong>
              {latestWeight && <small>{measurementDate(latestWeight)} · {latestWeight.source}</small>}</span>
            <HealthSparkline points={points('weight_kg').slice(-12)}/><ChevronRight size={20}/>
          </button>
          <div className="health-metric-grid">
            {(['body_fat_percent','bmi','muscle_mass_kg','bmr_kcal'] as const).map((key,index) => {
              const row = bodies.find(item => item[key] != null)
              return <button key={key} className="body-metric" style={{'--metric-tone':bodyTones[index]} as CSSProperties} onClick={() => setHistory(key)}>
                <small>{bodyName(key)}{key === 'bmi' && row?.calculatedBMI && ' · 計算值'}</small>
                <strong>{row ? fmt(row[key]) : '尚未記錄'} {row && <em>{bodyUnit(key)}</em>}</strong>
                {row && <small>{measurementDate(row)} · {row.source}</small>}
              </button>
            })}
          </div>
          <details className="panel analysis-note"><summary>其他身體指標</summary><div className="health-extra-metrics">
            {bodyKeys.filter(key => !['weight_kg','body_fat_percent','bmi','muscle_mass_kg','bmr_kcal'].includes(key)).map(key => {
              const row = bodies.find(item => item[key] != null)
              return <button key={key} className="quick-link" onClick={() => setHistory(key)}><span>{bodyName(key)}</span><small>{row ? fmt(row[key]) + ' ' + bodyUnit(key) + ' · ' + row.date + ' · ' + row.source : '尚未記錄'}</small><ChevronRight size={16}/></button>
            })}
          </div></details>
        </section>
        <section className="panel stack health-activity">
          <div className="between wrap"><h2>日常活動</h2><DateSwitch date={date} change={changeDate}/></div>
          <div className="health-steps between"><div><small>步數 · {date}</small><strong>{a.steps?.steps == null ? '尚無紀錄' : fmt(a.steps.steps)} {a.steps?.steps != null && <em>步</em>}</strong>
            {a.steps && <small>{a.steps.source}{steps.length > 1 && ' · 近 7 天'}</small>}</div><HealthSparkline points={steps}/></div>
          <div className="health-metric-grid">{activeMetrics.slice(1).map((key,index) => <div className="body-metric" key={key} style={{'--metric-tone':bodyTones[index+1]} as CSSProperties}>
            <small>{activityLabels[key].split('（')[0]}</small><strong>{a[key]?.[key] == null ? '尚無紀錄' : fmt(a[key][key])} {a[key]?.[key] != null && <em>大卡</em>}</strong>
            {a[key] && <small>{a[key].source}</small>}</div>)}</div>
          <details className="analysis-note"><summary>活動數據說明</summary><p>能量分開呈現，僅供參考。未全天佩戴 Apple Watch 時，活動紀錄可能不完整。</p></details>
        </section>
        <section className="panel health-record-links"><h2>測量與資料管理</h2>
          <button className="quick-link" onClick={() => setHistory('all')}>身體測量歷史 <ChevronRight size={16}/></button>
          {bodies[0] && <button className="quick-link" onClick={() => setModal({kind:'body',row:bodies[0]})}>編輯身體數據 <small>{bodies[0].date}</small><ChevronRight size={16}/></button>}
          <button className="quick-link" onClick={() => setTab('Apple 健康')}>匯入來源與營養比較 <ChevronRight size={16}/></button>
        </section>
      </>}
    </div>
    {history && <Modal title={historyLabel} page close={() => setHistory(undefined)}><div className="stack health-history">
      <header className="food-page-heading"><h1>{historyLabel}</h1></header>
      <section className="panel metric-highlights history-summary-strip">
        <div className="between wrap"><small>最近有效{bodyName(historyMetric)} · {validHistoryCount} 筆有效測量</small><button className="button primary" onClick={addBody}>新增身體數據</button></div>
        <strong>{latestPoint ? fmt(latestPoint.value) : '尚未記錄'} {latestPoint && <em>{bodyUnit(historyMetric)}</em>}</strong>
        {historyLatest && <small>{measurementDate(historyLatest)} · {historyLatest.source}</small>}
        {historyDelta != null && <small>期間變化 {historyDelta > 0 ? '+' : ''}{fmt(historyDelta)} {bodyUnit(historyMetric)}</small>}
        {history !== 'all' && <HealthSparkline points={historyPoints.slice(-30)}/>}
      </section>
      {!historyRows.length && <Empty icon={<Scale size={22}/>} title="尚無身體測量">可從上方新增測量紀錄。</Empty>}
      {[...monthly].map(([month,items]) => <section className="panel history-month" key={month}><h2>{month.slice(0,4)} 年 {Number(month.slice(5))} 月</h2>
        {items.map(row => {
          const metrics = rowSummary(row)
          const primary = history === 'all' ? metrics[0] : history
          return <button className="health-timeline-row" key={row.id} onClick={() => setSelectedId(row.id)}>
            <span className="timeline-date"><strong>{row.date.slice(5).replace('-','/')}</strong>{row.time && <small>{row.time}</small>}</span>
            <span className="timeline-readings">
              <strong>{primary != null ? [bodyName(primary),fmt(row[primary]),bodyUnit(primary)].filter(Boolean).join(' ') : '身體測量'}</strong>
              {metrics.some(key => key !== primary) && <small>{metrics.filter(key => key !== primary).map(key => [bodyName(key),fmt(row[key]),bodyUnit(key)].filter(Boolean).join(' ')).join(' · ')}</small>}
              <small>{row.source}{isBackfilledMeasurement(row) && ' · 補登'}</small>
            </span><ChevronRight size={17}/>
          </button>
        })}
      </section>)}
    </div></Modal>}
    {selected && <Modal title="身體測量詳細資訊" page close={() => setSelectedId(undefined)}
      action={<button className="button" onClick={() => setModal({kind:'body',row:selected})}>編輯身體數據</button>}>
      <div className="stack"><header className="food-page-heading"><h1>身體測量詳細資訊</h1><p>{measurementDate(selected)} · {selected.source}</p></header>
        <dl className="panel health-preview-counts">{bodyKeys.filter(key => selected[key] != null).map(key => <div key={key}>
          <dt>{bodyName(key)}{(key === 'bmi' && selected.calculatedBMI || key === 'waist_hip_ratio' && selected.calculatedRatio) && ' · 計算值'}</dt><dd>{fmt(selected[key])} {bodyUnit(key)}</dd>
        </div>)}</dl>
        {selected.notes && <section className="panel"><h2>備註</h2><p>{selected.notes}</p></section>}
      </div>
    </Modal>}
    {modal?.kind === 'update' && <Modal title="更新資料" sheet close={close}><div className="stack">
      <p className="muted">{last ? '最近成功匯入 ' + displayDateTime(last.at) : '尚未成功匯入 Apple 健康資料'}</p>
      <a className="quick-link" href={shortcut(settings.readShortcut)}><span><strong>查詢健康資料</strong><small>執行「{settings.readShortcut}」捷徑</small></span><ExternalLink size={17}/></a>
      <button className="quick-link" onClick={() => setModal({kind:'import'})} aria-label="匯入健康 JSON"><span><strong>匯入健康資料</strong><small>貼上或選擇捷徑輸出的 JSON</small></span><ArrowDownToLine size={17}/></button>
    </div></Modal>}
    {modal?.kind === 'import' && <HealthJSON close={close} notify={notify} onResult={setImportResult}/>}
    {modal?.kind === 'body' && <BodyEditor initial={modal.row} date={today()} close={close} notify={notify}/>}
  </div>
}

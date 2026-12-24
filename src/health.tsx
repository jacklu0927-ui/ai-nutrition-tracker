import { GuideButton } from './guide'
import { useReloadDraft } from './reload-guard'
import { AIBodyImport } from './ai-body-import'
import { useMemo,useState, type CSSProperties } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownToLine, ChevronRight, ExternalLink, Plus, Scale } from 'lucide-react'
import {
  bodyKeys, bodyLabels, bodySchema, errorText, fmt, fmtAmount, id, appleKeys,
  names, previewHealthImport, shift, shortcut, today, now, isBackfilledMeasurement, total, displayUnit, type Body, type Food, type Settings,
} from './domain'
import { db, importHealth, selectDaily } from './db'
import { JsonClearButton, DateSwitch, Empty, Field, JsonInput, LocalDateField, Modal, Notice, NumberField, Warning, useConfirmation, useSubmit, type Notify } from './ui'
import { bodyMeasurementIndex,effectiveBody } from './body-changes'
import { BMIReading,BodyChange,BodyMeasurementSources } from './body-change-view'

const round = (n:number) => Math.round(n * 100) / 100
type BodyKey = typeof bodyKeys[number]
const comparisonPrimary = ['calories','protein','carbs','fat'] as const
const mainBodyMetrics = ['body_fat_percent','bmi','muscle_mass_kg','bmr_kcal'] as const
const extraBodyMetrics = bodyKeys.filter(key => key !== 'weight_kg' && !mainBodyMetrics.some(metric => metric === key))
const composition = ['weight_kg','height_cm','body_fat_percent','bmi','fat_mass_kg','water_percent'] as const
const muscle = ['muscle_mass_kg','skeletal_muscle_kg','lean_mass_kg'] as const
const metabolism = bodyKeys.filter(key => ![...composition,...muscle].some(item => item === key))
const measurementDate = (row:Body) => row.date + (row.time ? ' ' + row.time : '') + (isBackfilledMeasurement(row) ? '（補登）' : '')
const bodyName = (key:BodyKey) => bodyLabels[key].split('（')[0]
const bodyUnit = (key:BodyKey) => bodyLabels[key].match(/（([^）]+)）$/)?.[1] ?? ''
const bodyTones = ['var(--nutrient-protein)','var(--nutrient-sugar)','var(--nutrient-fat)','var(--nutrient-fiber)']
const importTones = ['var(--nutrient-protein)','var(--nutrient-carbs)','var(--nutrient-fiber)','var(--nutrient-calories)','var(--nutrient-fat)','var(--nutrient-sodium)']
const displayDateTime = (at:string) => new Date(at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})
const shortImportTime = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const historyHighlights = ['weight_kg','bmi','body_fat_percent','muscle_mass_kg','skeletal_muscle_kg','bmr_kcal'] as const
function rowSummary(row:Body) {
  const highlights = historyHighlights.filter(key => row[key] != null)
  return highlights.length ? highlights : bodyKeys.filter(key => row[key] != null).slice(0,3)
}

function BodyEditor({initial, date, close, notify}: {initial?:Body, date:string, close:()=>void, notify:Notify}) {
  const [baseline] = useState<Body>(() => initial ?? bodySchema.parse({id:id(), date, time:null, source:'手動輸入', recordedAt:now(), notes:'', calculatedBMI:false, calculatedRatio:false}))
  const [row,setRow] = useState(baseline)
  const change = (update:Partial<Body>) => setRow(previous => ({...previous,...update}))
  const {confirm,confirmation} = useConfirmation()
  const changed = JSON.stringify(row) !== JSON.stringify(baseline)
  useReloadDraft(changed)
  const submit = useSubmit(async () => {
    if (row.calculatedBMI && !(row.height_cm && row.weight_kg)) throw Error('計算 BMI 需要身高與體重')
    if (row.calculatedRatio && !(row.waist_cm && row.hip_cm)) throw Error('計算腰臀比需要腰圍與臀圍')
    const unchangedBMI = initial?.calculatedBMI && row.height_cm === initial.height_cm && row.weight_kg === initial.weight_kg
    const unchangedRatio = initial?.calculatedRatio && row.waist_cm === initial.waist_cm && row.hip_cm === initial.hip_cm
    const bmi = row.calculatedBMI && !unchangedBMI ? round(row.weight_kg! / (row.height_cm! / 100) ** 2) : row.bmi
    const waist_hip_ratio = row.calculatedRatio && !unchangedRatio ? round(row.waist_cm! / row.hip_cm!) : row.waist_hip_ratio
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
      <section className="panel stack"><h2>體重與身體組成</h2>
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
type HealthPreview = ReturnType<typeof previewHealthImport>
type HealthImportResult = {title:string; summary:string; parsed:HealthPreview}
const completenessLabel = {complete:'完整',partial:'部分',unknown:'完整性未知'} as const

function missingDailyDates({start,end}:HealthPreview['batch']['range'], dates:string[]) {
  const gaps:string[] = []
  let next = start
  for (const date of [...new Set(dates),shift(end,1)].sort()) {
    if (next < date) {
      const last = shift(date,-1)
      gaps.push(next === last ? next : next + ' 至 ' + last)
    }
    next = shift(date,1)
  }
  return gaps
}

function HealthImportDetails({parsed,possible,json}: {parsed:HealthPreview; possible?:boolean; json?:HealthPreview['batch']}) {
  const [open,setOpen] = useState(false)
  const {batch,skipped,corrections} = parsed
  return <details className="health-import-review" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>匯入詳細資訊</summary>
    {open && <div className="stack">
      {skipped.length > 0 && <div><strong>略過的紀錄或欄位</strong><ul>{skipped.map((reason,index) => <li key={index}>{reason}</li>)}</ul></div>}
      {possible && <p>同日期與來源已有資料。</p>}
      {batch.unsupported.length > 0 && <p>未支援或未取得：{batch.unsupported.join('、')}</p>}
      {([
        ['每日營養',batch.nutrition_daily.filter(row => appleKeys.some(key => row[key] != null)).map(row => row.date)],
      ] as const).map(([label,dates]) => {
        const gaps = missingDailyDates(batch.range,dates)
        return gaps.length > 0 && <p key={label}>沒有{label}資料：{gaps.join('、')}</p>
      })}
      <ul>{[
        ...batch.nutrition_daily.map(row => ({row,label:'每日營養',missing:appleKeys.filter(key => row[key] == null).map(key => names[key]),status:completenessLabel[row.completeness]})),
        ...batch.body_measurements.map(row => ({row,label:'身體測量',missing:bodyKeys.filter(key => row[key] == null).map(bodyName),status:undefined})),
      ].map(({row,label,missing,status},index) => <li key={index}>
        {row.date} · {label} · {row.source}{status && ' · ' + status}{missing.length > 0 && <div>缺少：{missing.join('、')}</div>}
      </li>)}</ul>
      {corrections.length > 0 && <details><summary>已辨識的欄位別名</summary><p>{corrections.join('、')}</p></details>}
      {json && <details><summary>查看驗證後的 JSON</summary><pre className="code preview-text">{JSON.stringify({ ...json, activity_daily:undefined },null,2)}</pre></details>}
    </div>}
  </details>
}

function HealthJSON({close,onResult}: {close:()=>void,onResult:(value:HealthImportResult)=>void}) {
  const [raw,setRaw] = useState('')
  const [parsed,setParsed] = useState<HealthPreview>()
  useReloadDraft(raw.length > 0 || parsed != null)
  const preview = parsed?.batch
  const possible = useLiveQuery(async () => {
    if (!parsed) return false
    const {start,end} = parsed.batch.range
    const prior = await Promise.all([db.healthNutritionDaily,db.bodyMeasurements].map(table => table.where('date').between(start,end,true,true).toArray()))
    const incoming = [parsed.batch.nutrition_daily,parsed.batch.body_measurements]
    return prior.some((rows,index) => rows.some(row => incoming[index].some(next => next.date === row.date && next.source === row.source)))
  },[parsed])
  const nutrition = preview?.nutrition_daily.filter(row => appleKeys.some(key => row[key] != null)) ?? []
  const bodies = preview?.body_measurements.filter(row => bodyKeys.some(key => row[key] != null)) ?? []
  const count = preview ? nutrition.length + bodies.length + preview.samples.length : 0
  const [problem,setProblem] = useState('')
  const submit = useSubmit(async () => {
    if (!preview || !parsed) return
    const result = await importHealth(preview).catch(error => {
      throw Error('健康資料匯入失敗，未儲存任何紀錄。' + errorText(error))
    })
    const omitted = parsed.batch.activity_daily.length - preview.activity_daily.length + parsed.batch.samples.length - preview.samples.length
    const skipped = result.skipped + parsed.skippedRows
    const title = result.duplicate ? '資料已匯入，無須重複更新'
      : result.added || result.updated ? '健康資料匯入完成' : '沒有新增或更新的健康資料'
    onResult({title,summary:`新增 ${fmt(result.added,'count')} 筆 · 更新 ${fmt(result.updated,'count')} 筆 · 略過 ${fmt(skipped,'count')} 筆`,parsed})
    close()
  })
  const phase = !preview ? 0 : submit.busy ? 2 : 1
  return <><Modal title="匯入 Apple 健康資料" page action={<GuideButton topic="apple" chapter={1}/>} close={() => {if (!submit.busy) close()}}>
    <div className="stack">
      <ol className="import-steps" aria-label="匯入進度">{['匯入資料','確認內容','完成儲存'].map((label,index) =>
        <li key={label} aria-current={phase === index ? 'step' : undefined}>{label}</li>)}</ol>
      {!preview ? <section className="panel stack"><p>使用健康查詢捷徑輸出的 JSON。</p><JsonInput hasIssue={!!problem} clear={() => {setRaw('');setProblem('');setParsed(undefined)}} value={raw} change={v => {setRaw(v);setProblem('')}} error={setProblem} run={() => {
        try {setParsed(previewHealthImport(raw));setProblem('')} catch (e) {setProblem(errorText(e))}
      }}/></section> : <>
        <section className="panel stack health-preview-title"><div><h2>匯入預覽</h2><p>查詢期間 {preview.range.start} 至 {preview.range.end}</p></div>
        <dl className="health-preview-counts health-import-counts">{([
          ['每日營養',new Set(nutrition.map(row => row.date)).size,'天'],
          ['身體測量',bodies.length,'筆'],
        ] as const).map(([label,value,unit],index) => <div key={label} style={{'--metric-tone':importTones[index]} as CSSProperties}><dt>{label}</dt><dd>{fmt(value,'count')} {unit}</dd></div>)}</dl>
        {preview.samples.length > 0 && <small>原始樣本 {fmt(preview.samples.length,'count')} 筆</small>}
        </section>
        {parsed && <section className="panel stack">
          {parsed.skippedRows > 0 ? <p className="muted">將略過 {fmt(parsed.skippedRows,'count')} 筆紀錄</p>
            : parsed.skipped.length > 0 && <p className="muted">有資料未通過驗證，原因見詳細資訊。</p>}
          {!count && <Warning message="目前沒有可匯入的有效資料。"/>}
          <HealthImportDetails parsed={parsed} possible={possible} json={preview}/>
        </section>}
        <div className="button-row import-save health-import-save"><button className="button" disabled={submit.busy} onClick={() => setParsed(undefined)}>返回 JSON</button><JsonClearButton disabled={submit.busy} onClick={() => {setParsed(undefined);setRaw('');setProblem('')}}/><button className="button primary" disabled={submit.busy || !count} onClick={() => void submit.submit()}>確認匯入健康資料</button></div>
      </>}
      <Warning message={problem || submit.error}/>
    </div>
  </Modal></>
}
export function Health({settings,notify,foods}: {settings:Settings,notify:Notify,foods:Food[]}) {
  const [tab,setTab] = useState(/\/(apple|import|update)$/.test(location.hash) ? 'Apple 健康' : '身體數據')
  const [extraOpen,setExtraOpen] = useState(false)
  const [date,setDate] = useState(today)
  const [source,setSource] = useState('')
  const [modal,setModal] = useState<{kind:'import'|'update'|'ai-body'}|{kind:'body',row?:Body}|undefined>(() => location.hash.endsWith('/import') ? {kind:'import'} : location.hash.endsWith('/update') ? {kind:'update'} : undefined)
  const [history,setHistory] = useState<BodyKey|'all'>()
  const [selectedId,setSelectedId] = useState<string>()
  const [importResult,setImportResult] = useState<HealthImportResult>()
  const measurements = useLiveQuery(() => db.bodyMeasurements.toArray(),[],[])
  const comparisons = useMemo(() => bodyMeasurementIndex(measurements),[measurements])
  const bodies = comparisons.rows
  const data = useLiveQuery(async () => ({
    nutrition: await db.healthNutritionDaily.where('date').equals(date).toArray(),
    imports: await db.healthImportHistory.orderBy('at').reverse().limit(10).toArray(),
  }),[date])
  const n = selectDaily(data?.nutrition ?? [],appleKeys,date,source)
  const dailyFoods = foods.filter(f => f.date === date)
  const local = total(dailyFoods)
  const sources = [...new Set((data?.nutrition ?? []).map(row => row.source))]
  const last = data?.imports[0]
  const close = () => setModal(undefined)
  const addBody = () => setModal({kind:'body'})
  const effective = effectiveBody(comparisons,settings,today())
  const weight = effective.reading('weight_kg')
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
  const historyReading = comparisons.latest(historyMetric)
  const bmiSummary = history === 'bmi' ? effective.reading('bmi') : undefined
  const historyLatest = bmiSummary ? bmiSummary.row : historyReading?.row
  const validHistoryCount = historyRows.filter(row => bodyKeys.some(key => row[key] != null)).length
  const visibleMetrics = ['weight_kg',...mainBodyMetrics,...(extraOpen ? extraBodyMetrics : [])] as const
  const readings = visibleMetrics.map(key => ({label:bodyName(key),...effective.reading(key)}))
  const editableExtras = new Map<string,{row:Body,labels:string[]}>()
  for (const key of extraBodyMetrics) {
    const row = effective.reading(key).row
    if (!row) continue
    const record = editableExtras.get(row.id) ?? {row,labels:[]}
    record.labels.push(bodyName(key))
    editableExtras.set(row.id,record)
  }
  const compare = (key:typeof appleKeys[number]) => {
    const row = n[key], apple = row?.[key] ?? null, app = local[key]
    const appPartial = app != null && dailyFoods.some(food => food[key] == null)
    const appleQuality = row?.completeness === 'complete' ? '完整' : row?.completeness === 'partial' ? '部分' : '完整性未知'
    const max = Math.max(app ?? 0,apple ?? 0) || 1
    const amount = (value:number|null) => fmtAmount(value,key,displayUnit(key))
    const difference = app != null && apple != null && !appPartial && row?.completeness === 'complete' && row.method !== 'estimate' ? apple - app : null
    return <section className="health-compare-metric" key={key}>
      <div className="between wrap"><h3>{key === 'sugar' ? '總糖' : names[key]}</h3><small>差值 {amount(difference)}</small></div>
      <div className="health-compare-source"><span>App 飲食{appPartial && ' · 已知小計'}</span><strong>{amount(app)}</strong>
        {app != null && <progress className="nutrient-progress" aria-label={names[key] + ' App 飲食'} value={app} max={max}/>}</div>
      <div className="health-compare-source" data-source="apple"><span>Apple 健康</span><strong>{amount(apple)}</strong>
        {apple != null && <progress className="nutrient-progress" aria-label={names[key] + ' Apple 健康'} value={apple} max={max}/>}
        {apple != null && row && <small>{row.source} · {appleQuality}{row.method === 'estimate' && ' · 近似資料'}</small>}</div>
    </section>
  }
  const selected = bodies.find(row => row.id === selectedId)
  const changeDate = (day:string) => {setDate(day);setSource('')}
  return <div className="analysis-page stack">
    <header className="analysis-heading"><h1>健康數據</h1></header>
    {tab === 'Apple 健康' && importResult && <section className="notice stack health-import-result">
      <div className="between wrap"><div role="status"><strong>{importResult.title}</strong><p>{importResult.summary}</p></div>
        <button className="button plain" onClick={() => setImportResult(undefined)}>關閉通知</button></div>
      {importResult.parsed.skipped.length > 0 && <small>有資料未通過驗證，原因見詳細資訊。</small>}
      <HealthImportDetails parsed={importResult.parsed}/>
    </section>}
    <div className="stack">
      <div className="segments health-tabs">{['身體數據','Apple 健康'].map(m => <button key={m} aria-pressed={tab === m} onClick={() => setTab(m)}>{m}</button>)}</div>
      {tab === 'Apple 健康' && <>
        <section className="panel stack"><div className="between wrap"><h2>Apple 健康同步</h2><button className="button" onClick={() => setModal({kind:'update'})}>更新 Apple 健康</button></div>
          {last ? <div className="health-sync-info"><p>最近成功匯入 <time dateTime={last.at} title={displayDateTime(last.at)}>{shortImportTime.format(new Date(last.at))}</time></p><p>匯入範圍 {last.range.start} 至 {last.range.end}</p></div> : <p>尚未匯入 Apple 健康資料</p>}
          {last && <details><summary>匯入詳細資訊</summary>
            {data?.imports.map(batch => <div className="inner-panel stack" key={batch.id}><strong>{batch.range.start} 至 {batch.range.end}</strong><small>匯出時間 {batch.exportedAt} · {batch.timezone ?? 'Asia/Taipei'}</small><small>{batch.sources.join('、') || '未提供來源'} · {fmt(batch.count,'count')} 筆 · {new Date(batch.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</small>
              {batch.approximate && <small className="muted">含近似資料</small>}
              </div>)}
          </details>}
        </section>
        <section className="panel stack"><div className="between wrap"><h2>每日營養比較</h2><DateSwitch date={date} change={changeDate}/></div>
          <Field label="健康資料來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">自動選擇資料來源</option>{sources.map(s => <option key={s}>{s}</option>)}</select></Field>
          <div className="health-compare-grid">{comparisonPrimary.map(compare)}</div>
          <details className="analysis-note health-compare-more"><summary>更多營養資訊</summary><div className="health-compare-grid">
            {appleKeys.filter(key => !comparisonPrimary.some(primary => primary === key)).map(compare)}
          </div></details>
        </section>
      </>}
      {tab === '身體數據' && <>
          <div className="stack health-import-actions">
            <button className="button primary quick-link" aria-label="匯入 AI 身體數據" onClick={() => setModal({kind:'ai-body'})}><span><strong>匯入 AI 身體數據</strong><small>分析體脂計截圖或測量資料</small></span><ChevronRight size={16}/></button>
            <button className="button" onClick={addBody}><Plus size={17}/>手動新增身體數據</button>
          </div>
        <section className="panel stack health-body-composition" aria-labelledby="health-composition-heading">
          <h2 id="health-composition-heading">身體組成</h2>
          <button className="health-weight" onClick={() => setHistory('weight_kg')}>
            <span><small>體重</small><strong>{fmt(weight.value,'weight_kg')} {weight.value != null && <em>公斤</em>}</strong>
              <BodyChange metric="weight_kg" delta={weight.delta}/></span>
            <ChevronRight size={20}/>
          </button>
          <div className="health-metric-grid">
            {mainBodyMetrics.map((key,index) => {
              const reading = effective.reading(key)
              return <button key={key} className="body-metric" style={{'--metric-tone':bodyTones[index]} as CSSProperties} onClick={() => setHistory(key)}>
                <small>{bodyName(key)}</small>
                <strong>{key === 'bmi' ? <BMIReading value={reading.value} age={settings.age}/> : <>{fmt(reading.value,key)} {reading.value != null && <em>{bodyUnit(key)}</em>}</>}</strong>
                <BodyChange metric={key} delta={reading.delta}/>
              </button>
            })}
          </div>
          <details className="analysis-note health-more-body" open={extraOpen} onToggle={event => setExtraOpen(event.currentTarget.open)}>
            <summary><span>更多身體數據</span><small>查看其他身體指標</small></summary>
            <div className="health-extra-metrics">{extraBodyMetrics.map(key => {
              const reading = effective.reading(key)
              return <button key={key} className="quick-link" onClick={() => setHistory(key)}><span>{bodyName(key)}</span><span><small>{fmtAmount(reading.value,key,bodyUnit(key))}</small><BodyChange metric={key} delta={reading.delta}/></span><ChevronRight size={16}/></button>
            })}</div>
          </details>
          <BodyMeasurementSources items={readings}/>
          {readings.filter(reading => reading.source && !reading.row).map(reading =>
            <small className="muted" key={reading.label}>{reading.label} · {reading.source === 'Mifflin–St Jeor 公式' ? '公式估算' : reading.source}</small>)}
        </section>
        <section className="panel health-record-links"><h2>測量與資料管理</h2>
          <button className="quick-link" onClick={() => setHistory('all')}>身體測量歷史 <ChevronRight size={16}/></button>
          {editableExtras.size > 0 && <details className="health-extra-edit"><summary>編輯原始測量紀錄</summary>
              {[...editableExtras.values()].map(({row,labels}) => <button className="quick-link" key={row.id} onClick={() => setModal({kind:'body',row})}><span>{measurementDate(row)} · {row.source}<small>{labels.join('、')}</small></span><ChevronRight size={16}/></button>)}
          </details>}
        </section>
      </>}
    </div>
    {history && <Modal title={historyLabel} page close={() => setHistory(undefined)}><div className="stack health-history">
      <header className="food-page-heading"><h1>{historyLabel}</h1></header>
      <section className="panel metric-highlights history-summary-strip">
        <div className="between wrap"><small>最近有效{bodyName(historyMetric)} · {fmt(validHistoryCount,'count')} 筆有效測量</small>{history === 'all' && <button className="button primary" onClick={addBody}>新增身體數據</button>}</div>
        {bmiSummary ? <><strong><BMIReading value={bmiSummary.value} age={settings.age}/></strong>{bmiSummary.source && <small>{bmiSummary.source}</small>}<BodyChange metric="bmi" delta={bmiSummary.delta}/></>
          : <><strong>{fmtAmount(historyReading?.value,historyMetric,bodyUnit(historyMetric))}</strong>{history !== 'all' && <BodyChange metric={historyMetric} delta={historyReading?.delta}/>}</>}
        {history === 'bmr_kcal' && effective.reading('bmr_kcal').source && <small>目前採用：{effective.reading('bmr_kcal').source}</small>}
        {historyLatest && <small>{measurementDate(historyLatest)} · {historyLatest.source}</small>}
      </section>
      {!historyRows.length && <Empty icon={<Scale size={22}/>} title="尚無身體測量"/>}
      {[...monthly].map(([month,items]) => <section className="panel history-month" key={month}><h2>{month.slice(0,4)} 年 {Number(month.slice(5))} 月</h2>
        {items.map(row => {
          const metrics = history === 'all' ? rowSummary(row) : []
          const primary = history === 'all' ? metrics[0] : history
          const timeline = <>
            <span className="timeline-date"><strong>{row.date.slice(5).replace('-','/')}</strong>{row.time && <small>{row.time}</small>}</span>
            <span className="timeline-readings">
              <strong>{primary != null ? bodyName(primary) + ' ' + fmtAmount(comparisons.forRow(row,primary)?.value,primary,bodyUnit(primary)) : '身體測量'}</strong>
              {primary && <BodyChange metric={primary} delta={comparisons.forRow(row,primary)?.delta}/>}
              {metrics.some(key => key !== primary) && <small className="history-related-readings">{metrics.filter(key => key !== primary).map(key =>
                <span key={key}>{bodyName(key)} {fmtAmount(row[key],key,bodyUnit(key))} <BodyChange metric={key} delta={comparisons.forRow(row,key)?.delta}/></span>)}</small>}
              <small>{row.source}{isBackfilledMeasurement(row) && ' · 補登'}</small>
            </span>
          </>
          return history === 'all'
            ? <button className="health-timeline-row" key={row.id} onClick={() => setSelectedId(row.id)}>{timeline}<ChevronRight size={17}/></button>
            : <div className="health-timeline-row health-metric-history-row" key={row.id}>{timeline}</div>
        })}
      </section>)}
    </div></Modal>}
    {selected && <Modal title="身體測量詳細資訊" page close={() => setSelectedId(undefined)}
      action={<button className="button" onClick={() => setModal({kind:'body',row:selected})}>編輯身體數據</button>}>
      <div className="stack"><header className="food-page-heading"><h1>身體測量詳細資訊</h1><p>{measurementDate(selected)} · {selected.source}</p></header>
        <dl className="panel health-preview-counts">{bodyKeys.filter(key => selected[key] != null).map(key => <div key={key}>
          <dt>{bodyName(key)}{(key === 'bmi' && selected.calculatedBMI || key === 'waist_hip_ratio' && selected.calculatedRatio) && ' · 計算值'}</dt>
          <dd>{key === 'bmi' ? <BMIReading value={comparisons.forRow(selected,key)?.value} age={settings.age}/> : fmtAmount(selected[key],key,bodyUnit(key))} <BodyChange metric={key} delta={comparisons.forRow(selected,key)?.delta}/></dd>
        </div>)}</dl>
        {selected.notes && <section className="panel"><h2>備註</h2><p>{selected.notes}</p></section>}
      </div>
    </Modal>}
    {modal?.kind === 'update' && <Modal title="更新 Apple 健康" sheet close={close}><div className="stack">
      <GuideButton topic="apple" chapter={1}/>
      <p className="muted">{last ? '最近成功匯入 ' + displayDateTime(last.at) : '尚未成功匯入 Apple 健康資料'}</p>
      <a className="quick-link" href={shortcut(settings.readShortcut)}><span><strong>查詢健康資料</strong><small>執行「{settings.readShortcut}」捷徑</small></span><ExternalLink size={17}/></a>
      <button className="quick-link" onClick={() => {setImportResult(undefined);setModal({kind:'import'})}} aria-label="匯入健康 JSON"><span><strong>匯入健康資料</strong><small>貼上或選擇捷徑輸出的 JSON</small></span><ArrowDownToLine size={17}/></button>
    </div></Modal>}
    {modal?.kind === 'import' && <HealthJSON close={close} onResult={setImportResult}/>}
    {modal?.kind === 'ai-body' && <AIBodyImport close={close} notify={notify}/>}
    {modal?.kind === 'body' && <BodyEditor initial={modal.row} date={today()} close={close} notify={notify}/>}
  </div>
}

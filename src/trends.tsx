import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Activity } from 'lucide-react'
import { Area, ComposedChart, Line, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { activityLabels, appleKeys, nutrientColor, displayUnit, bodyKeys, bodyLabels, daysIn, fmt, keys, names, recent,
  type Food, type Nutrient, type Range, type Settings,
} from './domain'
import {activeGoal} from "./nutrition-goals"
import { db, selectDaily } from './db'
import { Empty, Field, Notice, RangePicker, type RangePreset } from './ui'

const chartActivity = ['steps','active_energy_kcal','resting_energy_kcal'] as const
type Metric = Nutrient | typeof bodyKeys[number] | typeof chartActivity[number]
type Category = 'nutrition'|'body'|'activity'
const display = {...names,sugar:'糖（總糖）',...bodyLabels,...activityLabels}
const shortDate = (date:string) => date.slice(5).replace('-','/')
export function Trends({foods,settings,calendarToday}: {foods:Food[],settings:Settings,calendarToday:string}) {
  const [preset,setPreset] = useState<RangePreset>(7)
  const [customRange,setCustomRange] = useState<Range>(recent(7,calendarToday))
  const [category,setCategory] = useState<Category>('nutrition')
  const [nutritionSource,setNutritionSource] = useState<'local'|'apple'>('local')
  const [chosenMetric,setMetric] = useState<Metric>('calories')
  const [completed,setCompleted] = useState(false)
  const [source,setSource] = useState('')
  const range = useMemo(() => preset === 'custom' ? customRange : recent(preset,calendarToday),[preset,customRange,calendarToday])
  const mode = category === 'nutrition' ? nutritionSource : category
  const rows = useLiveQuery(async () => ({
    body: await db.bodyMeasurements.toArray(), apple: await db.healthNutritionDaily.toArray(), activity: await db.healthActivityDaily.toArray(),
    marked: await db.dailyStatuses.toArray(),
  }), [])
  const metrics: readonly Metric[] = mode === 'body' ? bodyKeys : mode === 'activity' ? chartActivity : mode === 'apple' ? appleKeys : keys
  const metric = metrics.includes(chosenMetric) ? chosenMetric : metrics[0]
  const unit = keys.includes(metric as Nutrient) ? displayUnit(metric as Nutrient)
    : metric === 'steps' ? '步' : display[metric].match(/（([^）]+)）$/)?.[1] ?? ''
  const reading = (value:number|null) => value == null ? '無紀錄' : [fmt(value),unit].filter(Boolean).join(' ')
  const data = useMemo(() => {
    let days: string[]
    try { days = daysIn(range) } catch { return null }
    const completedDates = new Set(rows?.marked.filter(row => row.completed).map(row => row.date))
    return days.map(date => {
      let value: number | null = null
      let detail = ''
      let quality = ''
      if (mode === 'local' && (!completed || completedDates.has(date))) {
        const entries = foods.filter(food => food.date === date)
        const known = entries.map(food => food[metric as Nutrient]).filter(value => value != null)
        value = known.length ? known.reduce((sum,value) => sum + value,0) : null
        if (entries.length) detail = 'App 飲食紀錄'
        if (known.length < entries.length) quality = value == null ? '此項營養資料未填' : '已知小計，資料不完整'
      }
      if (mode === 'apple') {
        const key = metric as typeof appleKeys[number]
        const row = selectDaily(rows?.apple ?? [], [key], date, source)[key]
        value = row?.[key] ?? null
        detail = row?.source ?? ''
        if (row?.completeness === 'partial') quality = '已知小計，資料不完整'
        if (row?.completeness === 'unknown') quality = '資料完整性未確認'
      }
      if (mode === 'body') {
        const key = metric as typeof bodyKeys[number]
        const row = rows?.body.filter(r => r.date === date && r[key] != null).sort((a,b) => (b.time ?? '').localeCompare(a.time ?? ''))[0]
        value = row?.[key] ?? null
        detail = row?.source ?? ''
      }
      if (mode === 'activity') {
        const key = metric as typeof chartActivity[number]
        const row = selectDaily(rows?.activity ?? [],[key],date,source)[key]
        value = row?.[key] ?? null
        detail = row?.source ?? ''
      }
      return {date, value, detail, quality, goal:category === 'nutrition' ? activeGoal(settings,metric as Nutrient,date,calendarToday) : null}
    })
  }, [range,mode,metric,completed,rows,foods,source,category,settings,calendarToday])
  const values = data?.flatMap(r => r.value == null ? [] : [r.value]) ?? []
  const sum = values.reduce((a,b) => a+b,0)
  const stats = values.length ? [
    ['每日平均', sum / values.length], ['最高值', Math.max(...values)], ['最低值', Math.min(...values)],
    ...(mode === 'body' ? [] : [['期間累計',sum]] as const),
  ] as const : []
  const hasIncomplete = data?.some(row => row.quality)
  const adoptedSources = [...new Set(data?.filter(row => row.value != null && row.detail).map(row => row.detail))]
  const sources = [...new Set((mode === 'apple' ? rows?.apple : rows?.activity)?.map(r => r.source) ?? [])]
  function changeCategory(value:Category) {
    setCategory(value);setSource('');setMetric(value === 'body' ? 'weight_kg' : value === 'activity' ? 'steps' : 'calories')
  }
  return <>
    <header className="page-heading"><div><div className="section-tag"><Activity size={15}/>趨勢分析</div><h1>趨勢分析</h1><p>查看營養攝取、身體測量與活動的變化</p></div></header>
    <div className="stack">
      <section className="panel stack"><RangePicker range={range} change={setCustomRange} selection={{preset,today:calendarToday,change:next => {
        if (next === 'custom' && preset !== 'custom') setCustomRange(range)
        setPreset(next)
      }}}/>
        {data && <small className="muted">{range.start} 至 {range.end}（台灣時間，含起訖日）</small>}
        <div className="form-grid"><Field label="分析類別"><select value={category} onChange={e => changeCategory(e.target.value as Category)}>
          <option value="nutrition">飲食營養</option><option value="body">身體數據</option><option value="activity">日常活動</option>
        </select></Field>
        <Field label="分析指標"><select value={metric} onChange={e => setMetric(e.target.value as Metric)}>{metrics.map(m => <option key={m} value={m}>{display[m]}</option>)}</select></Field></div>
        {mode !== 'body' && <details className="stack"><summary>篩選</summary>
        {category === 'nutrition' && <Field label="資料來源"><select value={nutritionSource} onChange={e => {
          setNutritionSource(e.target.value as typeof nutritionSource);setSource('')
        }}><option value="local">App 飲食紀錄</option><option value="apple">Apple 健康營養</option></select></Field>}
        {mode === 'local' && <label className="check"><input type="checkbox" checked={completed} onChange={e => setCompleted(e.target.checked)}/>只統計已完成日期</label>}
        {(mode === 'apple' || mode === 'activity') && <Field label="指定健康來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">採用可用的最佳快照</option>{sources.map(s => <option key={s}>{s}</option>)}</select></Field>}
        </details>}
      </section>
      <section className="panel stack"><div className="between wrap"><h2>{display[metric]}</h2><span className="pill">統計 {values.length} 天</span></div>
        {adoptedSources.length > 0 && <small className="muted">採用來源 {adoptedSources.join('、')}</small>}
        {mode === 'body' && values.length > 0 && <small className="muted">同一天有多筆時，採用此項目當天最新的有效測量。</small>}
        {hasIncomplete && <Notice>{values.length > 0 ? '統計依已知數值計算。部分日期的營養資料不完整或完整性未確認，請查看逐日明細。' : '此項營養資料在所選範圍內未填。'}</Notice>}
        {stats.length > 0 && <div className="form-grid">{stats.map(([label,value]) => <div key={label} className="trend-stat"><small>{label}</small><strong>{reading(value)}</strong></div>)}</div>}
        {!data ? <Notice>請選擇有效日期，範圍上限為 3,660 天。</Notice> : values.length ? <>
          <div className="chart-frame" aria-label="趨勢圖表">
            <ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={{top:12,right:14,bottom:4,left:-14}}>
              <defs><linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={keys.includes(metric as Nutrient) ? nutrientColor(metric as Nutrient) : "#598676"} stopOpacity={0.35}/><stop offset="100%" stopColor={keys.includes(metric as Nutrient) ? nutrientColor(metric as Nutrient) : "#598676"} stopOpacity={0.02}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--line)"/><XAxis dataKey="date" tickFormatter={shortDate} minTickGap={24} tick={{fill:'var(--muted)',fontSize:11}}/><YAxis tick={{fill:'var(--muted)',fontSize:11}} domain={[0,'auto']}/>
              <Tooltip trigger="click" filterNull={false} content={({active,payload}) => {
                const row = payload?.[0]?.payload as typeof data[number] | undefined
                if (!active || !row) return null
                return <div className="panel trend-tooltip" role="status"><strong>{row.date}</strong><div>{display[metric]} {reading(row.value)}</div>
                  {row.quality && <div>{row.quality}</div>}{row.detail && <div>{row.detail}</div>}{row.goal != null && <div>當日目標 {reading(row.goal)}</div>}</div>
              }}/>
              {data.some(row => row.goal != null) && <Line dataKey="goal" name="當日目標" stroke="#bd7627" strokeDasharray="4 4" dot={{r:3}} connectNulls={false} isAnimationActive={false}/>}
              <Area type="linear" dataKey="value" stroke={keys.includes(metric as Nutrient) ? nutrientColor(metric as Nutrient) : "#598676"} fill="url(#chart-fill)" strokeWidth={2} connectNulls={false} dot={values.length < 33} isAnimationActive={false}/>
            </ComposedChart></ResponsiveContainer>
          </div>
          <details><summary>查看逐日數值</summary><div className="table-wrap"><table><thead><tr><th>日期</th><th>數值</th><th>來源與完整性</th></tr></thead><tbody>{data.map(r => <tr key={r.date}><td>{r.date}</td><td>{reading(r.value)}</td><td>{[r.detail,r.quality].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody></table></div></details>
        </> : <Empty icon={<Activity size={23}/>} title="此期間沒有可繪製的資料">記錄或匯入數據後，這裡會顯示趨勢。</Empty>}
      </section>
    </div>
  </>
}

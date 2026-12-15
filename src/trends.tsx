import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Activity } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { activityLabels, appleKeys, nutrientColor, displayUnit, bodyLabels, daysIn, fmt, keys, names, recent, total, unitOf,
  type Food, type Nutrient, type Range, type Settings,
} from './domain'
import { db, selectDaily } from './db'
import { Empty, Field, Notice, RangePicker } from './ui'

const chartBody = ['weight_kg','body_fat_percent','bmi','waist_cm'] as const
const chartActivity = ['steps','active_energy_kcal','resting_energy_kcal'] as const
type Metric = Nutrient | typeof chartBody[number] | typeof chartActivity[number]
export function Trends({foods,settings}: {foods:Food[],settings:Settings}) {
  const [range,setRange] = useState<Range>(recent(7))
  const [mode,setMode] = useState<'local'|'apple'|'body'|'activity'>('local')
  const [metric,setMetric] = useState<Metric>('calories')
  const [completed,setCompleted] = useState(false)
  const [source,setSource] = useState('')
  const rows = useLiveQuery(async () => ({
    body: await db.bodyMeasurements.toArray(), apple: await db.healthNutritionDaily.toArray(), activity: await db.healthActivityDaily.toArray(),
    marked: await db.dailyStatuses.toArray(),
  }), [])
  const metrics = mode === 'body' ? chartBody : mode === 'activity' ? chartActivity : mode === 'apple' ? appleKeys : keys
  const display = {...names,...bodyLabels,...activityLabels}
  const data = useMemo(() => {
    try { return daysIn(range).map(date => {
      let value: number | null = null
      let detail = ''
      if (mode === 'local' && (!completed || rows?.marked.some(r => r.date === date && r.completed))) value = total(foods.filter(f => f.date === date))[metric as Nutrient]
      if (mode === 'apple') {
        const key = metric as typeof appleKeys[number]
        const row = selectDaily(rows?.apple ?? [], [key], date, source)[key]
        value = row?.[key] ?? null
        detail = row?.source ?? ''
      }
      if (mode === 'body') {
        const key = metric as typeof chartBody[number]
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
      return {date, day:date.slice(5).replace('-','/'), value:value ?? null, detail}
    }) } catch { return null }
  }, [range,mode,metric,completed,rows,foods,source])
  const values = data?.flatMap(r => r.value == null ? [] : [r.value]) ?? []
  const average = values.length ? values.reduce((a,b) => a+b,0) / values.length : null
  const goal = mode === 'local' || mode === 'apple' ? settings.goals[metric as Nutrient] : null
  const sources = [...new Set((mode === 'apple' ? rows?.apple : rows?.activity)?.map(r => r.source) ?? [])]
  function changeMode(value:typeof mode) {
    setMode(value);setSource('');setMetric(value === 'body' ? 'weight_kg' : value === 'activity' ? 'steps' : 'calories')
  }
  return <>
    <header className="page-heading"><div><div className="section-tag"><Activity size={15}/>趨勢分析</div><h1>趨勢分析</h1><p>查看營養攝取、身體測量與活動的變化</p></div></header>
    <div className="stack">
      <section className="panel stack"><RangePicker range={range} change={setRange}/>
        <div className="form-grid"><Field label="資料來源"><select value={mode} onChange={e => changeMode(e.target.value as typeof mode)}>
          <option value="local">App 飲食紀錄</option><option value="apple">Apple 健康營養</option><option value="body">身體數據</option><option value="activity">Apple 健康活動</option>
        </select></Field>
        <Field label="分析指標"><select value={metric} onChange={e => setMetric(e.target.value as Metric)}>{metrics.map(m => <option key={m} value={m}>{display[m]}</option>)}</select></Field></div>
        {mode === 'local' && <label className="check"><input type="checkbox" checked={completed} onChange={e => setCompleted(e.target.checked)}/>只統計已完成日期</label>}
        {(mode === 'apple' || mode === 'activity') && <Field label="指定健康來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">採用可用的最佳快照</option>{sources.map(s => <option key={s}>{s}</option>)}</select></Field>}
      </section>
      <section className="panel stack"><div className="between wrap"><h2>{display[metric]}</h2><span className="pill">統計 {values.length} 天</span></div>
        <div className="trend-stat"><small>每日平均</small><strong>{fmt(average)}</strong>{keys.includes(metric as Nutrient) && <span>{displayUnit(metric as Nutrient)}</span>}</div>
        {!data ? <Notice>請選擇有效日期，範圍上限為 3,660 天。</Notice> : values.length ? <>
          <div className="chart-frame" aria-label="趨勢圖表">
            <ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{top:12,right:14,bottom:4,left:-14}}>
              <defs><linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={keys.includes(metric as Nutrient) ? nutrientColor(metric as Nutrient) : "#598676"} stopOpacity={0.35}/><stop offset="100%" stopColor={keys.includes(metric as Nutrient) ? nutrientColor(metric as Nutrient) : "#598676"} stopOpacity={0.02}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--line)"/><XAxis dataKey="day" minTickGap={24} tick={{fill:'var(--muted)',fontSize:11}}/><YAxis tick={{fill:'var(--muted)',fontSize:11}} domain={[0,'auto']}/>
              <Tooltip contentStyle={{background:'var(--panel)', border:'1px solid var(--line)',color:'var(--text)'}} formatter={v => [fmt(Number(v)),display[metric]]}/>
              {goal != null && <ReferenceLine y={goal} stroke="#bd7627" strokeDasharray="4 4" ifOverflow="extendDomain"/>}
              <Area type="linear" dataKey="value" stroke={keys.includes(metric as Nutrient) ? nutrientColor(metric as Nutrient) : "#598676"} fill="url(#chart-fill)" strokeWidth={2} connectNulls={false} dot={values.length < 33} isAnimationActive={false}/>
            </AreaChart></ResponsiveContainer>
          </div>
          <details><summary>查看逐日數值</summary><div className="table-wrap"><table><thead><tr><th>日期</th><th>數值</th><th>來源</th></tr></thead><tbody>{data.map(r => <tr key={r.date}><td>{r.date}</td><td>{fmt(r.value)}</td><td>{r.detail || '—'}</td></tr>)}</tbody></table></div></details>
        </> : <Empty icon={<Activity size={23}/>} title="此期間沒有可繪製的資料">記錄或匯入數據後，這裡會顯示趨勢。</Empty>}
      </section>
    </div>
  </>
}

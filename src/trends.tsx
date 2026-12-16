import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Activity, ChevronRight } from 'lucide-react'
import { Area, Bar, Cell, ComposedChart, Line, CartesianGrid, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis, type BarRectangleItem } from 'recharts'
import type { CSSProperties } from 'react'
import { activityLabels, appleKeys, nutrientColor, displayUnit, bodyKeys, bodyLabels, daysIn, fmt, fmtAmount, keys, names, recent,
  type Food, type Nutrient, type Range, type Settings,
} from './domain'
import {activeGoal} from "./nutrition-goals"
import { db, selectDaily } from './db'
import { Empty, Field, Modal, Notice, RangePicker, type RangePreset } from './ui'
import { HealthSparkline } from './health-sparkline'
import { bodyMeasurementIndex,type BodyKey } from './body-changes'
import { BodyChange } from './body-change-view'
import { trendAxis } from './trend-axis'

const chartActivity = ['steps','walking_running_distance_km','flights_climbed','active_energy_kcal','resting_energy_kcal'] as const
type Metric = Nutrient | typeof bodyKeys[number] | typeof chartActivity[number]
type Category = 'nutrition'|'body'|'activity'
const display = {...names,sugar:'糖（總糖）',...bodyLabels,...activityLabels,
  walking_running_distance_km:'步行及跑步距離',flights_climbed:'爬樓梯段數',
  active_energy_kcal:'活動能量',resting_energy_kcal:'靜態能量',
}
const shortDate = (date:string) => date.slice(5).replace('-','/')
const categories = [['nutrition','飲食營養'],['body','身體數據'],['activity','日常活動']] as const
const bodyGroups = [
  {name:'基本身體數據',tone:'var(--nutrient-protein)',keys:['weight_kg','height_cm','bmi']},
  {name:'身體組成',tone:'var(--nutrient-sugar)',keys:['body_fat_percent','fat_mass_kg','water_percent','visceral_fat_level']},
  {name:'肌肉組成',tone:'var(--nutrient-fat)',keys:['muscle_mass_kg','skeletal_muscle_kg','lean_mass_kg']},
  {name:'代謝數據',tone:'var(--nutrient-calories)',keys:['bmr_kcal']},
  {name:'身體圍度',tone:'var(--nutrient-fiber)',keys:['waist_cm','hip_cm','waist_hip_ratio']},
] as const
const metricUnit = (metric:Metric) => keys.includes(metric as Nutrient) ? displayUnit(metric as Nutrient)
  : metric === 'steps' ? '步' : metric === 'walking_running_distance_km' ? 'km' : metric === 'flights_climbed' ? '段'
    : metric === 'active_energy_kcal' || metric === 'resting_energy_kcal' ? '大卡' : display[metric].match(/（([^）]+)）$/)?.[1] ?? ''
const metricTone = (metric:Metric) => keys.includes(metric as Nutrient) ? nutrientColor(metric as Nutrient)
  : metric === 'active_energy_kcal' ? 'var(--nutrient-calories)' : metric === 'resting_energy_kcal' ? 'var(--nutrient-fat)'
    : metric === 'walking_running_distance_km' ? 'var(--nutrient-protein)' : metric === 'flights_climbed' ? 'var(--nutrient-fiber)'
      : bodyGroups.find(group => group.keys.some(key => key === metric))?.tone ?? 'var(--accent)'
function displayReading(metric:Metric,value:number|null,average = false) {
  return fmtAmount(value,metric,metricUnit(metric),average ? 'average' : undefined)
}
const numeric = <T extends {value:number|null},>(row:T):row is T & {value:number} => row.value != null
function byDay<T extends {date:string}>(records:readonly T[]) {
  const groups = new Map<string,T[]>()
  for (const row of records) {
    const day = groups.get(row.date)
    if (day) day.push(row)
    else groups.set(row.date,[row])
  }
  return groups
}
export function Trends({foods,settings,calendarToday}: {foods:Food[],settings:Settings,calendarToday:string}) {
  const [preset,setPreset] = useState<RangePreset>(7)
  const [customRange,setCustomRange] = useState<Range>(recent(7,calendarToday))
  const [category,setCategory] = useState<Category>('nutrition')
  const [nutritionSource,setNutritionSource] = useState<'local'|'apple'>('local')
  const [chosenMetric,setMetric] = useState<Metric>('calories')
  const [completed,setCompleted] = useState(false)
  const [source,setSource] = useState('')
  const [detailMetric,setDetailMetric] = useState<Metric>()
  const [detailPreset,setDetailPreset] = useState<RangePreset>(7)
  const [detailCustom,setDetailCustom] = useState<Range>(recent(7,calendarToday))
  const [filterOpen,setFilterOpen] = useState(false)
  const activePreset = detailMetric ? detailPreset : preset
  const activeCustom = detailMetric ? detailCustom : customRange
  const range = useMemo(() => activePreset === 'custom' ? activeCustom : recent(activePreset,calendarToday),[activePreset,activeCustom,calendarToday])
  const mode = category === 'nutrition' ? nutritionSource : category
  const rows = useLiveQuery(async () => ({
    body: await db.bodyMeasurements.toArray(), apple: await db.healthNutritionDaily.toArray(), activity: await db.healthActivityDaily.toArray(),
    marked: await db.dailyStatuses.toArray(),
  }), [])
  const bodyComparisons = useMemo(() => bodyMeasurementIndex(rows?.body ?? []),[rows?.body])
  const metrics: readonly Metric[] = mode === 'body' ? bodyKeys : mode === 'activity' ? chartActivity : mode === 'apple' ? appleKeys : keys
  const requestedMetric = detailMetric ?? chosenMetric
  const metric = metrics.includes(requestedMetric) ? requestedMetric : metrics[0]
  const metricColor = metricTone(metric)
  const reading = (value:number|null,average = false) => displayReading(metric,value,average)
  const series = useMemo(() => {
    let days: string[]
    try { days = daysIn(range) } catch { return null }
    const completedDates = new Set(rows?.marked.filter(row => row.completed).map(row => row.date))
    const meals = byDay(foods), apple = byDay(rows?.apple ?? []), bodies = byDay(bodyComparisons.rows), activity = byDay(rows?.activity ?? [])
    return new Map(metrics.map(metric => [metric,days.map(date => {
      let value: number | null = null
      let detail = ''
      let quality = ''
      if (mode === 'local' && (!completed || completedDates.has(date))) {
        const entries = meals.get(date) ?? []
        const known = entries.map(food => food[metric as Nutrient]).filter(value => value != null)
        value = known.length ? known.reduce((sum,value) => sum + value,0) : null
        if (entries.length) detail = 'App 飲食紀錄'
        if (known.length < entries.length) quality = value == null ? '此項營養資料未填' : '已知小計，資料不完整'
      }
      if (mode === 'apple') {
        const key = metric as typeof appleKeys[number]
        const row = selectDaily(apple.get(date) ?? [], [key], date, source)[key]
        value = row?.[key] ?? null
        detail = row?.source ?? ''
        if (row?.completeness === 'partial') quality = '已知小計，資料不完整'
        if (row?.completeness === 'unknown') quality = '資料完整性未確認'
      }
      if (mode === 'body') {
        const key = metric as BodyKey
        const reading = bodies.get(date)?.map(row => bodyComparisons.forRow(row,key)).find(reading => reading != null)
        value = reading?.value ?? null
        detail = reading?.row.source ?? ''
      }
      if (mode === 'activity') {
        const key = metric as typeof chartActivity[number]
        const row = selectDaily(activity.get(date) ?? [],[key],date,source)[key]
        value = row?.[key] ?? null
        detail = row?.source ?? ''
        quality = row?.completeness === 'partial' ? '部分紀錄'
          : row?.completeness === 'unknown' ? '完整性未知' : row ? '完整' : '尚無紀錄'
      }
      return {date, value, detail, quality, goal:category === 'nutrition' ? activeGoal(settings,metric as Nutrient,date,calendarToday) : null}
    })]))
  }, [range,mode,metrics,completed,rows,bodyComparisons,foods,source,category,settings,calendarToday])
  const data = series?.get(metric)
  const valid = data?.filter(numeric) ?? []
  const values = valid.map(row => row.value)
  const sum = values.reduce((a,b) => a+b,0)
  const stats = values.length || (mode === 'activity' && data) ? [
    [mode === 'body' ? '期間平均' : '每日平均', values.length ? sum / values.length : null],
    ['最高值', values.length ? Math.max(...values) : null], ['最低值', values.length ? Math.min(...values) : null],
    ...(mode === 'body' ? [] : [['期間累計',values.length ? sum : null]] as const),
  ] as const : []
  const hasIncomplete = data?.some(row => row.quality)
  const adoptedSources = [...new Set(data?.filter(row => row.value != null && row.detail).map(row => row.detail))]
  const sources = [...new Set((mode === 'apple' ? rows?.apple : rows?.activity)?.map(r => r.source) ?? [])]
  function changeCategory(value:Category) {
    setCategory(value);setSource('');setMetric(value === 'body' ? 'weight_kg' : value === 'activity' ? 'steps' : 'calories')
  }
  const latest = mode === 'body' && data ? bodyComparisons.latest(metric as BodyKey,range.end,range.start) : undefined
  const hasGoal = data?.some(row => row.goal != null)
  const chartValues = [...values,...(data?.flatMap(row => row.goal == null ? [] : [row.goal]) ?? [])]
  const axis = values.length ? trendAxis(mode === 'body' ? Math.min(...chartValues) : 0,Math.max(...chartValues),metric) : undefined
  const barMetric = mode === 'activity' || metric === 'calories'
  const dates = <RangePicker range={range} change={detailMetric ? setDetailCustom : setCustomRange} selection={{preset:activePreset,today:calendarToday,change:next => {
    const changeCustom = detailMetric ? setDetailCustom : setCustomRange
    const changePreset = detailMetric ? setDetailPreset : setPreset
    if (next === 'custom' && activePreset !== 'custom') changeCustom(range)
    changePreset(next)
  }}}/>
  const dateLabel = data && <div className="trend-date-label">
    <strong>{range.start.replaceAll('-','/')} 至 {range.end.replaceAll('-','/')}</strong>
    <details><summary>時間說明</summary><p>使用台灣時間，統計包含起訖兩日。</p></details>
  </div>
  const available = metrics.filter(key => key !== metric && series?.get(key)?.some(numeric))
  const unavailable = metrics.filter(key => key !== metric && !series?.get(key)?.some(numeric))
  const metricRows = (items:readonly Metric[]) => items.map(key => {
    const points = series?.get(key)?.filter(numeric) ?? []
    const average = points.length ? points.reduce((sum,row) => sum + row.value,0) / points.length : null
    return <button key={key} className="trend-metric-row" style={{'--metric-tone':metricTone(key)} as CSSProperties} onClick={() => {
      setDetailPreset(preset)
      setDetailCustom(customRange)
      setDetailMetric(key)
    }}>
      <span><strong>{display[key]}</strong><small>{(mode === 'body' ? '期間平均 ' : '每日平均 ') + displayReading(key,average,true)}</small></span>
      <HealthSparkline points={points.slice(-30)}/><ChevronRight size={17}/>
    </button>
  })
  const analysis = <section className="panel stack trend-analysis" style={{'--metric-tone':metricColor,borderTopColor:metricColor} as CSSProperties}>
        <h2>{display[metric]}</h2>
        {adoptedSources.length > 0 && <small className="muted">採用來源 {adoptedSources.join('、')}</small>}
        {latest && <div className="trend-latest"><small>最近有效測量 · {latest.row.date}</small><strong>{reading(latest.value)}</strong>
          <BodyChange metric={metric as BodyKey} delta={latest.delta}/>
        </div>}
        {(mode === 'apple' || mode === 'local') && hasIncomplete && <Notice>{values.length > 0 ? '部分日期的營養資料不完整或完整性未確認。' : '此項營養資料在所選範圍內未填。'}</Notice>}
        {stats.length > 0 && <div className="trend-stat-grid">{stats.map(([label,value],index) => <div key={label} className="trend-stat" data-primary={index === 0}><small>{label}</small><strong>{reading(value,index === 0)}</strong></div>)}
          <div className="trend-stat"><small>有效天數</small><strong>{values.length ? '統計 ' + fmt(values.length,'count') + ' 天' : '—'}</strong></div></div>}
        {data && values.length === 0 && mode !== 'activity' && <small className="muted">統計 0 天</small>}
        {!data ? <Notice>請選擇有效日期，範圍上限為 3,660 天。</Notice> : values.length ? <>
          <div className="chart-frame" aria-label="趨勢圖表">
            <ResponsiveContainer width="100%" height="100%"><ComposedChart data={data} margin={{top:12,right:15,bottom:4,left:-14}}>
              <defs><linearGradient id="chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={metricColor} stopOpacity={0.35}/><stop offset="100%" stopColor={metricColor} stopOpacity={0.02}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--line)"/><XAxis dataKey="date" tickFormatter={shortDate} minTickGap={data.length > 30 ? 38 : 24} height={24} tick={{fill:'var(--muted)',fontSize:11}}/><YAxis ticks={axis?.ticks} tickFormatter={value => fmt(value,metric)} tick={{fill:'var(--muted)',fontSize:11}} domain={axis?.domain ?? [mode === 'body' ? 'auto' : 0,'auto']}/>
              <Tooltip trigger="click" filterNull={false} content={({active,payload}) => {
                const row = payload?.[0]?.payload as typeof data[number] | undefined
                if (!active || !row) return null
                return <div className="panel trend-tooltip" role="status"><strong>{row.date}</strong><div>{display[metric]} {reading(row.value)}</div>
                  {row.quality && <div>{row.quality}</div>}{row.detail && <div>{row.detail}</div>}{row.goal != null && <div>當日目標 {reading(row.goal)}</div>}</div>
              }}/>
              {barMetric ? <Bar dataKey="value" fill={metricColor} maxBarSize={30} minPointSize={2} isAnimationActive={false}
                shape={(props:unknown) => {
                  const {payload,x,y,width,height,fill} = props as BarRectangleItem
                  return payload?.value == null ? <g/> : <Rectangle x={x} y={y} width={width} height={height} fill={fill} radius={[4,4,0,0]}/>
                }}>
                {metric === 'calories' && hasGoal && data.map(row => <Cell key={row.date}
                  fill={row.goal != null && row.value != null && row.value > row.goal ? 'var(--alert)' : metricColor}/>)}
              </Bar> :
                mode === 'body' ? <Line dataKey="value" stroke={metricColor} strokeWidth={2} dot={{r:3}} connectNulls isAnimationActive={false}/> :
                <Area type="linear" dataKey="value" stroke={metricColor} fill="url(#chart-fill)" strokeWidth={2} connectNulls={false} dot={values.length < 33} isAnimationActive={false}/>}
              {hasGoal && <Line dataKey="goal" name="當日目標" stroke="var(--ring-ink)" strokeDasharray="4 4" dot={{r:3}} connectNulls={false} isAnimationActive={false}/>}
            </ComposedChart></ResponsiveContainer>
          </div>
          {hasGoal && <small className="muted trend-goal-key">虛線標示當日有效目標</small>}
          {mode === 'body' && <small className="muted">縱軸依本期測量範圍調整，請依刻度比較。</small>}
          <details key={(detailMetric ?? 'main') + range.start + range.end} open={detailMetric && data.length <= 7 ? true : undefined}><summary>查看逐日數值</summary>
            <div className="table-wrap"><table><thead><tr><th>日期</th><th>數值</th>{hasGoal && <th>當日目標</th>}<th>來源與完整性</th></tr></thead><tbody>{(mode === 'body' ? valid : data).map(r => <tr key={r.date}><td>{r.date}</td><td>{reading(r.value)}</td>{hasGoal && <td>{r.goal == null ? '—' : reading(r.goal)}</td>}<td>{[r.detail,r.quality].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody></table></div>
          </details>
        </> : mode === 'activity' ? <Empty icon={<Activity size={23}/>} title="尚無紀錄"/>
          : <Empty icon={<Activity size={23}/>} title="此期間沒有可繪製的資料">記錄或匯入數據後，這裡會顯示趨勢。</Empty>}
      </section>
  return <div className="analysis-page stack">
    <header className="analysis-heading"><h1>趨勢分析</h1>
      {!detailMetric && dateLabel}
    </header>
      <section className="stack trend-controls">{!detailMetric && dates}
        <div className="segments category-segments" aria-label="分析類別">{categories.map(([key,label]) =>
          <button key={key} aria-pressed={category === key} onClick={() => changeCategory(key)}>{label}</button>)}</div>
        {mode !== 'body' && <button className="button trend-filter-button" onClick={() => setFilterOpen(true)}>篩選</button>}
        {mode !== 'body' && filterOpen && <Modal title="趨勢篩選" sheet close={() => setFilterOpen(false)}><div className="stack">
        {category === 'nutrition' && <Field label="資料來源"><select value={nutritionSource} onChange={e => {
          setNutritionSource(e.target.value as typeof nutritionSource);setSource('')
        }}><option value="local">App 飲食紀錄</option><option value="apple">Apple 健康營養</option></select></Field>}
        {mode === 'local' && <label className="check"><input type="checkbox" checked={completed} onChange={e => setCompleted(e.target.checked)}/>只統計已完成日期</label>}
        {(mode === 'apple' || mode === 'activity') && <Field label="指定健康來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">採用可用的最佳快照</option>{sources.map(s => <option key={s}>{s}</option>)}</select></Field>}
        <button className="button primary" onClick={() => setFilterOpen(false)}>查看趨勢</button></div></Modal>}
      </section>
      {detailMetric ? <Modal title={display[metric] + '詳細趨勢'} page close={() => setDetailMetric(undefined)}
        action={<button className="button" onClick={() => {setMetric(detailMetric);setDetailMetric(undefined)}}>設為主圖</button>}>
        <div className="stack metric-detail"><header><h1>{display[metric]}趨勢</h1>{dateLabel}</header><div className="trend-controls">{dates}</div>{analysis}</div>
      </Modal> : analysis}
      <section className="stack trend-metrics"><h2>{mode === 'body' ? '其他身體指標' : mode === 'activity' ? '其他活動指標' : '其他營養指標'}</h2>
        {mode === 'body' ? bodyGroups.map(group => {
          const items = group.keys.filter(key => available.includes(key))
          return items.length > 0 && <section className="stack trend-body-group" key={group.name}><h3>{group.name}</h3>{metricRows(items)}</section>
        }) : metricRows(available)}
        {unavailable.length > 0 && <details className="panel trend-unavailable"><summary>尚無有效紀錄的指標（{fmt(unavailable.length,'count')}）</summary>
          <div className="stack">{mode === 'body' ? bodyGroups.map(group => {
            const items = group.keys.filter(key => unavailable.includes(key))
            return items.length > 0 && <section className="stack trend-body-group" key={group.name}><h3>{group.name}</h3>{metricRows(items)}</section>
          }) : metricRows(unavailable)}</div>
        </details>}
      </section>
  </div>
}

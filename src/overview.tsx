import { useState, type CSSProperties } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, ExternalLink, Activity, ArrowDownToLine, ArrowRight, CalendarDays, CircleDot, ClipboardList, Droplet, Flame, Footprints, HeartPulse, Plus, Scale, Utensils } from 'lucide-react'
import {
  activityKeys, displayUnit, nutrientColor, isBackfilledMeasurement, daysIn, fmt, keys, longDate, names, recent, shift,
  sources, states, today, total, unitOf, type Food, type Nutrient, type Settings,
} from './domain'
import {activeGoal} from './nutrition-goals'
import { db, selectDaily, setDailyCompleted } from './db'
import { DateSwitch, Empty, Field, Modal, Warning, dateLabel, useSubmit } from './ui'
import { FoodCalendar } from './food-calendar'
import { FoodList } from './food'

function Meals({foods, settings, open}: {foods:Food[], settings:Settings, open:(food:Food)=>void}) {
  const groups = new Map<string,Food[]>()
  for (const row of foods) {
    const meal = row.meal?.trim() || ''
    const group = groups.get(meal)
    if (group) group.push(row)
    else groups.set(meal,[row])
  }
  const order = new Set([...settings.meals.map(meal => meal.name), ...[...groups.keys()].filter(Boolean), ''])
  return <>{[...order].map(meal => {
    const rows = groups.get(meal)
    if (!rows) return null
    const known = rows.map(row => row.calories).filter(value => value != null)
    const calories = known.length ? known.reduce((sum,value) => sum + value, 0) : null
    const subtotal = calories == null ? '熱量小計未記錄' : known.length === rows.length
      ? '熱量小計 ' + fmt(calories) + ' 大卡'
      : '已知熱量小計 ' + fmt(calories) + ' 大卡（部分未填）'
    return <div key={meal} className="meal-group">
      <div className="between wrap"><h3>{meal || '未指定餐別'}</h3><small className="muted">{subtotal}</small></div>
      <FoodList foods={rows.sort((a,b) => (a.time ?? '99').localeCompare(b.time ?? '99'))} open={open} showMeal={false}/>
    </div>
  })}</>
}

function DailyCompletion({date, add}: {date:string, add:()=>void}) {
  const status = useLiveQuery(async () => ({completed:(await db.dailyStatuses.get(date))?.completed ?? false}), [date])
  const completed = status?.completed ?? false
  const submit = useSubmit(async () => {
    await setDailyCompleted(date, !completed)
    if (completed) add()
  })
  return <form className="stack" onSubmit={submit.submit}>
    {completed ? <strong>已完成當日飲食紀錄</strong> :
      <p className="muted">確認當日食物及飲料皆已記錄後，即可標記完成。</p>}
    <div><button className="button" disabled={!status || submit.busy}>{completed ? '繼續補登飲食' : '完成當日飲食紀錄'}</button></div>
    <Warning message={submit.error}/>
  </form>
}

export function Dashboard({date, calendarToday, change, settings, foods, add, ingest, library, open, navigate}: {
  date:string, calendarToday:string, change:(d:string)=>void, settings:Settings, foods:Food[], add:()=>void, ingest:()=>void,
  library:()=>void, open:(food:Food)=>void, navigate:(p:string)=>void,
}) {
  const [showCalendar,setShowCalendar] = useState(false)
  const openCalendar = () => setShowCalendar(true)
  const daily = foods.filter(f => f.date === date)
  const sum = total(daily)
  const health = useLiveQuery(async () => {
    const activity = await db.healthActivityDaily.where('date').equals(date).toArray()
    const body = (await db.bodyMeasurements.where('date').belowOrEqual(date).toArray()).sort((a,b) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? '')))
    const last = await db.healthImportHistory.orderBy('at').last()
    return {forDate:date, activity:selectDaily(activity, activityKeys, date), body, last}
  }, [date])
  const bodyCards = (['weight_kg','body_fat_percent','bmi'] as const).map((key,i) => {
    const row = health?.forDate === date ? health.body.find(r => (r[key] ?? 0) > 0) : undefined
    return {label:['最近體重','最近體脂率','BMI'][i], value:row?.[key], unit:['公斤','%',''][i], icon:[Scale,Droplet,Activity][i],
      row}
  })
  const activeCards = (['steps','active_energy_kcal','resting_energy_kcal'] as const).map((key,i) => {
    const row = health?.forDate === date ? health.activity[key] : undefined
    return {label:['步數','活動能量','靜態能量'][i], value:row?.[key], unit:['步','大卡','大卡'][i], icon:[Footprints,Flame,HeartPulse][i],
      row:undefined}
  })
  const measuredDates = new Map<string,string[]>()
  for (const {label,row} of bodyCards) {
    if (!row) continue
    const key = row.date + (isBackfilledMeasurement(row) ? '（補登）' : '')
    measuredDates.set(key,[...(measuredDates.get(key) ?? []),label])
  }
  return <>
    <header className="overview-heading">
      <div className="between"><h1>每日總覽</h1><button className="icon-button" aria-label="開啟日曆" onClick={openCalendar}><CalendarDays size={20}/></button></div>
      <div className="date-centered overview-date-controls">
        <button className="icon-button" aria-label="前一天" onClick={() => change(shift(date,-1))}><ChevronLeft size={19}/></button>
        <button className="button plain overview-date-label" aria-label={'選擇日期：' + date} data-date={date} onClick={openCalendar}>
          <strong>{date === calendarToday ? '今天，' : date === shift(calendarToday,-1) ? '昨天，' : ''}{date.slice(0,4)} 年 {Number(date.slice(5,7))} 月 {Number(date.slice(8))} 日</strong>
          <small>{new Intl.DateTimeFormat('zh-TW',{weekday:'long',timeZone:'Asia/Taipei'}).format(new Date(date+'T12:00:00+08:00'))}</small>
        </button>
        <button className="icon-button" aria-label="後一天" onClick={() => change(shift(date,1))}><ChevronRight size={19}/></button>
        <div className="today-slot">{date !== calendarToday && <button className="button compact" onClick={() => change(calendarToday)}>今天</button>}</div>
      </div>
    </header>
    {showCalendar && <Modal title="選擇日期" close={() => setShowCalendar(false)}>
      <FoodCalendar date={date} today={calendarToday} foods={foods} settings={settings} change={next => {change(next);setShowCalendar(false)}}/>
    </Modal>}
    <div className="dashboard-grid">
      <section className="panel overview-nutrients">
        <div className="between"><h2>{date === today() ? '今日' : '當日'}營養攝取</h2><button className="button plain" onClick={() => navigate('settings/goals')}>設定目標</button></div>
        <div className="macro-grid">
          {(['calories','protein','carbs','sugar'] as const).map(key => {
            const value = sum[key], target = activeGoal(settings,key,date)
            const over = key !== 'sugar' && target != null && value != null && value > target
            return <div key={key} className="macro-tile" style={{'--nutrient':nutrientColor(key)} as CSSProperties}>
              <span>{names[key]}{key === 'sugar' && '（總糖）'}</span>
              <div><strong>{value == null ? '未記錄' : fmt(value)}</strong>{value != null && <small> {displayUnit(key)}</small>}</div>
              <small>{target == null ? '尚未設定' : (key === 'sugar' ? '總糖參考 ' : '目標 ') + fmt(target) + ' ' + displayUnit(key)}</small>
              {target != null && target > 0 && value != null && <progress max={target} value={Math.min(target,value)} aria-label={names[key]+'進度'}/>}
              {over && <small className="limit-warning">超出設定值</small>}
            </div>
          })}
        </div>
        <details className="full-nutrients"><summary>完整營養素</summary>
          <dl>{keys.map(key => <div key={key} className="between nutrient-line"><dt style={{borderColor:nutrientColor(key)}}>{names[key]}</dt><dd>{sum[key] == null ? '未記錄' : fmt(sum[key])+' '+displayUnit(key)}{activeGoal(settings,key,date) != null && <small> ／ {fmt(activeGoal(settings,key,date))} {displayUnit(key)}</small>}</dd></div>)}</dl>
        </details>
      </section>
      <section className="panel quick-panel">
        <button className="button primary w-full" onClick={ingest} aria-label="匯入 AI 飲食紀錄"><span><strong>匯入 AI 飲食紀錄</strong><br/><small>從 AI 匯入營養分析結果</small></span><ChevronRight size={17}/></button>
        <button className="quick-link" onClick={add}><strong>手動新增飲食</strong><ChevronRight size={17}/></button>
        <button className="quick-link" onClick={library}><strong>常用與收藏</strong><ChevronRight size={17}/></button>
      </section>
      <section className="panel">
        <div className="section-heading"><div><h2>健康摘要</h2></div><button className="button plain push" onClick={() => navigate('health')} aria-label="查看健康數據"><ArrowRight size={19}/></button></div>
        <div className="health-grid">{[...bodyCards,...activeCards].map(({label,value,unit}) => <div className="health-tile" key={label}>
          <small>{label}</small><strong>{value == null ? '尚無紀錄' : fmt(value)} {value != null && <em>{unit}</em>}</strong>
        </div>)}</div>
        {measuredDates.size > 0 && <p className="muted">測量日期 {[...measuredDates].map(([day,labels]) => day + (measuredDates.size > 1 ? "（" + labels.join("、") + "）" : "")).join(" · ")}</p>}
        <p className="sync-line">{health?.last ? '最近成功匯入 ' + new Date(health.last.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}) : '尚未匯入 Apple 健康資料'}</p><button className="button" onClick={() => navigate("health/update")}>更新資料</button><p className="muted">活動能量與靜態能量僅供參考，未佩戴手錶時可能不完整。</p>
      </section>
      <section className="panel span-all">
        <div className="section-heading"><div><h2>當日飲食</h2></div><button className="button push" onClick={() => navigate('history')}>查看紀錄 <ArrowRight size={15}/></button></div>
        {daily.length === 0 ? <Empty icon={<Utensils size={23}/>} title="這一天還沒有飲食紀錄">可從上方新增飲食或匯入 JSON。</Empty> : <>
          <Meals foods={daily} settings={settings} open={open}/>
          <DailyCompletion key={date} date={date} add={add}/>
        </>}
      </section>
    </div>
  </>
}

type HistoryMode = '日曆'|'每日'|'每週'|'搜尋'
export function History({date, calendarToday, change, foods, settings, open, add, ingest}: {
  date:string, calendarToday:string, change:(d:string)=>void, foods:Food[], settings:Settings, open:(row:Food)=>void, add:()=>void, ingest:()=>void,
}) {
  const [mode,setMode] = useState<HistoryMode>('日曆')
  const statuses = useLiveQuery(() => db.dailyStatuses.toArray(), [], [])
  const [search,setSearch] = useState('')
  const [from,setFrom] = useState('')
  const [to,setTo] = useState('')
  const [meal,setMeal] = useState('')
  const [source,setSource] = useState('')
  const [estimated,setEstimated] = useState('')
  const [status,setStatus] = useState('')
  const [min,setMin] = useState('')
  const [max,setMax] = useState('')
  const weekStart = shift(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7))
  const week = daysIn(recent(7,shift(weekStart,6)))
  const isComplete = (day:string) => statuses.some(r => r.date === day && r.completed) && foods.some(r => r.date === day)
  const list = foods.filter(f => {
    if (mode === '每週') return week.includes(f.date)
    if (mode !== '搜尋') return f.date === date
    return f.food.toLowerCase().includes(search.trim().toLowerCase()) && (!from || f.date >= from) && (!to || f.date <= to)
      && (!meal || f.meal === meal) && (!source || f.source === source) && (!estimated || f.estimated === (estimated === 'yes'))
      && (!status || f.exportState === status) && (!min || (f.calories != null && f.calories >= Number(min))) && (!max || (f.calories != null && f.calories <= Number(max)))
  }).sort((a,b) => b.date.localeCompare(a.date) || (a.time ?? '99').localeCompare(b.time ?? '99'))
  const grouped = [...new Set(list.map(f => f.date))]
  const heading = mode === '每週' ? dateLabel(week[0]) + ' – ' + dateLabel(week[6]) : mode === '搜尋' ? '搜尋結果' : longDate(date)
  return <>
    <header className="page-heading"><div><div className="section-tag"><Utensils size={15}/>飲食紀錄</div><h1>飲食紀錄</h1><p>依日期或條件查找已記錄的餐點</p></div><div className="button-row"><button className="button primary" onClick={ingest}>匯入 AI 飲食紀錄</button><button className="button" onClick={add}>手動新增飲食</button></div></header>
    <div className="stack">
      <section className="panel stack">
        <div className="between wrap"><div className="segments">{(['日曆','每日','每週','搜尋'] as const).map(m => <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>{m}</button>)}</div>{mode !== '搜尋' && <DateSwitch date={date} change={change}/>}</div>
        {mode === '日曆' && <FoodCalendar date={date} today={calendarToday} foods={foods} settings={settings} change={change}/>}
        {mode === '搜尋' && <div className="form-grid">
          <Field label="食物名稱"><input type="search" value={search} onChange={e => setSearch(e.target.value)}/></Field>
          <Field label="餐別"><select value={meal} onChange={e => setMeal(e.target.value)}><option value="">全部</option>{[...new Set([...settings.meals.map(m => m.name), ...foods.map(f => f.meal)])].filter(Boolean).map(m => <option key={m}>{m}</option>)}</select></Field>
          <Field label="起始日期"><input type="date" value={from} onChange={e => setFrom(e.target.value)}/></Field>
          <Field label="結束日期"><input type="date" value={to} onChange={e => setTo(e.target.value)}/></Field>
          <Field label="最低熱量（kcal）"><input type="number" min="0" value={min} onChange={e => setMin(e.target.value)}/></Field>
          <Field label="最高熱量（kcal）"><input type="number" min="0" value={max} onChange={e => setMax(e.target.value)}/></Field>
          <Field label="來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">全部</option>{[...new Set([...sources,...foods.map(row => row.source)])].map(s => <option key={s}>{s}</option>)}</select></Field>
          <Field label="估算值"><select value={estimated} onChange={e => setEstimated(e.target.value)}><option value="">全部</option><option value="yes">估算</option><option value="no">非估算</option></select></Field>
          <Field label="Apple 健康匯出狀態"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">全部</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>
        </div>}
      </section>
      <section className="panel stack"><h2>{heading}</h2>
        {mode === '每週' ? week.map(day => <div key={day} className="meal-group"><h3>{longDate(day)} <small className="muted">{isComplete(day) ? '已完成' : list.some(f => f.date === day) ? '尚未完成' : '未記錄'}</small></h3><Meals foods={list.filter(f => f.date === day)} settings={settings} open={open}/></div>) :
          grouped.length ? grouped.map(day => <div key={day}>{mode === '搜尋' && <h3>{dateLabel(day)}</h3>}<Meals foods={list.filter(f => f.date === day)} settings={settings} open={open}/></div>) :
          <Empty icon={<Utensils size={22}/>} title={mode === '搜尋' ? '沒有符合條件的飲食' : '尚未記錄飲食'}/>}
        {(mode === '日曆' || mode === '每日') && list.length > 0 && <DailyCompletion key={date} date={date} add={add}/>}
      </section>
    </div>
  </>
}

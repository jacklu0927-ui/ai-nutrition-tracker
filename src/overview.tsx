import { useState, type CSSProperties } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight, ExternalLink, Activity, ArrowDownToLine, ArrowRight, CalendarDays, CircleDot, ClipboardList, Droplet, Flame, Footprints, HeartPulse, Plus, Scale, Utensils } from 'lucide-react'
import {
  activityKeys, displayUnit, nutrientColor, shortcut, daysIn, fmt, keys, longDate, names, recent, shift,
  sources, states, today, total, unitOf, type Food, type Nutrient, type Settings,
} from './domain'
import { db, selectDaily } from './db'
import { DateSwitch, Empty, Field, Notice, dateLabel } from './ui'
import { FoodList } from './food'

export function Dashboard({date, change, settings, foods, add, ingest, library, open, navigate}: {
  date:string, change:(d:string)=>void, settings:Settings, foods:Food[], add:()=>void, ingest:()=>void,
  library:()=>void, open:(food:Food)=>void, navigate:(p:string)=>void,
}) {
  const daily = foods.filter(f => f.date === date)
  const sum = total(daily)
  const health = useLiveQuery(async () => {
    const activity = await db.healthActivityDaily.where('date').equals(date).toArray()
    const body = (await db.bodyMeasurements.where('date').belowOrEqual(date).toArray()).sort((a,b) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? '')))
    const last = await db.healthImportHistory.orderBy('at').last()
    return {activity:selectDaily(activity, activityKeys, date), body, last}
  }, [date])
  const bodyCards = (['weight_kg','body_fat_percent','bmi'] as const).map((key,i) => {
    const row = health?.body.find(r => r[key] != null)
    return {label:['最近體重','最近體脂率','BMI'][i], value:row?.[key], unit:['公斤','%',''][i], icon:[Scale,Droplet,Activity][i],
      info:row ? row.date + (row.time ? ' ' + row.time : '') + ' · ' + row.source : ''}
  })
  const activeCards = (['steps','active_energy_kcal','resting_energy_kcal'] as const).map((key,i) => {
    const row = health?.activity[key]
    return {label:['步數','活動能量','靜態能量'][i], value:row?.[key], unit:['步','大卡','大卡'][i], icon:[Footprints,Flame,HeartPulse][i],
      info:row ? row.date + ' · ' + row.source : ''}
  })
  const meals = [...new Set([...settings.meals.map(m => m.name), ...daily.map(f => f.meal)])]
  return <>
    <header className="overview-heading"><h1>每日總覽</h1><DateSwitch date={date} change={change} centered/></header>
    <div className="dashboard-grid">
      <section className="panel overview-nutrients">
        <div className="between"><h2>{date === today() ? '今日' : '當日'}營養攝取</h2><button className="button plain" onClick={() => navigate('settings/goals')}>設定目標</button></div>
        <div className="macro-grid">
          {(['calories','protein','carbs','sugar'] as const).map(key => {
            const value = sum[key], target = settings.goals[key]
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
          <dl>{keys.map(key => <div key={key} className="between nutrient-line"><dt style={{borderColor:nutrientColor(key)}}>{names[key]}</dt><dd>{sum[key] == null ? '未記錄' : fmt(sum[key])+' '+displayUnit(key)}{settings.goals[key] != null && <small> ／ {fmt(settings.goals[key])} {displayUnit(key)}</small>}</dd></div>)}</dl>
        </details>
      </section>
      <section className="panel quick-panel">
        <button className="quick-link" onClick={add} aria-label="新增飲食"><Plus size={20}/><strong>快速記錄</strong><ChevronRight size={17}/></button>
        <button className="quick-link" onClick={ingest}><strong>匯入飲食 JSON</strong><ChevronRight size={17}/></button>
        <button className="quick-link" onClick={library}><strong>常用與收藏</strong><ChevronRight size={17}/></button>
      </section>
      <section className="panel">
        <div className="section-heading"><div><h2>健康摘要</h2></div><button className="button plain push" onClick={() => navigate('health')} aria-label="查看健康數據"><ArrowRight size={19}/></button></div>
        <div className="health-grid">{[...bodyCards,...activeCards].map(({label,value,unit,icon:Icon,info}) => <div className="health-tile" key={label}>
          <small>{label}</small><strong>{value == null ? '未取得' : fmt(value)} {value != null && <em>{unit}</em>}</strong>{info && <span>{info}</span>}
        </div>)}</div>
        <p className="sync-line">{health?.last ? '最近匯入 ' + new Date(health.last.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}) + (health.last.sources.length ? ' · ' + health.last.sources.join('、') : '') : '尚未匯入 Apple 健康資料'}</p><div className="button-row"><a className="button" href={shortcut(settings.readShortcut)}><ExternalLink size={16}/>更新 Apple 健康資料</a><button className="button" onClick={() => navigate("health/import")}>匯入健康資料</button></div><p className="muted">活動能量與靜態能量僅供參考，未佩戴手錶時可能不完整。</p>
      </section>
      <section className="panel span-all">
        <div className="section-heading"><div><h2>當日飲食</h2></div><button className="button push" onClick={() => navigate('history')}>查看紀錄 <ArrowRight size={15}/></button></div>
        {daily.length === 0 ? <Empty icon={<Utensils size={23}/>} title="這一天還沒有飲食紀錄">可從上方新增飲食或匯入 JSON。</Empty> : meals.filter(m => daily.some(f => f.meal === m)).map(m => <div key={m} className="meal-group"><h3>{m}</h3><FoodList foods={daily.filter(f => f.meal === m).sort((a,b) => (a.time ?? '99').localeCompare(b.time ?? '99'))} open={open}/></div>)}
      </section>
    </div>
  </>
}

type HistoryMode = '日曆'|'每日'|'每週'|'搜尋'
export function History({date, change, foods, settings, open, add}: {
  date:string, change:(d:string)=>void, foods:Food[], settings:Settings, open:(row:Food)=>void, add:()=>void,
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
  const [problem,setProblem] = useState('')
  const yearMonth = date.slice(0,7)
  const first = yearMonth + '-01'
  const dayIndex = new Date(first + 'T00:00:00Z').getUTCDay()
  const calendar = Array.from({length:42}, (_,i) => shift(first,i - dayIndex))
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
    <header className="page-heading"><div><div className="section-tag"><Utensils size={15}/>飲食紀錄</div><h1>飲食紀錄</h1><p>依日期或條件查找已記錄的餐點</p></div><button className="button primary" onClick={add}><Plus size={18}/>新增飲食</button></header>
    <div className="stack">
      <section className="panel stack">
        <div className="between wrap"><div className="segments">{(['日曆','每日','每週','搜尋'] as const).map(m => <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>{m}</button>)}</div>{mode !== '搜尋' && <DateSwitch date={date} change={change}/>}</div>
        {mode === '日曆' && <>
          <div className="between"><button className="button" onClick={() => change(shift(first,-1))}>上個月</button><strong>{yearMonth.replace('-', ' 年 ')} 月</strong><button className="button" onClick={() => {const next = new Date(first + 'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);change(next.toISOString().slice(0,10))}}>下個月</button></div>
          <div className="calendar">{['日','一','二','三','四','五','六'].map(d => <span key={d}>{d}</span>)}{calendar.map(day => {
            const rows = foods.filter(f => f.date === day), amount = total(rows).calories
            const over = amount != null && settings.goals.calories != null && amount > settings.goals.calories
            return <button key={day} aria-pressed={day === date} aria-label={day + ' ' + (rows.length ? (amount == null ? '熱量未填' : fmt(amount) + ' kcal') + (isComplete(day) ? ' 已完成' : ' 尚未完成') + (over ? ' 超出目標' : '') : '未記錄')}
              className={(day.startsWith(yearMonth) ? '' : 'other-month ') + (over ? 'over' : '')} onClick={() => change(day)}><strong>{Number(day.slice(-2))}</strong><small>{rows.length ? (isComplete(day) ? '✓ ' : '• ') + (amount == null ? '—' : fmt(amount)) : '·'}</small></button>
          })}</div>
          <small className="muted">✓ 已完成　• 有紀錄、尚未完成　· 未記錄　紅色為超出熱量目標</small>
        </>}
        {mode === '搜尋' && <div className="form-grid">
          <Field label="食物名稱"><input type="search" value={search} onChange={e => setSearch(e.target.value)}/></Field>
          <Field label="餐別"><select value={meal} onChange={e => setMeal(e.target.value)}><option value="">全部</option>{[...new Set([...settings.meals.map(m => m.name), ...foods.map(f => f.meal)])].map(m => <option key={m}>{m}</option>)}</select></Field>
          <Field label="起始日期"><input type="date" value={from} onChange={e => setFrom(e.target.value)}/></Field>
          <Field label="結束日期"><input type="date" value={to} onChange={e => setTo(e.target.value)}/></Field>
          <Field label="最低熱量（kcal）"><input type="number" min="0" value={min} onChange={e => setMin(e.target.value)}/></Field>
          <Field label="最高熱量（kcal）"><input type="number" min="0" value={max} onChange={e => setMax(e.target.value)}/></Field>
          <Field label="來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">全部</option>{sources.map(s => <option key={s}>{s}</option>)}</select></Field>
          <Field label="估算值"><select value={estimated} onChange={e => setEstimated(e.target.value)}><option value="">全部</option><option value="yes">估算</option><option value="no">非估算</option></select></Field>
          <Field label="Apple 健康匯出狀態"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">全部</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>
        </div>}
      </section>
      <section className="panel stack"><div className="between wrap"><h2>{heading}</h2>
        {(mode === '日曆' || mode === '每日') && <label className="check"><input type="checkbox" checked={isComplete(date)} disabled={!list.length} onChange={e => {
          void db.dailyStatuses.put({date,completed:e.target.checked}).catch(() => setProblem('無法更新完整性'))
        }}/>{list.length ? isComplete(date) ? '已完成' : '尚未完成' : '未記錄'}</label>}</div>
        {problem && <Notice>{problem}</Notice>}
        {mode === '每週' ? week.map(day => <div key={day} className="meal-group"><h3>{longDate(day)} <small className="muted">{isComplete(day) ? '已完成' : list.some(f => f.date === day) ? '尚未完成' : '未記錄'}</small></h3><FoodList foods={list.filter(f => f.date === day)} open={open}/></div>) :
          grouped.length ? grouped.map(day => <div key={day} className="meal-group">{mode === '搜尋' && <h3>{dateLabel(day)}</h3>}<FoodList foods={list.filter(f => f.date === day)} open={open}/></div>) :
          <Empty icon={<Utensils size={22}/>} title={mode === '搜尋' ? '沒有符合條件的飲食' : '尚未記錄飲食'}/>}
      </section>
    </div>
  </>
}

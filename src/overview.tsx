import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Activity, ArrowDownToLine, ArrowRight, CalendarDays, CircleDot, ClipboardList, Droplet, Flame, Footprints, HeartPulse, Plus, Scale, Utensils } from 'lucide-react'
import {
  activityKeys, daysIn, fmt, keys, longDate, names, recent, shift,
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
  const goal = settings.goals.calories
  const progress = goal && sum.calories != null ? Math.min(sum.calories / goal, 1) : 0
  const health = useLiveQuery(async () => {
    const activity = await db.healthActivityDaily.where('date').equals(date).toArray()
    const body = (await db.bodyMeasurements.where('date').belowOrEqual(date).toArray()).sort((a,b) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? '')))
    const last = await db.healthImportHistory.orderBy('at').last()
    return {activity:selectDaily(activity, activityKeys, date), body, last}
  }, [date])
  const energyTiles = [
    {label:'每日目標', value:goal},
    {label:'剩餘熱量', value:goal == null || sum.calories == null ? null : Math.max(goal - sum.calories, 0)},
    {label:'超出目標', value:goal == null || sum.calories == null ? null : Math.max(sum.calories - goal, 0)},
  ]
  const bodyCards = (['weight_kg','body_fat_percent','bmi'] as const).map((key,i) => {
    const row = health?.body.find(r => r[key] != null)
    return {label:['最近體重','最近體脂率','BMI'][i], value:row?.[key], unit:['kg','%',''][i], icon:[Scale,Droplet,Activity][i],
      info:row ? row.date + (row.time ? ' ' + row.time : '') + ' · ' + row.source : ''}
  })
  const activeCards = (['steps','active_energy_kcal','resting_energy_kcal'] as const).map((key,i) => {
    const row = health?.activity[key]
    return {label:['步數','活動能量','靜態能量'][i], value:row?.[key], unit:['步','kcal','kcal'][i], icon:[Footprints,Flame,HeartPulse][i],
      info:row ? row.date + ' · ' + row.source : ''}
  })
  const meals = [...new Set([...settings.meals.map(m => m.name), ...daily.map(f => f.meal)])]
  const remaining = keys.slice(1)
  return <>
    <header className="page-heading"><div><div className="section-tag"><CalendarDays size={15}/>每日總覽</div><h1>{longDate(date).replace(/(\d+)月(\d+)日/, '$1 月 $2 日 ')}</h1><p>{date === today() ? '今天' : '歷史紀錄'}的飲食與健康摘要</p></div><DateSwitch date={date} change={change}/></header>
    <div className="dashboard-grid">
      <section className="energy-card">
        <div className="between"><span className="energy-label"><Flame size={17}/>熱量攝取</span><span className="energy-pill">本機飲食</span></div>
        <div className="energy-main">
          <div><div className="energy-value">{sum.calories == null ? '—' : fmt(sum.calories)} <small>kcal</small></div>
            <p>{sum.calories == null ? '尚無已記錄熱量' : daily.some(f => f.calories == null) ? '已知熱量合計 · 部分資料缺漏' : '已攝取熱量'}</p></div>
          <div className="energy-ring" aria-label={goal && sum.calories != null ? '目標進度 ' + Math.round(progress * 100) + '%' : '目標進度未取得'}>
            <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="49" className="ring-track"/>{progress > 0 && <circle cx="60" cy="60" r="49" className="ring-value" pathLength="100" strokeDasharray={progress * 100 + ' 100'} transform="rotate(-90 60 60)"/>}</svg>
            <span>{goal && sum.calories != null ? Math.round(sum.calories / goal * 100) + '%' : '—'}<small>達成率</small></span>
          </div>
        </div>
        <div className="energy-stats">{energyTiles.map(tile => <div key={tile.label}><small>{tile.label}</small><strong>{tile.value == null ? '—' : fmt(tile.value)}{tile.value != null && <em> kcal</em>}</strong></div>)}</div>
      </section>
      <section className="panel quick-panel">
        <div className="section-heading"><div className="heading-icon teal"><Plus size={20}/></div><div><h2>快速記錄</h2><p>記下這一餐的飲食內容</p></div></div>
        <button className="button primary quick-primary" onClick={add}><Plus size={21}/>新增飲食<ArrowRight size={17}/></button>
        <button className="quick-link" onClick={ingest}><span className="soft-icon"><ArrowDownToLine size={18}/></span><span><strong>匯入飲食 JSON</strong><small>ChatGPT、剪貼簿或檔案</small></span><ArrowRight size={16}/></button>
        <button className="quick-link" onClick={library}><span className="soft-icon"><ClipboardList size={18}/></span><span><strong>常用與收藏</strong><small>使用收藏或複製最近食用</small></span><ArrowRight size={16}/></button>
      </section>
      <section className="panel">
        <div className="section-heading"><div className="heading-icon mint"><CircleDot size={20}/></div><div><h2>營養素</h2><p>已攝取量與每日目標</p></div><button className="button plain push" onClick={() => navigate('settings')}>設定目標 <ArrowRight size={15}/></button></div>
        <div className="nutri-list">{remaining.map((key,i) => {
          const limit = settings.goals[key]
          const kind = key === 'sodium' || key === 'saturated_fat' ? '上限' : key === 'sugar' ? '參考' : '目標'
          return <div className="nutri-row" key={key}>
            <div className="between"><span><i className={'nutri-dot n' + i}/>{names[key]}</span>
              <span className="nutri-values"><strong>{sum[key] == null ? '—' : fmt(sum[key]) + ' ' + unitOf(key)}</strong><small>{kind} {limit == null ? '—' : fmt(limit) + ' ' + unitOf(key)}</small></span></div>
            <div className="bar" role="progressbar" aria-label={names[key]} aria-valuetext={limit && sum[key] != null ? Math.round(sum[key] / limit * 100) + '%' : '未取得'}><i className={'n' + i} style={{width:(limit && sum[key] != null ? Math.min(sum[key] / limit * 100,100) : 0) + '%'}}/></div>
          </div>
        })}</div>
        {daily.length > 0 && <details className="analysis"><summary>飲食提醒</summary>
          <p className="muted">依已知數值和自訂目標比較。糖分欄位為總糖。</p>
          <ul>{(['calories','protein','fiber','saturated_fat','sugar','sodium'] as Nutrient[]).flatMap(key => {
            const target = settings.goals[key], actual = sum[key]
            if (target == null || actual == null) return []
            if (actual > target && !['protein','fiber'].includes(key)) return [<li key={key}>{names[key]}已高於設定值。</li>]
            if (date < today() && actual < target && ['calories','protein','fiber'].includes(key) && daily.every(f => f[key] != null)) return [<li key={key}>{names[key]}的已記錄攝取量低於設定目標。</li>]
            return [<li key={key}>{names[key]}已記錄 {fmt(actual)} {unitOf(key)}。</li>]
          })}</ul>
          <p>可選少糖或無糖飲品、均衡搭配食物，安排含纖維與蛋白質的餐點，並留意飽和脂肪。</p>
        </details>}
      </section>
      <section className="panel">
        <div className="section-heading"><div className="heading-icon rose"><HeartPulse size={20}/></div><div><h2>健康摘要</h2><p>身體測量與當日活動</p></div><button className="button plain push" onClick={() => navigate('health')} aria-label="查看健康數據"><ArrowRight size={19}/></button></div>
        <div className="health-grid">{[...bodyCards,...activeCards].map(({label,value,unit,icon:Icon,info}) => <div className="health-tile" key={label}>
          <small><Icon size={15}/>{label}</small><strong>{value == null ? '未取得' : fmt(value)} {value != null && <em>{unit}</em>}</strong>{info && <span>{info}</span>}
        </div>)}</div>
        <p className="sync-line"><span/>{health?.last ? '最近匯入 ' + new Date(health.last.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}) : '尚未匯入 Apple 健康資料'}</p>
      </section>
      <section className="panel span-all">
        <div className="section-heading"><div className="heading-icon amber"><Utensils size={20}/></div><div><h2>當日飲食</h2><p>{daily.length > 0 ? '已記錄 ' + daily.length + ' 筆' : '尚未記錄飲食'}</p></div><button className="button push" onClick={() => navigate('history')}>查看紀錄 <ArrowRight size={15}/></button></div>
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

import { lazy, Suspense, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, ChevronLeft, ChevronRight, ArrowRight, CalendarDays, Utensils } from 'lucide-react'
import {
  displayUnit, daysIn, fmt, fmtAmount, longDate, names, nutrientColor, shift, total,
  sources, states, type Food, type Settings,
} from './domain'
import { db, setDailyCompleted } from './db'
import { Empty, Field, Modal, Warning, dateLabel, useSubmit } from './ui'
import { FoodCalendar } from './food-calendar'
import { FoodList } from './food'
import { NutritionSummary } from './nutrition-view'
import { bodyMeasurementIndex,effectiveBody } from './body-changes'
import { BMIReading,BodyChange,BodyMeasurementSources } from './body-change-view'
const MergeFoods = lazy(async () => ({default:(await import('./meals')).MergeFoods}))

function Meals({foods, settings, open, openMeal, rich}: {foods:Food[], settings:Settings, open:(food:Food)=>void, openMeal:(id:string)=>void, rich?:boolean}) {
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
    const subtotal = calories == null || known.length === rows.length
      ? '熱量小計 ' + fmtAmount(calories,'calories','大卡')
      : '已知熱量小計 ' + fmtAmount(calories,'calories','大卡') + '（部分未填）'
    return <div key={meal} className="meal-group">
      <div className="between wrap meal-heading"><div className="meal-identity"><h3>{meal || '未指定餐別'}</h3>{rich && <small>{fmt(rows.length,'count')} 筆</small>}</div><small className="muted">{subtotal}</small></div>
      <FoodList foods={rows.sort((a,b) => (a.mealGroup ? a.mealGroup.time ?? '99' : a.time ?? '99').localeCompare(b.mealGroup ? b.mealGroup.time ?? '99' : b.time ?? '99'))} open={open} openMeal={openMeal} showMeal={false} thumbnails={rich}/>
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
  return <form className="stack daily-completion" data-completed={completed} onSubmit={submit.submit}>
    {completed && <strong>已完成當日飲食紀錄</strong>}
    <div><button className="button" disabled={!status || submit.busy}>{completed ? '繼續補登飲食' : '完成當日飲食紀錄'}</button></div>
    <Warning message={submit.error}/>
  </form>
}

function FoodDateHeading({title,date,calendarToday,change,foods,settings,weekly = false,nextWeekDisabled = false}: {
  title:string,date:string,calendarToday:string,change:(date:string)=>void,foods:Food[],settings:Settings,weekly?:boolean,nextWeekDisabled?:boolean,
}) {
  const [showCalendar,setShowCalendar] = useState(false)
  const openCalendar = () => setShowCalendar(true)
  return <>
    <header className="overview-heading">
      <div className="between"><h1>{title}</h1><button className="icon-button" aria-label="開啟日曆" onClick={openCalendar}><CalendarDays size={20}/></button></div>
      <div className="date-centered overview-date-controls">
        <button className="icon-button" aria-label={weekly ? '上一週' : '前一天'} onClick={() => change(shift(date,weekly ? -7 : -1))}><ChevronLeft size={19}/></button>
        <button className="button plain overview-date-label" aria-label={'選擇日期：' + date} data-date={date} onClick={openCalendar}>
          <strong>{date === calendarToday ? '今天，' : date === shift(calendarToday,-1) ? '昨天，' : ''}{date.slice(0,4)} 年 {Number(date.slice(5,7))} 月 {Number(date.slice(8))} 日</strong>
          <small>{new Intl.DateTimeFormat('zh-TW',{weekday:'long',timeZone:'Asia/Taipei'}).format(new Date(date+'T12:00:00+08:00'))}</small>
        </button>
        <button className="icon-button" aria-label={weekly ? '下一週' : '後一天'} disabled={weekly && nextWeekDisabled} onClick={() => change(shift(date,weekly ? 7 : 1))}><ChevronRight size={19}/></button>
        <div className="today-slot">{date !== calendarToday && <button className="button compact" onClick={() => change(calendarToday)}>今天</button>}</div>
      </div>
    </header>
    {showCalendar && <Modal title="選擇日期" sheet close={() => setShowCalendar(false)}>
      <FoodCalendar date={date} today={calendarToday} foods={foods} settings={settings} maxDate={weekly ? calendarToday : undefined} change={next => {change(next);setShowCalendar(false)}}/>
    </Modal>}
  </>
}

export function Dashboard({date, calendarToday, change, settings, foods, add, ingest, library, open, openMeal, navigate, openNutrition, updateBody}: {
  date:string, calendarToday:string, change:(d:string)=>void, settings:Settings, foods:Food[], add:()=>void, ingest:()=>void,
  library:()=>void, open:(food:Food)=>void, openMeal:(id:string)=>void, navigate:(p:string)=>void, openNutrition:()=>void, updateBody:()=>void,
}) {
  const daily = foods.filter(f => f.date === date)
  const health = useLiveQuery(async () => {
    const body = bodyMeasurementIndex(await db.bodyMeasurements.where('date').belowOrEqual(date).toArray())
    return {forDate:date, body}
  }, [date])
  const effective = health?.forDate === date ? effectiveBody(health.body,settings,date,date < calendarToday) : undefined
  const bodyCards = (['weight_kg','body_fat_percent','bmi'] as const).map((key,i) => {
    const reading = effective?.reading(key)
    return {key,label:['最近體重','最近體脂率','BMI'][i], value:reading?.value, unit:['公斤','%',''][i], row:reading?.row,delta:reading?.delta,source:reading?.source}
  })
  return <>
    <FoodDateHeading title="每日總覽" {...{date,calendarToday,change,foods,settings}}/>
    <div className="dashboard-grid">
      <NutritionSummary foods={daily} {...{settings,date,calendarToday}} settingsLink={() => navigate('settings/goals')} details={openNutrition}/>
      <section className="quick-panel">
        <button className="button primary w-full" onClick={ingest} aria-label="匯入 AI 飲食紀錄"><strong>匯入 AI 飲食紀錄</strong><ChevronRight size={17}/></button>
        <button className="quick-link" onClick={add}><strong>手動新增飲食</strong><ChevronRight size={17}/></button>
        <button className="quick-link" onClick={library}><strong>食物收藏</strong><ChevronRight size={17}/></button>
      </section>
      <section className="panel health-summary">
        <div className="between"><h2><a className="health-summary-link" href="#health">健康摘要</a></h2><button className="button plain health-summary-update" onClick={updateBody}>更新身體數據</button></div>
        <section className="health-summary-body" aria-labelledby="overview-body-heading">
          <h3 id="overview-body-heading">身體測量</h3>
          <div className="body-summary">{bodyCards.map(({key,label,value,unit,delta,source}) => <div className="health-tile" key={key}>
            <small>{label}</small><strong>{key === 'bmi' ? <BMIReading value={value} age={settings.age}/> : <>{fmt(value,key)} {value != null && unit && <em>{unit}</em>}</>}</strong>
            {source && <small>{source}</small>}
            <BodyChange metric={key} delta={delta}/>
          </div>)}</div>
          <BodyMeasurementSources items={bodyCards}/>
        </section>
      </section>
      <section className="panel span-all daily-food">
        <div className="section-heading"><div><h2>當日飲食</h2></div><button className="button push" onClick={() => navigate('history')}>查看紀錄 <ArrowRight size={15}/></button></div>
        {daily.length === 0 ? <Empty icon={<Utensils size={23}/>} title="這一天還沒有飲食紀錄" onClick={add}/> : <>
          <Meals foods={daily} settings={settings} open={open} openMeal={openMeal}/>
          <DailyCompletion key={date} date={date} add={add}/>
        </>}
      </section>
    </div>
  </>
}

const mondayOf = (day:string) => shift(day,-((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7))
type HistoryMode = '日曆'|'每日'|'每週'|'搜尋'
export function History({date, calendarToday, change, foods, settings, open, openMeal, add, addOnDate, ingest, library, notify}: {
  date:string, calendarToday:string, change:(d:string)=>void, foods:Food[], settings:Settings, open:(row:Food)=>void, openMeal:(id:string)=>void, add:()=>void, addOnDate:(date:string)=>void, ingest:()=>void, library:(date:string)=>void, notify:(message:string)=>void,
}) {
  const [mode,setMode] = useState<HistoryMode>('日曆')
  const [expandedDay,setExpandedDay] = useState<{day:string,week:string}>()
  const [pastWeekDate,setPastWeekDate] = useState<string>()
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
  const [filterOpen,setFilterOpen] = useState(false)
  const [mergeOpen,setMergeOpen] = useState(false)
  const weekly = mode === '每週'
  const currentWeek = mondayOf(calendarToday)
  const shownDate = weekly ? pastWeekDate ?? calendarToday : date
  const weekStart = mondayOf(shownDate)
  const weekEnd = shift(weekStart,6)
  const visibleEnd = weekEnd > calendarToday ? calendarToday : weekEnd
  const generalAddDate = !weekly ? date : weekStart === currentWeek ? calendarToday
    : shownDate >= weekStart && shownDate <= visibleEnd ? shownDate : visibleEnd
  const week = weekly ? daysIn({start:weekStart,end:visibleEnd}).reverse() : []
  const changeDay = (day:string) => {
    const target = weekly && day > calendarToday ? calendarToday : day
    if (weekly) {
      setPastWeekDate(mondayOf(target) < currentWeek ? target : undefined)
      if (mondayOf(target) !== weekStart) setExpandedDay(undefined)
    }
    change(target)
  }
  const isComplete = (day:string) => statuses.some(r => r.date === day && r.completed) && foods.some(r => r.date === day)
  const matches = foods.filter(f => {
    if (mode === '每週') return week.includes(f.date)
    if (mode !== '搜尋') return f.date === date
    const query = search.trim().toLowerCase()
    return (f.food.toLowerCase().includes(query) || f.mealGroup?.name.toLowerCase().includes(query)) && (!from || f.date >= from) && (!to || f.date <= to)
      && (!meal || f.meal === meal) && (!source || f.source === source) && (!estimated || f.estimated === (estimated === 'yes'))
      && (!status || f.exportState === status) && (!min || (f.calories != null && f.calories >= Number(min))) && (!max || (f.calories != null && f.calories <= Number(max)))
  })
  const matchedGroups = new Set(matches.flatMap(food => food.mealGroup ? [food.mealGroup.id] : []))
  const list = (mode === '搜尋'
    ? foods.filter(food => food.mealGroup ? matchedGroups.has(food.mealGroup.id) : matches.includes(food))
    : matches
  ).sort((a,b) => b.date.localeCompare(a.date) || (a.time ?? '99').localeCompare(b.time ?? '99'))
  const grouped = [...new Set(list.map(f => f.date))]
  const heading = mode === '每週' ? dateLabel(weekStart) + ' – ' + dateLabel(visibleEnd) : mode === '搜尋' ? '搜尋結果' : longDate(date)
  const selectMode = (next:HistoryMode) => {
    if (next === mode) return
    setExpandedDay(undefined)
    if (next === '每週') setPastWeekDate(mondayOf(date) < currentWeek ? date : undefined)
    setMode(next)
  }
  const daily = mode === '日曆' || mode === '每日' ? list : foods.filter(food => food.date === shownDate)
  const summary = total(daily)
  const mergeable = foods.filter(food => food.date === date && !food.mealGroup)
  const canMerge = new Set(mergeable.map(food => food.meal)).size < mergeable.length
  const countFilters = [from,to,meal,source,estimated,status,min,max].filter(Boolean).length
  const clearFilters = () => {setFrom('');setTo('');setMeal('');setSource('');setEstimated('');setStatus('');setMin('');setMax('')}
  return <div className="food-history stack">
    <FoodDateHeading title="飲食紀錄" date={shownDate} {...{calendarToday,foods,settings,weekly}} nextWeekDisabled={weekEnd >= calendarToday} change={changeDay}/>
    <section className="energy-hero history-summary" aria-label="當日飲食摘要">
      <div className="between wrap"><h2>當日飲食摘要</h2><span className="pill">{fmt(daily.length,'count')} 筆 · {isComplete(shownDate) ? '已完成' : daily.length ? '尚未完成' : '尚無紀錄'}</span></div>
      <div className="history-energy"><strong>{fmt(summary.calories,'calories')}</strong>{summary.calories != null && <small>大卡</small>}</div>
      {summary.calories != null && daily.some(food => food.calories == null) && <p className="muted">已知小計，熱量資料不完整</p>}
      <dl className="history-macros">{(['protein','carbs','fat'] as const).map(key => <div key={key} style={{borderInlineStartColor:nutrientColor(key)}}>
        <dt>{names[key]}</dt><dd>{summary[key] == null ? fmt(null,key) : <><strong style={{color:'color-mix(in srgb,' + nutrientColor(key) + ' var(--nutrient-ink-mix),var(--text))'}}>{fmt(summary[key],key)}</strong> <small>{displayUnit(key)}</small></>}</dd>
      </div>)}</dl>
    </section>
    <div className="history-actions">
      <button className="button primary history-import" aria-label="匯入 AI 飲食紀錄" onClick={ingest}><strong>匯入 AI 飲食紀錄</strong></button>
      <button className="button" onClick={weekly ? () => addOnDate(generalAddDate) : add}>手動新增飲食</button>
      <button className="button" onClick={() => library(generalAddDate)}>食物收藏</button>
    </div>
    <div className="stack">
      <section className="stack history-selector">
        <div className="segments">{(['日曆','每日','每週','搜尋'] as const).map(m => <button key={m} aria-pressed={m === mode} onClick={() => selectMode(m)}>{m}</button>)}</div>
        {mode === '日曆' && <div className="panel"><FoodCalendar date={date} today={calendarToday} foods={foods} settings={settings} change={change}/></div>}
        {mode === '搜尋' && <div className="history-search">
          <Field label="食物名稱"><input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="搜尋飲食紀錄"/></Field>
          <button className="button" onClick={() => setFilterOpen(true)}>篩選{countFilters > 0 && '（' + countFilters + '）'}</button>
        </div>}
        {mode === '搜尋' && filterOpen && <Modal title="飲食搜尋篩選" sheet close={() => setFilterOpen(false)}>
          <div className="stack"><div className="form-grid food-basic-fields">
          <Field label="餐別"><select value={meal} onChange={e => setMeal(e.target.value)}><option value="">全部</option>{[...new Set([...settings.meals.map(m => m.name), ...foods.map(f => f.meal)])].filter(Boolean).map(m => <option key={m}>{m}</option>)}</select></Field>
          <Field label="起始日期"><input type="date" value={from} onChange={e => setFrom(e.target.value)}/></Field>
          <Field label="結束日期"><input type="date" value={to} onChange={e => setTo(e.target.value)}/></Field>
          <Field label="最低熱量（大卡）"><input type="number" min="0" inputMode="decimal" value={min} onChange={e => setMin(e.target.value)}/></Field>
          <Field label="最高熱量（大卡）"><input type="number" min="0" inputMode="decimal" value={max} onChange={e => setMax(e.target.value)}/></Field>
          <Field label="來源"><select value={source} onChange={e => setSource(e.target.value)}><option value="">全部</option>{[...new Set([...sources,...foods.map(row => row.source)])].map(s => <option key={s}>{s}</option>)}</select></Field>
          <Field label="估算值"><select value={estimated} onChange={e => setEstimated(e.target.value)}><option value="">全部</option><option value="yes">估算</option><option value="no">非估算</option></select></Field>
          <Field label="Apple 健康匯出狀態"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">全部</option>{states.map(s => <option key={s}>{s}</option>)}</select></Field>
          </div><div className="button-row"><button className="button" onClick={clearFilters}>清除篩選</button><button className="button primary" onClick={() => setFilterOpen(false)}>查看結果</button></div></div>
        </Modal>}
      </section>
      <section className="panel stack daily-food"><h2>{heading}</h2>
        {(mode === '日曆' || mode === '每日') && canMerge && <button className="button" onClick={() => setMergeOpen(true)}>合併既有飲食</button>}
        {mode === '每週' ? <div className="weekly-days">{week.map(day => {
          const rows = list.filter(food => food.date === day)
          const calories = total(rows).calories
          const partial = calories != null && rows.some(row => row.calories == null)
          const completed = isComplete(day)
          const expanded = expandedDay?.week === weekStart && expandedDay.day === day
          return <div className="weekly-day" key={day} data-today={day === calendarToday || undefined}>
            <button type="button" className="weekly-summary" aria-expanded={expanded} aria-controls={'weekly-' + day}
              onClick={() => setExpandedDay(expanded ? undefined : {day,week:weekStart})}>
              <span><strong>{longDate(day)}{day === calendarToday && ' · 今天'}</strong><small>{fmt(rows.length,'count')} 筆 · {completed ? '✓ 已完成' : rows.length ? '尚未完成' : '未記錄'}</small></span>
              <span className="weekly-energy"><strong>{fmtAmount(calories,'calories','大卡')}</strong>{partial && <small>已知小計 · 部分未填</small>}</span>
              <ChevronDown size={16} aria-hidden="true"/>
            </button>
            <div id={'weekly-' + day} hidden={!expanded} className="weekly-content">
              {expanded && (rows.length ? <Meals {...{settings,open,openMeal}} foods={rows} rich/>
                : <Empty icon={<Utensils size={22}/>} title="尚未記錄飲食" onClick={() => addOnDate(day)}/>)}
            </div>
          </div>
        })}</div> :
          grouped.length ? grouped.map(day => <div className="history-day" key={day}>{mode === '搜尋' && <h3>{dateLabel(day)}</h3>}<Meals foods={list.filter(f => f.date === day)} settings={settings} open={open} openMeal={openMeal} rich/></div>) :
          mode === '搜尋' ? <Empty icon={<Utensils size={22}/>} title="沒有符合條件的飲食">
            <button className="button plain" onClick={() => {setSearch('');clearFilters()}}>清除搜尋</button>
          </Empty> : <Empty icon={<Utensils size={22}/>} title="尚未記錄飲食" onClick={add}/> }
        {(mode === '日曆' || mode === '每日') && list.length > 0 && <DailyCompletion key={date} date={date} add={add}/>}
      </section>
    </div>
    {mergeOpen && <Suspense fallback={<p role="status" className="loading-panel">載入餐點中</p>}><MergeFoods foods={mergeable} close={() => setMergeOpen(false)} done={() => {setMergeOpen(false);notify('餐點已合併')}}/></Suspense>}
  </div>
}

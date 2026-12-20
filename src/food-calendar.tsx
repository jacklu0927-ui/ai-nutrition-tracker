import {useState} from 'react'
import {useLiveQuery} from 'dexie-react-hooks'
import {Check, ChevronLeft, ChevronRight} from 'lucide-react'
import {fmt, shift, type Food, type Settings} from './domain'
import {db} from './db'
import {activeGoal} from './nutrition-goals'

export function foodDayMark(rows:Food[], settings:Settings, day:string, today:string) {
  if (!rows.length) return {kind:'empty', calories:null, incomplete:false} as const
  const known = rows.filter(row => row.calories != null)
  const calories = known.length ? known.reduce((sum,row) => sum + row.calories!,0) : null
  const goal = activeGoal(settings,'calories',day,today)
  return {kind:calories != null && goal != null && calories > goal ? 'over' : 'recorded', calories, incomplete:known.length < rows.length} as const
}

export function FoodCalendar({date,today,foods,settings,change,maxDate}:{
  date:string,today:string,foods:Food[],settings:Settings,change:(date:string)=>void,maxDate?:string,
}) {
  const [browsed,setBrowsed] = useState({forDate:date,month:date.slice(0,7)})
  const month = browsed.forDate === date ? browsed.month : date.slice(0,7)
  const first = month + '-01'
  const weekday = new Date(first + 'T00:00:00Z').getUTCDay()
  const statuses = useLiveQuery(() => db.dailyStatuses.toArray(),[],[])
  const completed = new Set(statuses.filter(item => item.completed).map(item => item.date))
  const byDate = new Map<string,Food[]>()
  for (const food of foods) {
    const rows = byDate.get(food.date)
    if (rows) rows.push(food)
    else byDate.set(food.date,[food])
  }
  function moveMonth(delta:number) {
    const next = new Date(first + 'T00:00:00Z')
    next.setUTCMonth(next.getUTCMonth()+delta)
    setBrowsed({forDate:date,month:next.toISOString().slice(0,7)})
  }
  return <div className="stack food-calendar-panel">
    <div className="between calendar-month">
      <button type="button" className="icon-button" aria-label="上個月" onClick={() => moveMonth(-1)}><ChevronLeft size={19}/></button>
      <strong aria-live="polite">{month.slice(0,4)} 年 {Number(month.slice(5))} 月</strong>
      <button type="button" className="icon-button" aria-label="下個月" disabled={maxDate != null && month >= maxDate.slice(0,7)} onClick={() => moveMonth(1)}><ChevronRight size={19}/></button>
    </div>
    <div className="calendar food-calendar">
      {['日','一','二','三','四','五','六'].map(day => <span key={day}>{day}</span>)}
      {Array.from({length:42},(_,index) => shift(first,index-weekday)).map(day => {
        const mark = foodDayMark(byDate.get(day) ?? [],settings,day,today)
        const done = mark.kind !== 'empty' && completed.has(day)
        const label = [day, day === today && '今天', mark.kind === 'empty' ? '未記錄' : '有飲食紀錄',
          mark.kind === 'over' && '超出熱量目標', mark.incomplete && '熱量資料不完整', done && '已完成'].filter(Boolean).join(' ')
        return <button type="button" key={day} disabled={maxDate != null && day > maxDate} aria-label={label} aria-pressed={day === date} aria-current={day === today ? 'date' : undefined}
          data-mark={mark.kind} className={day.startsWith(month) ? undefined : 'other-month'} onClick={() => change(day)}>
          <span>{Number(day.slice(-2))}</span>{done && <Check size={12} aria-hidden="true"/>}
        </button>
      })}
    </div>
    <ul className="calendar-legend" aria-label="日曆標記說明">
      <li data-mark="recorded">有飲食紀錄</li><li data-mark="over">超出熱量目標</li>
      <li><Check size={14} aria-hidden="true"/>已完成紀錄</li>
    </ul>
  </div>
}

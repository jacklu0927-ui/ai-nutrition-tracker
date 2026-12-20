import { useEffect, useRef, type CSSProperties } from 'react'
import { ArrowRight, ChevronLeft } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { displayUnit, fmt, names, nutrientColor, total, type Food, type Nutrient, type Settings } from './domain'
import { activeGoal,goalsOn } from './nutrition-goals'
import { db } from './db'
import { analyzeDiet } from './diet-analysis'

const macros = ['protein','carbs','fat'] as const
const macroEnergy: Partial<Record<Nutrient,number>> = {protein:4,carbs:4,fat:9}
const upperLimits: Nutrient[] = ['saturated_fat','trans_fat','sodium']
const groups = [
  {title:'脂肪組成', fields:['saturated_fat','trans_fat'], tone:'fat'},
  {title:'糖與膳食纖維', fields:['sugar','fiber'], tone:'sugar'},
  {title:'礦物質', fields:['sodium'], tone:'sodium'},
] as const

function dailyNutrition(rows:Food[], settings:Settings, date:string, currentDay:string) {
  const sum = total(rows)
  return (key:Nutrient) => ({
    key, value:sum[key], target:activeGoal(settings,key,date,currentDay),
    partial:sum[key] != null && rows.some(row => row[key] == null),
  })
}
type Reading = ReturnType<ReturnType<typeof dailyNutrition>>
type DailyProps = {foods:Food[], settings:Settings, date:string, calendarToday:string, settingsLink:()=>void}

function Energy({reading, label,historical = false}: {reading:Reading, label:string,historical?:boolean}) {
  const {value,target,partial} = reading
  const remaining = value != null && target != null ? target - value : null
  const percentage = value != null && target != null && target > 0 ? value / target * 100 : null
  const percentLabel = percentage == null ? null : fmt(percentage,'percent') + '%'
  return <div className="energy-hero macro-tile" data-historical={historical || undefined} data-over={remaining != null && remaining < 0}>
    <div className="energy-copy">
      <h2>{label}</h2>
      {label !== '熱量攝取' && <small className="energy-metric">熱量</small>}
      <div className="energy-reading"><strong>{fmt(value,'calories')}</strong>{value != null && <small>大卡</small>}</div>
      {target != null && <p>每日目標 {fmt(target,'calories')} 大卡</p>}
      {remaining != null && <p className={remaining < 0 ? 'limit-warning' : undefined}>
        {remaining < 0 ? '超出 ' + fmt(-remaining,'calories') + ' 大卡' : remaining === 0 ? (partial ? '已知小計已達目標' : '已達熱量目標') : (partial ? '依已知小計尚差 ' : '剩餘 ') + fmt(remaining,'calories') + ' 大卡'}
      </p>}
      {partial && <small className="energy-quality">已知小計，資料不完整</small>}
    </div>
    {historical && target == null && <small className="muted">該日沒有有效熱量目標</small>}
    {historical && percentage != null && <div className="historical-energy-progress"><strong>{percentLabel}</strong><progress className="nutrient-progress" aria-label="歷史熱量目標進度" max={100} value={Math.min(percentage,100)}/></div>}
    {!historical && percentage != null && <div className="energy-gauge" role="img" aria-label={'熱量目標進度 ' + percentLabel + (partial ? '，依已知小計' : '')}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="gauge-track" cx="50" cy="50" r="44"/>
        <circle className="gauge-arc" cx="50" cy="50" r="44" pathLength="100" strokeDasharray={Math.min(percentage,100) + ' 100'} opacity={percentage > 0 ? 1 : 0} transform="rotate(-90 50 50)"/>
      </svg>
      <div aria-hidden="true"><strong>{percentLabel}</strong><small>{partial ? '已知小計' : '熱量目標'}</small></div>
    </div>}
  </div>
}

function NutrientReading({reading, row = false, historical = false}: {reading:Reading, row?:boolean,historical?:boolean}) {
  const {key,value,target,partial} = reading
  const label = key === 'sugar' ? '總糖' : names[key]
  const limit = upperLimits.includes(key)
  const difference = value != null && target != null ? value - target : null
  const over = key !== 'sugar' && value != null && target != null && value > target
  return <div className={row ? 'nutrient-reading nutrient-detail-row' : 'nutrient-reading macro-tile'} style={{'--nutrient':nutrientColor(key)} as CSSProperties}>
    <span className="nutrient-label">{label}</span>
    <div className="nutrient-magnitude"><strong data-missing={value == null}>{fmt(value,key)}</strong>{value != null && <small>{displayUnit(key)}</small>}</div>
    {target != null && <small className="nutrient-target">{key === 'sugar' ? '總糖參考' : limit ? '上限' : '目標'} {fmt(target,key)} {displayUnit(key)}</small>}
    {target != null && target > 0 && value != null && <progress className="nutrient-progress" max={target} value={Math.min(target,value)}
      aria-label={label + (limit ? '上限使用量' : key === 'sugar' ? '參考值比較' : '進度')}/>}
    {historical && difference != null && value != null && target != null && <small className="nutrient-target">
      {target > 0 && fmt(value / target * 100,'percent') + '% · '}{difference > 0 ? '高於 ' : difference < 0 ? '低於 ' : '差額 '}{fmt(Math.abs(difference),key)} {displayUnit(key)}
    </small>}
    {over && <small className="limit-warning">{limit ? '超出上限' : '超出設定值'}</small>}
    {partial && <small className="nutrient-quality">已知小計，資料不完整</small>}
  </div>
}

function MacroEnergyRatio({readings}: {readings:Reading[]}) {
  const amounts = readings.flatMap(({key,value,partial}) => {
    const factor = macroEnergy[key]
    return factor != null && value != null && !partial ? [{key,energy:value * factor}] : []
  })
  const totalEnergy = amounts.reduce((sum,amount) => sum + amount.energy,0)
  if (amounts.length !== macros.length || !Number.isFinite(totalEnergy) || totalEnergy <= 0) return null
  const shares = amounts.map(({key,energy}) => ({key, percent:energy / totalEnergy * 100}))
  const rounded = new Map(shares.map(({key,percent}) => [key,Math.floor(percent)]))
  const remaining = 100 - [...rounded.values()].reduce((sum,value) => sum + value,0)
  const largestRemainders = [...shares].sort((a,b) => (b.percent % 1) - (a.percent % 1)).slice(0,remaining)
  for (const {key,percent} of largestRemainders) rounded.set(key,Math.ceil(percent))
  return <figure className="macro-ratio" aria-label="三大營養素能量比例">
    <figcaption><h3>能量比例</h3><p>每公克蛋白質與碳水各 4 大卡，脂肪 9 大卡。</p></figcaption>
    <div className="macro-ratio-bar" aria-hidden="true">{shares.map(({key,percent}) =>
      <span key={key} style={{width:percent + '%',backgroundColor:nutrientColor(key)}}/>)}</div>
    <ul className="macro-ratio-values">{shares.map(({key,percent}) =>
      <li key={key} style={{'--nutrient':nutrientColor(key)} as CSSProperties}>{names[key]} <strong>{rounded.get(key) === 0 && percent > 0 ? '<1' : fmt(rounded.get(key),'percent')}%</strong></li>)}</ul>
  </figure>
}

export function NutritionSummary({foods,settings,date,calendarToday,settingsLink,details}: DailyProps & {details:()=>void}) {
  const read = dailyNutrition(foods,settings,date,calendarToday)
  return <section className="overview-nutrients" aria-label="營養攝取">
    <div className="macro-grid">
      <Energy reading={read('calories')} label={date === calendarToday ? '今日營養攝取' : '當日營養攝取'}/>
      <div className="macro-strip">{(['protein','carbs','sugar'] as const).map(key => <NutrientReading key={key} reading={read(key)}/>)}</div>
    </div>
    <div className="nutrition-actions">
      <button className="button plain" onClick={settingsLink}>設定目標</button>
      <button className="button plain" onClick={details}>查看完整營養資訊 <ArrowRight size={16}/></button>
    </div>
    <DailyDietAnalysis {...{foods,settings,date,calendarToday}} details={details}/>
  </section>
}

const analysisStatus = {over:'超過目標',under:'需留意',met:'已達目標',progress:'紀錄中'} as const

function DailyDietAnalysis({foods,settings,date,calendarToday,details}: Omit<DailyProps,'settingsLink'> & {details?:()=>void}) {
  const status = useLiveQuery(async () => ({date,completed:(await db.dailyStatuses.get(date))?.completed === true}),[date])
  const findings = analyzeDiet(foods,settings,date,calendarToday,status?.date === date && status.completed)
  if (!findings.length) return null
  return <section className="panel diet-analysis" aria-label="每日飲食分析">
    <h2>每日飲食分析</h2>
    <ul>{(details ? findings.slice(0,2) : findings).map(item => <li key={item.key} data-tone={item.tone}>
      <strong>{item.tone === 'over' ? '明顯超標' : analysisStatus[item.status]}</strong>
      <p>{item.text}{item.advice && <> {item.advice}</>}</p>
    </li>)}</ul>
    {details && findings.length > 2 && <button className="button plain" onClick={details}>查看完整分析 <ArrowRight size={16}/></button>}
  </section>
}

function NutritionBreakdown({read,addedSugar,singleFood,historical}: {read:(key:Nutrient)=>Reading,addedSugar?:number|null,singleFood?:boolean,historical?:boolean}) {
  const macroReadings = macros.map(read)
  return <>
    <section className={singleFood ? 'panel detail-macros food-nutrition-summary' : 'panel detail-macros'}>
      {singleFood && <Energy reading={read('calories')} label="熱量攝取"/>}
      <h2>三大營養素</h2><div className="macro-strip">
      {macroReadings.map(reading => <NutrientReading key={reading.key} reading={reading} historical={historical}/>)}
    </div><MacroEnergyRatio readings={macroReadings}/></section>
    <section className="panel grouped-nutrition">
      {groups.map(({title:group,fields,tone}) => <div key={group} style={{'--nutrient':nutrientColor(tone)} as CSSProperties}><h2>{group}</h2>
        {fields.map(key => <NutrientReading key={key} reading={read(key)} row historical={historical}/>)}
        {group === '糖與膳食纖維' && addedSugar != null &&
          <p className="muted">添加糖參考值 {fmt(addedSugar,'sugar')} 公克。飲食紀錄的糖欄位為總糖。</p>}
      </div>)}
    </section>
  </>
}

export function FoodNutrition({food}:{food:Food}) {
  const read = (key:Nutrient) => ({key,value:food[key] ?? null,target:null,partial:false})
  return <NutritionBreakdown read={read} singleFood/>
}

export function MealNutrition({foods}:{foods:Food[]}) {
  const sum = total(foods)
  const read = (key:Nutrient) => ({key,value:sum[key],target:null,partial:sum[key] != null && foods.some(food => food[key] == null)})
  return <NutritionBreakdown read={read} singleFood/>
}

export function NutritionDetail({foods,settings,date,calendarToday,back}: Omit<DailyProps,'settingsLink'> & {back:()=>void}) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus({preventScroll:true}) },[])
  const read = dailyNutrition(foods,settings,date,calendarToday)
  const goal = goalsOn(settings,date,calendarToday)
  const addedSugar = goal?.plan === '單純飲食紀錄' ? null : goal?.addedSugar
  return <article className="nutrition-detail stack">
    <header className="subpage-heading">
      <button className="button plain" onClick={back}><ChevronLeft size={18}/>返回每日總覽</button>
      <h1 ref={title} tabIndex={-1}>完整營養資訊</h1>
      <p className="muted"><time dateTime={date}>{date}</time> · App 飲食紀錄</p>
    </header>
    <Energy reading={read('calories')} label="熱量攝取" historical={date < calendarToday}/>
    <DailyDietAnalysis {...{foods,settings,date,calendarToday}}/>
    <NutritionBreakdown read={read} addedSugar={addedSugar} historical={date < calendarToday}/>
    {!foods.length && <p>這一天還沒有飲食紀錄。</p>}
  </article>
}

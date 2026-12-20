import { GuideButton } from './guide'
import { useState } from 'react'
import { Copy } from 'lucide-react'
import { daysIn, displayUnit, errorText, keys, names, today, total, type Range, type Settings } from './domain'
import { db } from './db'
import { activeGoal,dailyGoalReference } from './nutrition-goals'
import { chineseCsv, clipboardWrite, download } from './files'
import { Field, Modal, Notice, RangePicker, Warning, useSubmit, type Notify } from './ui'
import analysisPrompt from '../CHATGPT_ANALYSIS_PROMPT.md?raw'

export function AnalysisExport({close,settings,notify,initialRange}:{close:()=>void,settings:Settings,notify:Notify,initialRange:Range}) {
  const [range,setRange] = useState(initialRange)
  const [types,setTypes] = useState({food:true,body:false,apple:false})
  const [preview,setPreview] = useState<{json:string,summary:string,table:string}>()
  const make = useSubmit(async () => {
    const days = daysIn(range)
    const referenceDate = today()
    const data = await db.transaction('r', db.tables, async () => {
      const food = types.food ? await db.foodEntries.where('date').between(range.start,range.end,true,true).toArray() : []
      const statuses = types.food ? await db.dailyStatuses.where('date').between(range.start,range.end,true,true).toArray() : []
      const daily = types.food ? days.map(date => {
        const list = food.filter(row => row.date === date)
        return { date, status:list.length ? statuses.some(row => row.date === date && row.completed) ? '已完成' : '尚未完成' : '未記錄',
          goal:dailyGoalReference(settings,date,referenceDate),
          totals:total(list), known_counts:Object.fromEntries(keys.map(k => [k,list.filter(f => f[k] != null).length])),
          entries:list.map(row => ({food:row.food,time:row.time,meal:row.meal,quantity:row.quantity,unit:row.unit,estimated:row.estimated,source:row.source,
            ...Object.fromEntries(keys.map(key => [key,row[key]]))})) }
      }) : undefined
      const body = types.body ? (await db.bodyMeasurements.where('date').between(range.start,range.end,true,true).toArray())
        .map(({id: _id,notes: _notes,sample_id: _sample,...row}) => row) : undefined
      const apple = types.apple ? {
        nutrition:(await db.healthNutritionDaily.where('date').between(range.start,range.end,true,true).toArray()).map(({id: _id,...row}) => row),
      } : undefined
      return {schema_version:1, type:'nutrition_analysis', timezone:'Asia/Taipei',range,goals:Object.fromEntries(keys.map(key => [key,activeGoal(settings,key,referenceDate,referenceDate)])),goal_reference_date:referenceDate,daily,body,apple}
    })
    const summary = ['飲食與健康摘要',range.start + ' 至 ' + range.end,
      ...keys.filter(key => data.goals[key] != null).map(key => names[key] + '目前設定（' + data.goal_reference_date + '） ' + data.goals[key]),
      ...(data.daily ?? []).flatMap(d => ['\n' + d.date + ' · ' + d.status, d.goal ? '當日目標模式：' + d.goal.mode + ' · 生效日期：' + (d.goal.effective_from ?? '未知') : '當日目標：未知',
        ...keys.map(k => names[k] + ' ' + (d.totals[k] == null ? '—' : d.totals[k] + ' ' + displayUnit(k))
          + (d.goal?.targets?.[k] != null ? ' · 目標 ' + d.goal.targets[k] + ' ' + displayUnit(k) : '')),
        ...(d.goal?.added_sugar_g != null ? ['當日添加糖目標 ' + d.goal.added_sugar_g + ' 公克'] : []),
        ...d.entries.map(r => r.meal + '　' + r.food + (r.estimated ? '（估算）' : ''))]),
      ...([['身體數據',data.body],['Apple 健康營養',data.apple?.nutrition]] as const).flatMap(([title,rows]) => rows ? ['\n' + title,...rows.map(r =>
        Object.entries(r).filter(([,v]) => v != null).map(([k,v]) => k + ' ' + (typeof v === 'object' ? JSON.stringify(v) : String(v))).join('　'))] : []),
    ].join('\n')
    const table = chineseCsv([
      ...(data.daily ?? []).flatMap(d => [{kind:'每日總量',date:d.date,status:d.status,...d.totals,
        '目標模式':d.goal?.mode ?? '未知','目標生效日期':d.goal?.effective_from,
        ...Object.fromEntries(keys.map(key => [names[key] + '目標（' + displayUnit(key) + '）',d.goal?.targets?.[key]])),
        '添加糖目標（公克）':d.goal?.added_sugar_g},...d.entries.map(row => ({kind:'飲食',date:d.date,...row}))]),
      ...(data.body ?? []).map(row => ({kind:'身體數據',...row})),
      ...(data.apple?.nutrition ?? []).map(row => ({kind:'Apple 健康營養',...row})),
    ])
    setPreview({json:JSON.stringify(data,null,2),summary,table})
  })
  const [problem,setProblem] = useState('')
  const [promptOpen,setPromptOpen] = useState(false)
  return <Modal title="匯出供 AI 分析" page close={close} action={<GuideButton topic="trends" chapter={1}/>}>
    <div className="stack"><header className="food-page-heading"><h1>匯出供 AI 分析</h1></header>
      <section className="panel stack"><RangePicker range={range} change={r => {setRange(r);setPreview(undefined)}} forExport/>
      <div className="button-row">{(['food','body','apple'] as const).map((key,i) => <label className="check" key={key}><input type="checkbox" checked={types[key]} onChange={e => {setTypes({...types,[key]:e.target.checked});setPreview(undefined)}}/>{['飲食','身體數據','Apple 健康'][i]}</label>)}</div>
      <Notice>匯出內容由你自行保管或分享。照片不會包含在分析匯出中。分享前請檢查名稱、備註與健康資料。</Notice>
      <button className="button primary" disabled={make.busy || !Object.values(types).some(Boolean)} onClick={() => void make.submit()}>產生匯出預覽</button></section>
      <section className="panel stack">
        <div className="button-row"><button className="button" onClick={async () => {
          setProblem('')
          try {await clipboardWrite(analysisPrompt);notify('已複製分析提示詞')}
          catch {setPromptOpen(true);setProblem('無法複製到剪貼簿，請手動選取下方提示詞。')}
        }}><Copy size={17}/>複製分析提示詞</button>
          <button className="button" disabled={!preview} onClick={async () => {
            if (!preview) return
            setProblem('')
            try {await clipboardWrite(preview.json);notify('已複製 JSON')} catch (e) {setProblem(errorText(e))}
          }}>複製 JSON 資料</button></div>
        <details open={promptOpen} onToggle={event => setPromptOpen(event.currentTarget.open)}><summary>AI 飲食歷史分析提示詞</summary><pre className="preview-text">{analysisPrompt}</pre></details>
      </section>
      {preview && <>
        <Field label="JSON 預覽"><textarea className="code" readOnly rows={10} value={preview.json} onFocus={e => e.currentTarget.select()}/></Field>
        <details><summary>預覽易讀摘要</summary><pre className="preview-text">{preview.summary}</pre></details>
        <div className="button-row">
          <button className="button" onClick={() => download('ai-nutrition-analysis-' + today() + '.json',preview.json)}>下載 JSON</button>
          <button className="button" onClick={() => download('ai-nutrition-analysis-' + today() + '.txt',preview.summary,'text/plain')}>下載文字摘要</button>
          <button className="button" onClick={() => download('ai-nutrition-analysis-' + today() + '.csv',preview.table,'text/csv')}>下載 CSV</button>
        </div>
      </>}
      <Warning message={make.error || problem}/>
    </div>
  </Modal>
}

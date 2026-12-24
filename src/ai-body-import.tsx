import { useReloadDraft } from './reload-guard'
import { useState } from 'react'
import { AIImportInput,AIImportLayout } from './ai-import'
import { aiBodyPrompt,previewBodyImport,type BodyImportDraft } from './ai-body'
import { importAIBody } from './db'
import { bodyKeys,bodyLabels,fmt,validDate } from './domain'
import { JsonClearButton, Field,LocalDateField,NumberField,Notice,Warning,useSubmit,type Notify } from './ui'

export function AIBodyImport({close,notify}:{close:()=>void;notify:Notify}) {
  const [raw,setRaw] = useState('')
  const [rows,setRows] = useState<BodyImportDraft[]>([])
  useReloadDraft(raw.length > 0 || rows.length > 0)
  const missingDate = rows.some(row => !validDate.safeParse(row.date).success)
  const missingValue = rows.some(row => !bodyKeys.some(key => row[key] != null))
  const submit = useSubmit(async () => {
    const {added,updated,skipped} = await importAIBody(rows)
    notify(`身體數據：新增 ${added} 筆、更新 ${updated} 筆、略過 ${skipped} 筆`)
    close()
  })
  return <AIImportLayout topic="body" title="匯入 AI 身體數據" phase={rows.length ? submit.busy ? 2 : 1 : 0}
    close={() => {if (!submit.busy) close()}}>
    {rows.length === 0 ? <AIImportInput raw={raw} setRaw={setRaw} parse={previewBodyImport} accept={setRows} prompt={aiBodyPrompt}
      instruction="將指令與體脂計截圖、測量報告或文字傳給相容 AI。"/> : <form className="stack" onSubmit={submit.submit}>
      <div className="import-review between wrap"><h2>預覽 {fmt(rows.length,'count')} 筆測量</h2>
        <button type="button" className="button" disabled={submit.busy} onClick={() => setRows([])}>返回 JSON</button>
        <JsonClearButton disabled={submit.busy} onClick={() => {setRows([]);setRaw('')}}/>
      </div>
      {rows.map((row,index) => {
        const change = (patch:Partial<BodyImportDraft>) => setRows(previous => previous.map((item,i) => i === index ? {...item,...patch} : item))
        return <section className="panel stack import-item" key={index}>
          <header className="import-item-heading"><h3>第 {index + 1} 筆測量</h3>
            <p className="muted">{row.date ?? '日期待確認'} · {row.source || 'AI 身體數據'}</p>
          </header>
          <div className="form-grid health-dates">
            <LocalDateField label="測量日期" required value={row.date ?? ''} change={date => change({date:date || null})}/>
            <LocalDateField label="測量時間（可留空）" time value={row.time ?? ''} change={time => change({time:time || null})}/>
          </div>
          <Field label="資料來源"><input maxLength={160} value={row.source} onChange={event => change({source:event.target.value})}/></Field>
          <dl className="health-preview-counts">{bodyKeys.filter(key => row[key] != null).map(key =>
            <div key={key}><dt>{bodyLabels[key]}</dt><dd>{fmt(row[key],key)}</dd></div>)}</dl>
          <details className="food-disclosure"><summary>編輯測量數值</summary><div className="form-grid">
            {bodyKeys.map(key => <NumberField key={key} label={bodyLabels[key]} value={row[key]} change={value => change({[key]:value})}/>)}
          </div></details>
        </section>
      })}
      {missingDate && <Notice>請先選擇日期待確認的測量日期。</Notice>}
      {missingValue && <Notice>每筆至少需要一項測量數值。</Notice>}
      <Warning message={submit.error}/>
      <div className="import-save"><button className="button primary food-full-action" disabled={submit.busy || missingDate || missingValue}>確認匯入 {fmt(rows.length,'count')} 筆測量</button></div>
    </form>}
  </AIImportLayout>
}

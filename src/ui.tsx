import { useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardPaste, FileJson, ImagePlus, X } from 'lucide-react'
import { db, photoBlob } from './db'
import { errorText, keys, names, num, recent, shift, today, displayUnit, technicalDetails, type Nutrition, type Range } from './domain'
import { clipboardRead, compress, readFile } from './files'

export const dateLabel = (s: string) => s.replaceAll('-', '/')
export type Notify = (message: string) => void
export function Modal({title, close, children, editor, submitId, saving}: {title: string, close: () => void, children: ReactNode, editor?:boolean, submitId?:string, saving?:boolean}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className={editor ? "dialog editor-dialog" : "dialog"} onCancel={e => { e.preventDefault(); close() }} aria-label={title}>
    <header className="dialog-header">{editor && <button type="button" className="button plain" onClick={close}>取消</button>}<h2>{title}</h2>{editor ? <button type="submit" form={submitId} disabled={saving} className="button plain" aria-label="儲存飲食">{saving ? "儲存中" : "儲存"}</button> : <button type="button" aria-label="關閉" className="icon-button" onClick={close}><X size={21}/></button>}</header>
    <div className="dialog-content">{children}</div>
  </dialog>
}
export function Field({label, children}: {label:string, children:ReactNode}) {
  return <label className="field"><span>{label}</span>{children}</label>
}
export function NumberField({label, value, change, positive = false}: {label:string, value:number | null | undefined, change:(n:number|null)=>void, positive?:boolean}) {
  return <Field label={label}><input type="number" inputMode="decimal" step="any" min={positive ? '0.000001' : '0'} placeholder="未填寫" value={value ?? ''} onChange={e => change(num(e.target.value))}/></Field>
}
export function NutrientFields({value, change}: {value: Nutrition, change:(v:Partial<Nutrition>)=>void}) {
  return <div className="nutrient-inputs">{keys.map(key => <NumberField key={key} label={names[key] + '（' + displayUnit(key) + '）'} value={value[key]} change={n => change({[key]: n})}/>)}</div>
}
export function Empty({icon, title, children}: {icon:ReactNode, title:string, children?:ReactNode}) {
  return <div className="empty"><div className="empty-icon">{icon}</div><strong>{title}</strong>{children && <div className="muted">{children}</div>}</div>
}
export function Notice({children}: {children:ReactNode}) { return <p className="notice">{children}</p> }
export function DateSwitch({date, change, centered = false}: {date:string, change:(s:string)=>void, centered?:boolean}) {
  return <div className={centered ? "date-switch date-centered" : "date-switch"}>
    <button type="button" className="icon-button" aria-label="前一天" onClick={() => change(shift(date, -1))}><ChevronLeft size={19}/></button>
    <label className="date-picker"><CalendarDays size={16}/><span>{centered ? <>{date === today() ? "今天，" : date === shift(today(),-1) ? "昨天，" : ""}{Number(date.slice(5,7))}月{Number(date.slice(8))}日<small>{new Intl.DateTimeFormat("zh-TW",{weekday:"long",timeZone:"Asia/Taipei"}).format(new Date(date+"T12:00:00+08:00"))}</small></> : dateLabel(date)}</span><input type="date" aria-label="選擇日期" value={date} onClick={e => {try { e.currentTarget.showPicker?.() } catch { /* native fallback */ }}} onChange={e => e.target.value && change(e.target.value)}/></label>
    <button type="button" className="icon-button" aria-label="後一天" onClick={() => change(shift(date, 1))}><ChevronRight size={19}/></button>
    {date !== today() && <button type="button" className="button compact" onClick={() => change(today())}>今天</button>}
  </div>
}
export type RangePreset = 7 | 30 | 90 | 'custom'
export function RangePicker({range, change, forExport = false, selection}: {
  range:Range, change:(r:Range)=>void, forExport?:boolean,
  selection?:{preset:RangePreset, today:string, change:(preset:RangePreset)=>void},
}) {
  const endDate = selection?.today ?? today()
  const presets = forExport ? [['今日', 1, endDate], ['昨日', 1, shift(endDate, -1)], ['最近 7 天', 7, endDate], ['最近 30 天', 30, endDate]] as const
    : [['最近 7 天', 7, endDate], ['最近 30 天', 30, endDate], ['最近 90 天', 90, endDate]] as const
  return <div className={selection ? 'range-picker trend-range' : 'range-picker'}>
    <div className="segments">{presets.map(([label, n, end]) => {
      const preset = recent(n, end)
      return <button type="button" key={label} aria-pressed={selection ? selection.preset === n : preset.start === range.start && preset.end === range.end} onClick={() => {
        if (selection && n !== 1) selection.change(n)
        else change(preset)
      }}>{label}</button>
    })}{selection && <button type="button" aria-pressed={selection.preset === 'custom'} onClick={() => selection.change('custom')}>自訂範圍</button>}</div>
    {(!selection || selection.preset === 'custom') && <div className="form-grid">
      <Field label="開始日期"><input type="date" value={range.start} onChange={e => change({...range, start:e.target.value || (selection ? '' : range.start)})}/></Field>
      <Field label="結束日期"><input type="date" value={range.end} onChange={e => change({...range, end:e.target.value || (selection ? '' : range.end)})}/></Field>
    </div>}
  </div>
}
export function JsonInput({value, change, error, run}: {value:string, change:(s:string)=>void, error:Notify, run?:()=>void}) {
  return <>
    <div className="button-row">
      <button type="button" className="button" onClick={async () => {try { change(await clipboardRead()) } catch (e) { error(errorText(e)) }}}><ClipboardPaste size={16}/>讀取剪貼簿</button>
      <label className="button file-control"><FileJson size={16}/>選擇 JSON 檔案<input aria-label="選擇 JSON 檔案" type="file" accept=".json,application/json" onChange={async e => {
        const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''
        if (file) try { change(await readFile(file)) } catch (e) { error(errorText(e)) }
      }}/></label>
    </div>
    <Field label="貼上 JSON"><textarea rows={8} spellCheck={false} className="code" value={value} onChange={e => change(e.target.value)} placeholder="{ … }"/></Field>
    {run && <button type="button" className="button primary" onClick={run}>預覽匯入</button>}
  </>
}
export function Warning({message}: {message:string}) { return message ? <p role="alert" className="warning">{message}{technicalDetails(message) && <span className="warning-details"><button type="button" className="button plain" onClick={e => {const detail=e.currentTarget.nextElementSibling;if (detail instanceof HTMLElement) detail.hidden = !detail.hidden}}>技術詳細資訊</button><code hidden>{technicalDetails(message)}</code></span>}</p> : null }
export function useSubmit(onSubmit: () => Promise<void>) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try { await onSubmit() } catch (e) { setError(errorText(e)) } finally { lock.current = false; setBusy(false) }
  }
  return {error, busy, submit}
}
export function PhotoField({photoId, blob, change, processing}: {
  photoId:string|null, blob?:Blob, change:(b?:Blob, clear?:boolean)=>void, processing:(busy:boolean)=>void,
}) {
  const existing = useLiveQuery(() => photoId ? db.photos.get(photoId) : undefined, [photoId])
  const [url, setUrl] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const image = blob ?? (existing && photoBlob(existing))
    const url = image ? URL.createObjectURL(image) : ''
    setUrl(url)
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [blob, existing])
  const load = async (file?:File) => {
    if (!file) return
    setProblem('')
    setBusy(true)
    processing(true)
    try { change(await compress(file)) } catch (e) { setProblem(errorText(e)) } finally { setBusy(false);processing(false) }
  }
  return <div className="stack photo-field">
    {url && <img className="photo-preview" src={url} alt="本機照片預覽"/>}
    <div className="button-row">
      <label className="button file-control"><ImagePlus size={17}/>相簿<input type="file" disabled={busy} aria-label="相簿" accept="image/*" onChange={e => void load(e.target.files?.[0])}/></label>
      {(photoId || blob) && <button type="button" className="button" disabled={busy} onClick={() => change(undefined, true)}>移除照片</button>}
    </div>
    {busy && <span className="muted" role="status">正在壓縮照片</span>}
    <Warning message={problem}/>
  </div>
}

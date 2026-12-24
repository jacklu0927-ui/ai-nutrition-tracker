import { useEffect, useRef, useState, useId, type ReactNode, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardPaste, FileJson, ImagePlus, Trash2, X } from 'lucide-react'
import { beginReloadOperation } from './reload-guard'
import { db, photoBlob } from './db'
import { errorText, keys, names, num, recent, shift, today, displayUnit, nutrientColor, technicalDetails, type Nutrition, type Range } from './domain'
import { clipboardRead, compress, readFile } from './files'

export const dateLabel = (s: string) => s.replaceAll('-', '/')
export type Notify = (message: string) => void
export function Modal({title, close, children, editor, submitId, saving, sheet, page, action, pageChrome = true, saveLabel = '儲存飲食'}: {
  title:string, close:()=>void, children:ReactNode, editor?:boolean, submitId?:string, saving?:boolean, sheet?:boolean, page?:boolean, action?:ReactNode, pageChrome?:boolean, saveLabel?:string,
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    if (!dialog) return
    dialog.showModal()
    const viewport = window.visualViewport
    const fitViewport = () => {
      if (!viewport || viewport.scale !== 1 || !matchMedia('(max-width: 600px)').matches) {
        dialog.style.removeProperty('--visible-height')
        dialog.style.removeProperty('--keyboard-offset')
        dialog.style.removeProperty('--viewport-top')
        return
      }
      dialog.style.setProperty('--visible-height', viewport.height + 'px')
      dialog.style.setProperty('--keyboard-offset', Math.max(0,window.innerHeight - viewport.height - viewport.offsetTop) + 'px')
      dialog.style.setProperty('--viewport-top', viewport.offsetTop + 'px')
    }
    fitViewport()
    viewport?.addEventListener('resize',fitViewport)
    viewport?.addEventListener('scroll',fitViewport)
    return () => {
      viewport?.removeEventListener('resize',fitViewport)
      viewport?.removeEventListener('scroll',fitViewport)
      dialog.close()
      const remaining = document.querySelector('dialog[open]')
      if (opener instanceof HTMLElement && opener.isConnected && (!remaining || remaining.contains(opener))) opener.focus({preventScroll:true})
    }
  }, [])
  const dismiss = () => {
    const dialog = ref.current
    if (!dialog || !sheet || !matchMedia('(max-width: 600px) and (prefers-reduced-motion: no-preference)').matches) {close();return}
    if (dialog.dataset.closing) return
    dialog.dataset.closing = 'true'
    const animation = dialog.animate([{transform:'translateY(0)'},{transform:'translateY(100%)'}],{duration:180,easing:'ease-in',fill:'forwards'})
    void animation.finished.then(close,() => {})
  }
  if (page) return <dialog ref={ref} className={pageChrome ? "dialog food-page" : "dialog food-page onboarding-dialog"} onCancel={e => {e.preventDefault();close()}} aria-label={title}>
    {pageChrome && <header className="food-page-bar"><div className="food-page-bar-inner" data-editor-actions={editor && !!action || undefined}>
      <button type="button" aria-label={editor ? undefined : '關閉'} className="button plain" onClick={close}><ChevronLeft size={19}/>{editor ? '取消' : '返回'}</button>
      {editor && <span>{title}</span>}
      {editor ? <>{action}<button type="submit" form={submitId} disabled={saving} className="button primary" aria-label={saveLabel}>{saving ? '儲存中' : '儲存'}</button></> : action}
    </div></header>}
    <div className="food-page-content">{children}</div>
  </dialog>
  return <dialog ref={ref} className={editor ? "dialog editor-dialog" : sheet ? "dialog choice-sheet" : "dialog"} onCancel={e => { e.preventDefault(); dismiss() }} aria-label={title}>
    <header className="dialog-header">{editor && <button type="button" className="button plain" onClick={close}>取消</button>}<h2>{title}</h2>{editor ? <button type="submit" form={submitId} disabled={saving} className="button plain" aria-label="儲存飲食">{saving ? "儲存中" : "儲存"}</button> : <button type="button" aria-label="關閉" className="icon-button" onClick={dismiss}><X size={21}/></button>}</header>
    <div className="dialog-content">{children}</div>
  </dialog>
}
type Confirmation = {title:string, message:string, accept:string, danger?:boolean}
export function useConfirmation() {
  const [request,setRequest] = useState<Confirmation>()
  const response = useRef<(accepted:boolean)=>void>(undefined)
  useEffect(() => () => { response.current?.(false) },[])
  const confirm = (next:Confirmation) => new Promise<boolean>(resolve => {
    response.current?.(false)
    response.current = resolve
    setRequest(next)
  })
  const finish = (accepted:boolean) => {
    const resolve = response.current
    response.current = undefined
    setRequest(undefined)
    resolve?.(accepted)
  }
  const confirmation = request && <Modal title={request.title} close={() => finish(false)} sheet>
    <div className="stack food-confirmation"><p>{request.message}</p>
      <div className="button-row"><button type="button" className="button" autoFocus onClick={() => finish(false)}>取消</button>
        <button type="button" className={request.danger ? 'button danger confirm-danger' : 'button primary'} onClick={() => finish(true)}>{request.accept}</button></div>
    </div>
  </Modal>
  return {confirm,confirmation}
}
export function Field({label, children}: {label:string, children:ReactNode}) {
  return <label className="field"><span>{label}</span>{children}</label>
}
export function LocalDateField({label,value,change,time,required}: {label:string,value:string,change:(value:string)=>void,time?:boolean,required?:boolean}) {
  return <Field label={label}><span className="food-date-input">
    <span aria-hidden="true">{value ? value.replaceAll('-','/') : time ? '選擇時間' : '選擇日期'}</span>
    <input type={time ? 'time' : 'date'} value={value} required={required} aria-label={label}
      onClick={e => {try {e.currentTarget.showPicker?.()} catch { /* native picker */ }}}
      onChange={e => change(e.target.value)}/>
  </span></Field>
}
export function Toggle({label,caption,checked,change}: {label:string,caption?:string,checked:boolean,change:(checked:boolean)=>void}) {
  return <label className="setting-toggle"><span>{caption ?? label}</span><input type="checkbox" role="switch" aria-label={label}
    checked={checked} onChange={event => change(event.target.checked)}/><span className="setting-toggle-track" aria-hidden="true"/></label>
}
export function NumberField({label, value, change, positive = false,placeholder = "未填寫"}: {label:string, value:number | null | undefined, change:(n:number|null)=>void, positive?:boolean,placeholder?:string}) {
  return <Field label={label}><input type="number" inputMode="decimal" step="any" min={positive ? '0.000001' : '0'} placeholder={placeholder} value={value ?? ''} onChange={e => change(num(e.target.value))}/></Field>
}
export function NutrientFields({value, change, fields = keys}: {value: Nutrition, change:(v:Partial<Nutrition>)=>void, fields?:readonly (typeof keys[number])[]}) {
  return <div className="nutrient-inputs">{fields.map(key => <div className="nutrient-field" key={key} style={{borderInlineStartColor:nutrientColor(key)}}>
    <NumberField label={names[key] + '（' + displayUnit(key) + '）'} value={value[key]} change={n => change({[key]: n})}/>
  </div>)}</div>
}
export function Empty({icon, title, children, onClick}: {icon:ReactNode, title:string, children?:ReactNode, onClick?:()=>void}) {
  if (onClick) return <button type="button" className="empty empty-action" onClick={onClick} aria-label={title + '，手動新增飲食'}><span className="empty-icon" aria-hidden="true">{icon}</span><strong>{title}</strong></button>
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
      {selection ? <>
        <LocalDateField label="開始日期" value={range.start} change={start => change({...range,start})}/>
        <LocalDateField label="結束日期" value={range.end} change={end => change({...range,end})}/>
      </> : <>
        <Field label="開始日期"><input type="date" value={range.start} onChange={e => change({...range,start:e.target.value || range.start})}/></Field>
        <Field label="結束日期"><input type="date" value={range.end} onChange={e => change({...range,end:e.target.value || range.end})}/></Field>
      </>}
    </div>}
  </div>
}
export function JsonClearButton({disabled, onClick}: {disabled?:boolean;onClick:()=>void}) {
  return <button type="button" className="button json-clear" disabled={disabled} onClick={onClick}>
    <Trash2 size={17} aria-hidden="true"/>清空
  </button>
}
export function JsonInput({value, change, error, run, placeholder, clear, hasIssue = false}: {value:string, change:(s:string)=>void, error:Notify, run?:()=>void, placeholder?:string, clear?:()=>void, hasIssue?:boolean}) {
  const id = useId()
  const generation = useRef(0)
  useEffect(() => () => {generation.current++},[])
  const reset = () => {generation.current++; if (clear) clear(); else change('')}
  return <>
    <div className="button-row">
      <button type="button" className="button primary json-read" onClick={async () => {
        const token = ++generation.current
        try {const text = await clipboardRead(); if (token === generation.current) change(text)}
        catch (e) {if (token === generation.current) error(errorText(e))}
      }}><ClipboardPaste size={16}/>讀取剪貼簿</button>
      <label className="button file-control"><FileJson size={16}/>選擇 JSON 檔案<input aria-label="選擇 JSON 檔案" type="file" accept=".json,application/json" onChange={async e => {
        const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''
        if (!file) return
        const token = ++generation.current
        try {const text = await readFile(file); if (token === generation.current) change(text)}
        catch (e) {if (token === generation.current) error(errorText(e))}
      }}/></label>
    </div>
    <div className="json-field">
      <div className="json-field-heading"><label htmlFor={id}>貼上 JSON</label>
        <JsonClearButton disabled={!value && !hasIssue} onClick={reset}/>
      </div>
      <textarea id={id} rows={8} spellCheck={false} className="code" value={value} onChange={e => {generation.current++;change(e.target.value)}} placeholder={placeholder ?? '{ … }'}/>
    </div>
    {run && <button type="button" className="button primary" disabled={placeholder != null && !value.trim()} onClick={run}>預覽匯入</button>}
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
    const done = beginReloadOperation()
    setBusy(true)
    setError('')
    try { await onSubmit() } catch (e) { setError(errorText(e)) } finally { done(); lock.current = false; setBusy(false) }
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
    const done = beginReloadOperation()
    try { change(await compress(file)) } catch (e) { setProblem(errorText(e)) } finally { done();setBusy(false);processing(false) }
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

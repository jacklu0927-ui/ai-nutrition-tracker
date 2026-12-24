import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { GuideButton } from './guide'
import type { GuideTopic } from './guide-content'
import { errorText } from './domain'
import { clipboardWrite } from './files'
import { Field, JsonInput, Modal, Warning } from './ui'

export function AIImportLayout({title,phase,close,children,topic}:{title:string;phase:number;close:()=>void;children:ReactNode;topic:GuideTopic}) {
  return <Modal title={title} page close={close}>
    <div className="stack food-import ai-import">
      <header className="analysis-heading"><div className="between wrap"><h1>{title}</h1><GuideButton topic={topic}/></div></header>
      <ol className="import-steps" aria-label="匯入進度">{['準備資料','確認內容','完成儲存'].map((step,index) =>
        <li key={step} data-done={index < phase || undefined} aria-current={phase === index ? 'step' : undefined}>{step}</li>)}</ol>
      {children}
    </div>
  </Modal>
}

export function AIImportInput<T>({raw,setRaw,parse,accept,prompt,instruction}:{
  raw:string;setRaw:(value:string)=>void;parse:(raw:string)=>T;accept:(parsed:T)=>void;prompt:()=>string;instruction:string
}) {
  const [promptText,setPromptText] = useState(prompt)
  const [pending,setPending] = useState(false)
  const [problem,setProblem] = useState('')
  const [copyStatus,setCopyStatus] = useState<'success'|'failure'>()
  const validate = () => {
    setPending(false)
    setProblem('')
    if (!raw.trim()) return
    try {accept(parse(raw))} catch (error) {setProblem(errorText(error))}
  }
  const validatePending = useEffectEvent(validate)
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => validatePending(),350)
    return () => window.clearTimeout(timer)
  },[pending,raw])
  return <>
    <section className="panel stack import-input">
      <h2>貼上分析結果</h2>
      <JsonInput hasIssue={!!problem || pending} clear={() => {setPending(false);setRaw('');setProblem('')}} value={raw} change={value => {setRaw(value);setProblem('');setPending(true)}} error={setProblem}
        run={validate} placeholder="在此貼上 AI 產生的 JSON"/>
      {pending && <small role="status">正在驗證資料</small>}
      <Warning message={problem}/>
    </section>
    <details className="panel ai-import-prompt"><summary>取得 AI 指令</summary><div className="stack">
      <p>{instruction}</p>
      <button className="button" type="button" onClick={async () => {
        const content = prompt()
        setPromptText(content)
        try {await clipboardWrite(content);setCopyStatus('success')} catch {setCopyStatus('failure')}
      }}>複製 AI 指令</button>
      <small className="muted">複製將覆蓋目前剪貼簿內容</small>
      {copyStatus === 'success' && <small role="status">已複製 AI 指令</small>}
      {copyStatus === 'failure' && <Warning message="剪貼簿暫不可用。請展開完整指令，手動選取及複製。"/>}
      <details className="food-disclosure"><summary>查看完整指令</summary>
        <Field label="可手動複製的提示詞"><textarea className="code" readOnly value={promptText} rows={8}/></Field>
      </details>
    </div></details>
  </>
}

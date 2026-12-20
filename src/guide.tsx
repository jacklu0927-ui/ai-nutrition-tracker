import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react'
import {BookOpen,ChevronRight,CircleHelp,ClipboardList,Database,HeartPulse,Leaf,Search,Settings,ShieldCheck,Smartphone,Star,TrendingUp} from 'lucide-react'
import {guideTopics,type GuideTopic} from './guide-content'
import {Field,Modal} from './ui'
import shortcutReference from '../IOS_SHORTCUTS_SETUP.md?raw'

const topicIcons = {start:Leaf,food:ClipboardList,library:Star,goals:Settings,body:HeartPulse,apple:ShieldCheck,trends:TrendingUp,offline:Smartphone,backup:Database,faq:CircleHelp}

type GuideRequest = {topic?:GuideTopic; chapter?:number; install?:()=>void}
const GuideContext = createContext<(request?:GuideRequest)=>void>(() => {})
export const useGuide = () => useContext(GuideContext)

export function GuideButton({topic,chapter,label='使用說明'}:{topic:GuideTopic;chapter?:number;label?:string}) {
  const open = useGuide()
  return <button type="button" className="button guide-help" onClick={() => open({topic,chapter})}>
    <CircleHelp size={17} aria-hidden="true"/>{label}
  </button>
}

export function GuideProvider({children,restart}:{children:ReactNode;restart:()=>void}) {
  const [request,setRequest] = useState<GuideRequest>()
  return <GuideContext.Provider value={(next = {}) => setRequest(next)}>
    {children}
    {request && <Guide request={request} close={() => setRequest(undefined)} restart={() => {setRequest(undefined);restart()}}/>}
  </GuideContext.Provider>
}

function Guide({request,close,restart}:{request:GuideRequest;close:()=>void;restart:()=>void}) {
  const [query,setQuery] = useState('')
  const [location,setLocation] = useState(request.topic ? {topic:request.topic,chapter:request.chapter ?? 0} : undefined)
  const current = guideTopics.findIndex(item => item.id === location?.topic)
  const active = guideTopics[current]
  const previous = guideTopics[current-1]
  const next = guideTopics[current+1]
  const chapter = location ? location.chapter : 0
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.closest('dialog')?.scrollTo(0,0)
    heading.current?.focus({preventScroll:true})
  },[location])
  const matches = (value:string) => value.toLocaleLowerCase('zh-TW').includes(query.trim().toLocaleLowerCase('zh-TW'))
  const result = guideTopics.flatMap(topic => {
    if (!query.trim() || matches(topic.title + ' ' + topic.summary)) return [{topic,chapter:0,title:topic.title,caption:topic.summary}]
    return topic.chapters.flatMap((item,index) => matches(item.title + ' ' + item.steps.join(' '))
      ? [{topic,chapter:index,title:topic.title + ' · ' + item.title,caption:topic.summary}] : [])
  })
  const TopicIcon = active ? topicIcons[active.id] : BookOpen
  return <Modal title="使用教學" page close={close}>
    <div className="stack guide-content">
      <header className="guide-heading"><span className="guide-heading-mark"><TopicIcon size={22} aria-hidden="true"/></span>
        <h1 ref={heading} tabIndex={-1}>{active?.title ?? '使用教學'}</h1>
        {active && <p>{active.summary}</p>}
      </header>
      {!active ? <>
        <div className="guide-search"><Search size={18} aria-hidden="true"/><Field label="搜尋教學"><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="例如：還原、餐點或 Apple 健康"/></Field></div>
        <div className="guide-index" aria-label="教學分類目錄">
          {result.length ? result.map(({topic,chapter,title,caption}) => {const Icon = topicIcons[topic.id];return <button type="button" className="setting-row" key={topic.id+'-'+chapter}
            onClick={() => setLocation({topic:topic.id,chapter})}><span className="guide-topic-mark"><Icon size={19} aria-hidden="true"/></span><span><strong>{title}</strong><small>{caption}</small></span><ChevronRight size={18}/></button>})
            : <p role="status">找不到相符的教學。</p>}
        </div>
        <button type="button" className="button" onClick={restart}>重新執行個人化引導</button>
      </> : <>
        <button type="button" className="button guide-catalog-link" onClick={() => setLocation(undefined)}>返回目錄</button>
        {active.chapters.map((item,index) => <details className="panel guide-chapter" key={active.id+'-'+chapter+'-'+index} open={index === chapter}>
          <summary>{item.title}</summary><ol>{item.steps.map(step => <li key={step}>{step}</li>)}</ol>
        </details>)}
        {active.id === 'apple' && <details className="panel guide-chapter"><summary>手動建立捷徑的完整欄位與步驟</summary><pre className="guide-reference">{shortcutReference}</pre></details>}
        {active.id === 'offline' && request.install && <button type="button" className="button primary" onClick={request.install}>安裝 App</button>}
        <div className="guide-pager">
          <button type="button" className="button" disabled={!previous} onClick={() => setLocation({topic:previous.id,chapter:0})}>{previous ? '上一章：' + previous.title : '上一章'}</button>
          <button type="button" className="button" disabled={!next} onClick={() => setLocation({topic:next.id,chapter:0})}>{next ? '下一章：' + next.title : '下一章'}</button>
        </div>
      </>}
    </div>
  </Modal>
}

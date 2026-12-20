import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Activity, ArrowDownToLine, ChartNoAxesCombined, CheckCircle2, CircleHelp, HeartPulse, House, Plus, Settings, ShieldCheck, Utensils, X } from 'lucide-react'
import { db } from './db'
import Dexie from 'dexie'
import { GuideProvider,useGuide } from './guide'
import { Onboarding } from './onboarding'
import { loadOnboarding,startOnboarding,storeOnboarding,type OnboardingDraft } from './onboarding-model'
import { defaults, newFood, states, today, type Food } from './domain'
import { duplicateFood, FoodDetails, FoodEditor, FoodImport, FoodLibrary } from './food'
import { Dashboard, History } from './overview'
import { NutritionDetail } from './nutrition-view'
import { reloadStatus, reloadPage, activateWaitingWorker } from './reload-guard'
import { Modal, useConfirmation } from './ui'
import './styles.css'
import './food-ui.css'
import './analysis-ui.css'
import './settings-ui.css'
import './guide.css'

const Trends = lazy(async () => ({default:(await import('./trends')).Trends}))
const BodyImport = lazy(async () => ({default:(await import('./ai-body-import')).AIBodyImport}))
const Health = lazy(async () => ({default:(await import('./health')).Health}))
const SettingsPage = lazy(async () => ({default:(await import('./settings')).SettingsPage}))
const MealDetails = lazy(async () => ({default:(await import('./meals')).MealDetails}))

const pages = [
  {key:'home', label:'首頁', icon:House}, {key:'history', label:'飲食紀錄', icon:Utensils},
  {key:'trends', label:'趨勢分析', icon:ChartNoAxesCombined}, {key:'health', label:'健康數據', icon:HeartPulse},
  {key:'settings', label:'設定', icon:Settings},
] as const
function currentPage() {
  const key = location.hash.slice(1).split('/')[0]
  return pages.some(page => page.key === key) ? key : 'home'
}
type Overlay = {kind:'editor', food:Food, persisted?:boolean,returnMeal?:string}|{kind:'details',food:Food,returnMeal?:string}|
  {kind:'library', date:string, initial?:Food}|{kind:'import'}|{kind:'body-import'}|{kind:'meal',id:string}
function App() {
  const [page,setPage] = useState(currentPage)
  const [route,setRoute] = useState(() => location.hash)
  const nutritionReturn = useRef<{hash:string,scroll:number} | undefined>(undefined)
  const nutritionPage = route === '#home/nutrition'
  const [date,setDate] = useState(today)
  const [calendarToday,setCalendarToday] = useState(today)
  const [overlay,setOverlay] = useState<Overlay>()
  const [message,setMessage] = useState('')
  const [backupDismissed,setBackupDismissed] = useState(false)
  const [install,setInstall] = useState<Event & {prompt:()=>Promise<void>} | null>(null)
  const openGuide = useGuide()
  const installFromGuide = () => openGuide({topic:'offline',install:install ? () => {void install.prompt();setInstall(null)} : undefined})
  const settings = useLiveQuery(() => db.userSettings.get('settings'),[]) ?? defaults
  const foods = useLiveQuery(() => db.foodEntries.toArray(),[],[])
  const mealFoods = overlay?.kind === 'meal' ? foods.filter(food => food.mealGroup?.id === overlay.id) : []
  const pendingHealthWrite = foods.filter(food => food.exportState === states[2]).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  const { needRefresh:[needRefresh,setNeedRefresh], offlineReady:[offlineReady,setOfflineReady] } = useRegisterSW({
    // A controlling worker can also come from another tab. Only the confirmed App action reloads.
    onNeedReload: () => {},
  })
  const [updating,setUpdating] = useState(false)
  const reloadInProgress = useRef(false)
  const {confirm,confirmation} = useConfirmation()
  async function requestReload(update:boolean) {
    if (reloadInProgress.current) return
    const busyMessage = '資料處理中，請完成後再試。'
    if (reloadStatus() === 'busy') {setMessage(busyMessage);return}
    reloadInProgress.current = true
    const dirty = reloadStatus() === 'dirty'
    let reloading = false
    try {
      if (dirty || !update) {
        const accepted = await confirm(dirty ? {
          title:'尚有未儲存的內容',
          message:update ? '更新可能遺失尚未儲存的內容，建議先返回並儲存。' : '重新整理可能遺失尚未儲存的內容，建議先返回並儲存。',
          accept:update ? '仍要更新' : '仍要重新整理',
        } : {
          title:'重新整理 App？',message:'重新載入 App，已儲存的飲食紀錄、健康數據及設定不會被刪除。',accept:'重新整理',
        })
        if (!accepted) return
      }
      const status = reloadStatus()
      if (status === 'busy') {setMessage(busyMessage);return}
      if (status === 'dirty' && !dirty) {setMessage('有新的未儲存內容，請重新確認。');return}
      setUpdating(true)
      if (update) await activateWaitingWorker(navigator.serviceWorker)
      reloadPage()
      reloading = true
    } catch {
      setMessage(update ? '更新尚未套用，請重新開啟 App 後再試。' : '無法重新整理，請再試一次。')
    } finally {
      if (!reloading) {reloadInProgress.current = false;setUpdating(false)}
    }
  }
  const backupDue = settings.backupAt ? Date.now() - Date.parse(settings.backupAt) >= settings.backupDays * 86400000 : foods.length > 0
  const close = () => setOverlay(undefined)
  const openMeal = (id:string) => setOverlay({kind:'meal',id})
  const returnFromFood = (id?:string) => id && foods.some(food => food.mealGroup?.id === id) ? openMeal(id) : close()
  const addOnDate = (day:string) => setOverlay({kind:'editor',food:newFood(day,'')})
  const add = () => addOnDate(date)
  const open = (food:Food) => setOverlay({kind:'details',food})
  const ingest = () => setOverlay({kind:'import'})
  const openLibrary = (day:string) => setOverlay({kind:'library',date:day})
  const library = () => openLibrary(date)
  useEffect(() => {
    const redirectLegacyPrompt = () => {
      if (location.hash !== '#settings/prompts') return
      history.replaceState(history.state,'','#trends/export')
      setPage('trends');setRoute(location.hash);setOverlay(undefined)
    }
    const hash = (event:HashChangeEvent) => {
      updateDate()
      if (!window.dispatchEvent(new CustomEvent('before-app-route',{detail:event,cancelable:true}))) return
      if (location.hash === '#settings/prompts') {redirectLegacyPrompt();return}
      setPage(currentPage());setRoute(location.hash);setOverlay(undefined)
      const returnTo = nutritionReturn.current
      if (new URL(event.oldURL).hash === '#home/nutrition' && returnTo?.hash === location.hash) {
        requestAnimationFrame(() => {
          window.scrollTo(0,returnTo.scroll)
          document.querySelector<HTMLElement>('.nutrition-actions button:last-child')?.focus({preventScroll:true})
        })
      } else window.scrollTo(0,0)
    }
    const prompt = (event:Event) => {event.preventDefault();setInstall(event as typeof install)}
    const installed = () => setInstall(null)
    let knownToday = today()
    const updateDate = () => {
      const next = today()
      if (next !== knownToday) {
        const previous = knownToday
        knownToday = next
        setCalendarToday(next)
        setDate(value => value === previous ? next : value)
      }
    }
    const timer = window.setInterval(updateDate,30000)
    redirectLegacyPrompt()
    window.addEventListener('hashchange',hash)
    window.addEventListener('beforeinstallprompt',prompt)
    window.addEventListener('appinstalled',installed)
    document.addEventListener('visibilitychange',updateDate)
    window.addEventListener('pageshow',updateDate)
    window.addEventListener('focus',updateDate)
    return () => {
      window.clearInterval(timer);window.removeEventListener('hashchange',hash)
      window.removeEventListener('beforeinstallprompt',prompt);window.removeEventListener('appinstalled',installed)
      document.removeEventListener('visibilitychange',updateDate)
      window.removeEventListener('pageshow',updateDate)
      window.removeEventListener('focus',updateDate)
    }
  },[])
  useEffect(() => {
    const root = document.documentElement
    const system = matchMedia('(prefers-color-scheme: dark)')
    const theme = () => {
      root.dataset.theme = settings.theme
      root.dataset.palette = settings.theme === 'system' ? (system.matches ? 'dark' : 'light') : settings.theme
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content',getComputedStyle(root).getPropertyValue('--bg').trim())
    }
    theme()
    system.addEventListener('change',theme)
    return () => system.removeEventListener('change',theme)
  },[settings.theme])
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''),3800)
    return () => window.clearTimeout(timer)
  },[message])
  const navigate = (key:string) => {location.hash = key}
  const openNutrition = () => {
    nutritionReturn.current = {hash:location.hash,scroll:window.scrollY}
    navigate('home/nutrition')
    history.replaceState({...history.state,fromNutritionDashboard:true},'')
  }
  const backFromNutrition = () => {
    if (history.state?.fromNutritionDashboard) history.back()
    else location.replace('#home')
  }
  const nav = <>{pages.map(({key,label,icon:Icon}) => <a key={key} href={'#'+key} aria-current={page === key ? 'page' : undefined}><Icon size={21}/><span>{label}</span></a>)}</>
  return <><div className="app-shell" inert={updating}>
    <aside className="sidebar">
      <a href="#home" className="brand"><span className="brand-icon"><Activity size={23}/></span><span><strong>AI 飲食管理</strong><small>AI Nutrition Tracker</small></span></a>
      <nav className="desktop-nav" aria-label="主要導覽">{nav}</nav>
      <div className="sidebar-foot">
        {install && <button className="button" onClick={() => {void install.prompt();setInstall(null)}}><ArrowDownToLine size={17}/>安裝 App</button>}
        <button className="help-link" onClick={installFromGuide}><CircleHelp size={17}/>安裝與使用</button>
        <div className="private-status"><ShieldCheck size={17}/><span>僅儲存在此裝置</span></div>
      </div>
    </aside>
    <div className="mobile-brand"><a href="#home" className="brand"><span className="brand-icon"><Activity size={19}/></span><strong>AI 飲食管理</strong></a><button className="icon-button" aria-label="安裝與使用" onClick={installFromGuide}><CircleHelp size={20}/></button></div>
    <main id="main">
      {pendingHealthWrite && !overlay && <div className="update-banner"><span>{pendingHealthWrite.food} · 等待確認 Apple 健康寫入結果</span><button className="button" onClick={() => setOverlay({kind:'details',food:pendingHealthWrite})}>確認寫入結果</button></div>}
      {needRefresh && <div className="update-banner"><span>有新版本可使用。儲存目前的編輯後再更新。</span><button className="button primary" disabled={updating} onClick={() => void requestReload(true)}>{updating ? '正在更新' : '更新並重新載入'}</button><button className="icon-button" aria-label="稍後更新" onClick={() => setNeedRefresh(false)}><X size={18}/></button></div>}
      {offlineReady && <div className="update-banner"><CheckCircle2 size={18}/><span>離線資源已快取。</span><button className="icon-button" aria-label="關閉離線通知" onClick={() => setOfflineReady(false)}><X size={18}/></button></div>}
      {backupDue && !backupDismissed && <div className="backup-banner"><span>已到備份提醒時間。</span><a href="#settings">前往設定</a><button className="icon-button" aria-label="關閉備份提醒" onClick={() => setBackupDismissed(true)}><X size={16}/></button></div>}
      <div className="page-view" key={page === 'home' && nutritionPage ? route : page}>
      {page === 'home' && (nutritionPage ?
        <NutritionDetail {...{date,calendarToday,settings}} foods={foods.filter(food => food.date === date)} back={backFromNutrition}/> :
        <Dashboard {...{date,calendarToday,settings,foods,add,ingest,library,open,openMeal,navigate,openNutrition}} change={setDate} updateBody={() => setOverlay({kind:'body-import'})}/>)}
      {page === 'history' && <History {...{date,calendarToday,foods,settings,open,openMeal,add,addOnDate,ingest}} library={openLibrary} notify={setMessage} change={setDate}/>}
      <Suspense fallback={<p role="status" className="loading-panel">載入頁面中</p>}>
        {page === 'trends' && <Trends {...{foods,settings,calendarToday}} exportOpen={route === '#trends/export'} closeExport={() => navigate('trends')} notify={setMessage}/>}
        {page === 'health' && <Health key={route} {...{foods,settings}} notify={setMessage}/>}
        {page === 'settings' && <SettingsPage key={route} settings={settings} notify={setMessage} refresh={() => void requestReload(false)}/>}
      </Suspense>
      </div>
    </main>
    <nav className="mobile-nav" aria-label="底部導覽">{nav}</nav>
    {overlay?.kind === 'meal' && (mealFoods.length ? <Suspense fallback={<p role="status" className="loading-panel">載入餐點中</p>}><MealDetails key={overlay.id} foods={mealFoods} settings={settings} close={close} notify={setMessage}
      add={() => {const first = mealFoods[0];setOverlay({kind:'editor',food:{...newFood(first.date,first.meal),time:first.mealGroup!.time,mealGroup:first.mealGroup},returnMeal:overlay.id})}}
      open={food => setOverlay({kind:'details',food,returnMeal:overlay.id})}/></Suspense> : <Modal title="餐點詳細資料" close={close}><p>找不到這份餐點。</p></Modal>)}
    {overlay?.kind === 'editor' && <FoodEditor key={overlay.food.id} initial={overlay.food} persisted={overlay.persisted} settings={settings} close={() => returnFromFood(overlay.returnMeal)} notify={setMessage} ingest={ingest}/>}
    {overlay?.kind === 'details' && <FoodDetails food={overlay.food} settings={settings} close={() => returnFromFood(overlay.returnMeal)} notify={setMessage}
      edit={() => setOverlay({kind:'editor',food:overlay.food,persisted:true,returnMeal:overlay.returnMeal})}
      copy={() => setOverlay({kind:'editor',food:duplicateFood(overlay.food),returnMeal:overlay.returnMeal})}
      favorite={() => setOverlay({kind:'library',date,initial:overlay.food})}/>}
    {overlay?.kind === 'library' && <FoodLibrary initial={overlay.initial} date={overlay.date} close={close} settings={settings} ingest={ingest} notify={setMessage}/>}
    {overlay?.kind === 'body-import' && <Suspense fallback={<p role="status">載入頁面中</p>}><BodyImport close={close} notify={setMessage}/></Suspense>}
    {overlay?.kind === 'import' && <FoodImport settings={settings} close={close} notify={setMessage}/>}
    {message && <div className="toast" role="status"><CheckCircle2 size={17}/>{message}</div>}
  </div>{confirmation}</>
}
class AppError extends Component<{children:ReactNode},{error:boolean}> {
  state = { error:false }
  static getDerivedStateFromError() { return {error:true} }
  render() {
    return this.state.error ? <main className="fatal"><h1>無法開啟 AI 飲食管理</h1><p>請確認瀏覽器允許此網站使用本機儲存，再重新載入。</p><button className="button primary" onClick={() => location.reload()}>重新載入</button></main> : this.props.children
  }
}
function Root({initial}:{initial?:OnboardingDraft}) {
  const [onboarding,setOnboarding] = useState(initial)
  const restart = () => {
    const next = startOnboarding(true)
    try {storeOnboarding(next)} catch { /* still available in this session */ }
    setOnboarding(next)
  }
  return <GuideProvider restart={restart}>
    <App/>
    {onboarding && <Onboarding initial={onboarding} onDone={() => setOnboarding(undefined)}/>}
  </GuideProvider>
}

async function mount() {
  const saved = loadOnboarding()
  const initial = saved === 'completed' ? undefined : saved ?? startOnboarding(await Dexie.exists(db.name).catch(() => false))
  if (!saved && initial) {
    try {storeOnboarding(initial)} catch { /* still available in this session */ }
  }
  createRoot(document.getElementById('root')!).render(<AppError><Root initial={initial}/></AppError>)
}
void mount()

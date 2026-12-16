import { useLiveQuery } from "dexie-react-hooks"
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Copy, Database, Download, Monitor, Moon, Sun, Trash2 } from 'lucide-react'
import {
  bodyLabels, daysIn, errorText, factors, fmt, keys, names, now, recent, settingsSchema, today, total, displayUnit, nutrientColor,
  goalBodyKeys, goalBodyOverrides, latestGoalMeasurements, shortcut, type GoalBodyKey,
  type Nutrient, type Range, type Settings,
} from './domain'
import { activeGoal, energyEstimate, suggestNutrition } from './nutrition-goals'
import { clearDatabase, createBackup, db, DB_VERSION, inspectBackup, markBackup, MAX_BACKUP, restoreBackup } from './db'
import { clipboardWrite, csv, download, readFile } from './files'
import { Field, Modal, Notice, NumberField, NutrientFields, RangePicker, Warning, useConfirmation, useSubmit, type Notify } from './ui'
import { version } from '../package.json'
import shortcutGuide from '../IOS_SHORTCUTS_SETUP.md?raw'
import analysisPrompt from '../CHATGPT_ANALYSIS_PROMPT.md?raw'
import importPrompt from '../CHATGPT_IMPORT_PROMPT.md?raw'

const sections = {
  profile:'個人資料', goals:'營養目標', appearance:'外觀', meals:'餐別',
  prompts:'AI 飲食分析提示詞', shortcuts:'Apple 健康與捷徑', storage:'資料與備份', about:'關於',
} as const
type Section = keyof typeof sections
type PreferenceSection = 'profile'|'goals'|'appearance'|'meals'|'shortcuts'
const mainTargets = ['calories','protein','carbs','fat'] as const
const limits = ['saturated_fat','trans_fat','sodium'] as const
const showAmount = (key:Nutrient,value:number|null) => value == null ? '未設定' : fmt(value) + ' ' + displayUnit(key)
const settingRoute = (section:Section) => 'settings/' + section
const openSetting = (section:Section) => {location.hash = settingRoute(section)}
const taipeiTime = (at:string) => new Date(at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})

function useSettingsExit(dirty:boolean) {
  const {confirm,confirmation} = useConfirmation()
  const skipHash = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (!dirty) return
    const beforeUnload = (event:BeforeUnloadEvent) => {event.preventDefault();event.returnValue = ''}
    const leave = (url:string) => {
      void confirm({title:'離開設定',message:'變更尚未儲存，確定要捨棄並離開？',accept:'捨棄變更',danger:true}).then(accepted => {
        if (!accepted) return
        skipHash.current = url
        location.hash = new URL(url).hash
      })
    }
    const click = (event:MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#"]') : null
      if (!link || link.href === location.href) return
      event.preventDefault()
      leave(link.href)
    }
    const route = (event:Event) => {
      const {oldURL,newURL} = (event as CustomEvent<HashChangeEvent>).detail
      if (skipHash.current === newURL) {skipHash.current = undefined;return}
      event.preventDefault()
      history.replaceState(history.state,'',oldURL)
      leave(newURL)
    }
    document.addEventListener('click',click)
    window.addEventListener('before-app-route',route)
    window.addEventListener('beforeunload',beforeUnload)
    return () => {document.removeEventListener('click',click);window.removeEventListener('before-app-route',route);window.removeEventListener('beforeunload',beforeUnload)}
  },[dirty,confirm])
  return confirmation
}

function SettingsHeading({title,children,back}: {title:string,children?:ReactNode,back?:boolean}) {
  return <header className="analysis-heading settings-heading">
    {back && <a href="#settings" className="settings-back"><ChevronLeft size={17}/>返回設定</a>}
    <h1>{title}</h1>{children && <p>{children}</p>}
  </header>
}

function SettingRow({section,children}: {section:Section,children?:ReactNode}) {
  return <button type="button" className="setting-row" aria-label={sections[section]} onClick={() => openSetting(section)}>
    <span><strong>{sections[section]}</strong>{children && <small>{children}</small>}</span><ChevronRight size={18}/>
  </button>
}

function GoalNumbers({goals}: {goals:Settings['goals']}) {
  return <dl className="settings-goal-numbers">{mainTargets.map(key =>
    <div key={key} style={{'--nutrient':nutrientColor(key)} as CSSProperties}><dt>{names[key]}</dt><dd>{showAmount(key,goals[key])}</dd></div>
  )}</dl>
}
const cleanPhoto = <T extends {photoId:string|null}>({photoId: _photo, ...row}:T) => row
function chineseCsv(rows: Record<string,unknown>[]) {
  const labels: Record<string,string> = {kind:'類型',date:'日期',time:'時間',food:'食物名稱',meal:'餐別',quantity:'份量',unit:'單位',source:'資料來源',notes:'備註',advice:'飲食建議',status:'記錄狀態',estimated:'估算值',...bodyLabels}
  for (const key of keys) labels[key] = names[key] + '（' + displayUnit(key) + '）'
  return csv(rows.map(row => Object.fromEntries(Object.entries(row).map(([key,val]) => [labels[key] ?? key,val]))), rows.length ? undefined : ['日期'])
}
function Storage({settings,notify,analysis}: {settings:Settings,notify:Notify,analysis:()=>void}) {
  const [file,setFile] = useState<{name:string,raw:string,createdAt:string,count:number,hasPhotos:boolean,contents:{label:string,count:number}[]}>()
  const [storage,setStorage] = useState('')
  const [mode,setMode] = useState<'merge'|'replace'>('merge')
  const [problem,setProblem] = useState('')
  const [busy,setBusy] = useState(false)
  const {confirm,confirmation} = useConfirmation()
  const confirmTwice = async (title:string,first:string,second:string,accept:string) =>
    await confirm({title,message:first,accept:'繼續',danger:true}) &&
    await confirm({title:'再次確認' + title,message:second,accept,danger:true})
  const run = async (job:()=>Promise<void>) => {
    if (busy) return
    setBusy(true);setProblem('')
    try {await job()} catch (e) {setProblem(errorText(e))} finally {setBusy(false)}
  }
  const backup = (photos:boolean) => run(async () => {
    download('ai-nutrition-' + today() + (photos ? '-photos' : '-light') + '.backup.json',await createBackup(photos))
    await markBackup(now());notify('已開始下載備份')
  })
  const exportCSV = (kind:'food'|'health') => run(async () => {
    let rows:Record<string,unknown>[]
    if (kind === 'food') rows = (await db.foodEntries.toArray()).map(cleanPhoto)
    else rows = [
      ...(await db.bodyMeasurements.toArray()).map(row => ({kind:'身體測量',...row})),
      ...(await db.healthActivityDaily.toArray()).map(row => ({kind:'Apple 健康活動',...row})),
      ...(await db.healthNutritionDaily.toArray()).map(row => ({kind:'Apple 健康營養',...row})),
      ...(await db.healthSamples.toArray()).map(row => ({kind:'Apple 健康樣本',...row})),
    ]
    download('ai-nutrition-' + kind + '-' + today() + '.csv', chineseCsv(rows), 'text/csv')
  })
  return <div className="stack settings-storage">
    <section className="panel stack backup-export"><div><h2>匯出備份</h2><p className="muted">最近備份 {settings.backupAt ? taipeiTime(settings.backupAt) : '尚未備份'}</p></div>
      <div className="backup-options">
        <button className="button primary" aria-label="下載含照片備份" disabled={busy} onClick={() => void backup(true)}><Download size={17}/><span><strong>完整備份</strong><small>包含紀錄、設定及照片</small></span></button>
        <button className="button" aria-label="下載輕量備份" disabled={busy} onClick={() => void backup(false)}><span><strong>輕量備份</strong><small>包含紀錄及設定，省略照片</small></span></button>
      </div>
      <p className="muted">備份可能含私人健康資料。App 資料儲存在目前裝置及瀏覽器，清除網站資料或更換裝置會影響存取。</p>
      <Field label="備份提醒間隔（天）"><input type="number" min="1" max="365" defaultValue={settings.backupDays} onBlur={e => {
        const days = Number(e.target.value)
        if (!Number.isInteger(days) || days < 1 || days > 365) {setProblem('請輸入 1 到 365 的整數');return}
        if (days === settings.backupDays) return
        void db.transaction('rw',db.userSettings,async () => {
          const current = await db.userSettings.get('settings') ?? settings
          await db.userSettings.put({...current,backupDays:days})
        }).catch(e => setProblem(errorText(e)))
      }}/></Field>
      <p className="muted">使用 App 時，距離上次備份達到設定天數就會提醒。已有飲食紀錄且從未備份時，也會提醒。</p>
    </section>
    <section className="panel stack backup-restore"><div><h2>還原備份</h2><p className="muted">選擇檔案後，先檢查內容，再選擇要如何還原。</p></div>
      <label className="button file-control">選擇備份檔案<input aria-label="選擇備份檔案" disabled={busy} type="file" accept=".json,application/json" onChange={e => {
        const selected = e.currentTarget.files?.[0];e.currentTarget.value = '';setFile(undefined)
        if (selected) void run(async () => {
          const raw = await readFile(selected,MAX_BACKUP), parsed = inspectBackup(raw)
          const {data} = parsed
          const contents = [
            {label:'飲食紀錄',count:data.foodEntries.length},
            {label:'常用與收藏',count:data.foodTemplates.length},
            {label:'身體測量',count:data.bodyMeasurements.length},
            {label:'Apple 健康資料',count:data.healthNutritionDaily.length + data.healthActivityDaily.length + data.healthSamples.length},
            {label:'每日完成狀態',count:data.dailyStatuses.length},
            {label:'設定',count:data.userSettings.length},
            {label:'照片',count:data.photos.length},
          ]
          setFile({name:selected.name,raw,createdAt:parsed.created_at,count:Object.values(data).reduce((sum,rows) => sum + rows.length,0),hasPhotos:data.photos.length > 0,contents})
        })
      }}/></label>
      {file && <div className="inner-panel stack backup-file"><strong>已通過檔案驗證</strong><p>{file.name}</p><small>建立於 {taipeiTime(file.createdAt)} · {file.count} 筆資料 · {file.hasPhotos ? '含照片' : '無照片'}</small>
        <dl className="backup-counts">{file.contents.map(({label,count}) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
        <Field label="還原模式"><select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="merge">合併資料（保留現有紀錄）</option><option value="replace">完整覆蓋</option></select></Field>
        <button className="button primary" disabled={busy} onClick={async () => {
          const photoWarning = file.hasPhotos ? '' : '此備份沒有照片，覆蓋後現有照片會移除。'
          if (mode === 'replace' && !await confirmTwice('完整覆蓋','完整覆蓋將清除目前資料。' + photoWarning + '建議先下載現有備份。','以選定備份覆蓋所有本機資料？','確認覆蓋')) return
          void run(async () => {await restoreBackup(file.raw,mode);setFile(undefined);notify('備份已還原')})
        }}>還原備份</button></div>}
      <Warning message={problem}/>
    </section>
    <section className="panel stack"><h2>資料匯出</h2><div className="button-row">
      <button className="button" disabled={busy} onClick={() => void exportCSV('food')}>飲食 CSV</button><button className="button" disabled={busy} onClick={() => void exportCSV('health')}>健康數據 CSV</button>
      <button className="button primary" onClick={analysis}>匯出供 AI 分析</button>
    </div></section>
    <section className="panel stack"><h2>儲存空間</h2><div className="button-row">
      <button className="button" disabled={busy} onClick={() => void run(async () => {
        if (!navigator.storage?.estimate) {setStorage('瀏覽器未提供空間估算');return}
        const {usage,quota} = await navigator.storage.estimate()
        setStorage('已使用 ' + fmt(usage == null ? null : usage/1048576) + ' MB，估計上限 ' + fmt(quota == null ? null : quota/1048576) + ' MB')
      })}><Database size={17}/>查看儲存空間</button>
      <button className="button" disabled={busy} onClick={() => void run(async () => {
        setStorage('')
        setStorage(!navigator.storage?.persist ? '瀏覽器未提供持久儲存選項' : await navigator.storage.persist() ? '瀏覽器已授予持久儲存' : '瀏覽器未授予持久儲存')
      })}>啟用持久儲存</button>
    </div>{storage && <p role="status">{storage}</p>}
      <p className="muted">資料保存在此裝置的瀏覽器中。持久儲存可降低瀏覽器自動清理資料的機會。App 沒有另外加密這些資料。</p>
    </section>
    <section className="panel stack settings-danger"><h2>清除本機資料</h2><p>清除資料會移除這個瀏覽器中的飲食、健康資料、照片與設定。</p>
      <button className="button danger" disabled={busy} onClick={async () => {
        if (await confirmTwice('清除資料','確認已備份需要保留的資料。','立即清除所有本機資料？','確認清除')) void run(async () => {await clearDatabase();setFile(undefined);notify('本機資料已清除')})
      }}><Trash2 size={17}/>清除所有資料</button>
    </section>{confirmation}
  </div>
}

function AnalysisExport({close,settings,notify}:{close:()=>void,settings:Settings,notify:Notify}) {
  const [range,setRange] = useState<Range>(recent(7))
  const [types,setTypes] = useState({food:true,body:false,apple:false})
  const [preview,setPreview] = useState<{json:string,summary:string,table:string}>()
  const make = useSubmit(async () => {
    const days = daysIn(range)
    const data = await db.transaction('r', db.tables, async () => {
      const food = types.food ? await db.foodEntries.where('date').between(range.start,range.end,true,true).toArray() : []
      const statuses = types.food ? await db.dailyStatuses.where('date').between(range.start,range.end,true,true).toArray() : []
      const daily = types.food ? days.map(date => {
        const list = food.filter(row => row.date === date)
        return { date, status:list.length ? statuses.some(row => row.date === date && row.completed) ? '已完成' : '尚未完成' : '未記錄',
          totals:total(list), known_counts:Object.fromEntries(keys.map(k => [k,list.filter(f => f[k] != null).length])),
          entries:list.map(row => ({food:row.food,time:row.time,meal:row.meal,quantity:row.quantity,unit:row.unit,estimated:row.estimated,source:row.source,
            ...Object.fromEntries(keys.map(key => [key,row[key]]))})) }
      }) : undefined
      const body = types.body ? (await db.bodyMeasurements.where('date').between(range.start,range.end,true,true).toArray())
        .map(({id: _id,notes: _notes,sample_id: _sample,...row}) => row) : undefined
      const apple = types.apple ? {
        nutrition:(await db.healthNutritionDaily.where('date').between(range.start,range.end,true,true).toArray()).map(({id: _id,...row}) => row),
        activity:(await db.healthActivityDaily.where('date').between(range.start,range.end,true,true).toArray()).map(({id: _id,...row}) => row),
      } : undefined
      return {schema_version:1, type:'nutrition_analysis', timezone:'Asia/Taipei',range,goals:Object.fromEntries(keys.map(key => [key,activeGoal(settings,key,today())])),goal_reference_date:today(),daily,body,apple}
    })
    const summary = ['飲食與健康摘要',range.start + ' 至 ' + range.end,
      ...Object.entries(data.goals).filter(([,v]) => v != null).map(([k,v]) => names[k as keyof typeof names] + '目前設定（' + data.goal_reference_date + '） ' + fmt(v)),
      ...(data.daily ?? []).flatMap(d => ['\n' + d.date + ' · ' + d.status, ...keys.map(k => names[k] + ' ' + (d.totals[k] == null ? '未取得' : fmt(d.totals[k]) + ' ' + displayUnit(k))),
        ...d.entries.map(r => r.meal + '　' + r.food + (r.estimated ? '（估算）' : ''))]),
      ...([['身體數據',data.body],['Apple 健康營養',data.apple?.nutrition],['Apple 健康活動',data.apple?.activity]] as const).flatMap(([title,rows]) => rows ? ['\n' + title,...rows.map(r =>
        Object.entries(r).filter(([,v]) => v != null).map(([k,v]) => k + ' ' + (typeof v === 'object' ? JSON.stringify(v) : String(v))).join('　'))] : []),
    ].join('\n')
    const table = chineseCsv([
      ...(data.daily ?? []).flatMap(d => [{kind:'每日總量',date:d.date,status:d.status,...d.totals},...d.entries.map(row => ({kind:'飲食',date:d.date,...row}))]),
      ...(data.body ?? []).map(row => ({kind:'身體數據',...row})),
      ...(data.apple?.nutrition ?? []).map(row => ({kind:'Apple 健康營養',...row})),
      ...(data.apple?.activity ?? []).map(row => ({kind:'Apple 健康活動',...row})),
    ])
    setPreview({json:JSON.stringify(data,null,2),summary,table})
  })
  const [problem,setProblem] = useState('')
  return <Modal title="匯出供 AI 分析" page close={close}>
    <div className="stack"><header className="food-page-heading"><h1>匯出供 AI 分析</h1><p>先選擇日期範圍與要納入的紀錄。</p></header>
      <section className="panel stack"><RangePicker range={range} change={r => {setRange(r);setPreview(undefined)}} forExport/>
      <div className="button-row">{(['food','body','apple'] as const).map((key,i) => <label className="check" key={key}><input type="checkbox" checked={types[key]} onChange={e => {setTypes({...types,[key]:e.target.checked});setPreview(undefined)}}/>{['飲食','身體數據','Apple 健康'][i]}</label>)}</div>
      <Notice>匯出內容由你自行保管或分享。照片不會包含在分析匯出中。分享前請檢查名稱、備註與健康資料。</Notice>
      <button className="button primary" disabled={make.busy || !Object.values(types).some(Boolean)} onClick={() => void make.submit()}>產生匯出預覽</button></section>
      {preview && <>
        <Field label="JSON 預覽"><textarea className="code" readOnly rows={10} value={preview.json} onFocus={e => e.currentTarget.select()}/></Field>
        <details><summary>預覽易讀摘要</summary><pre className="preview-text">{preview.summary}</pre></details>
        <div className="button-row">
          <button className="button" onClick={async () => {try {await clipboardWrite(preview.json);notify('已複製 JSON')} catch (e) {setProblem(errorText(e))}}}>複製 JSON</button>
          <button className="button" onClick={() => download('ai-nutrition-analysis-' + today() + '.json',preview.json)}>下載 JSON</button>
          <button className="button" onClick={() => download('ai-nutrition-analysis-' + today() + '.txt',preview.summary,'text/plain')}>下載文字摘要</button>
          <button className="button" onClick={() => download('ai-nutrition-analysis-' + today() + '.csv',preview.table,'text/csv')}>下載 CSV</button>
        </div>
      </>}
      <details><summary>AI 飲食歷史分析提示詞</summary><pre className="preview-text">{analysisPrompt}</pre></details>
      <Warning message={make.error || problem}/>
    </div>
  </Modal>
}

function Preferences({settings,notify,section,reference}:{settings:Settings,notify:Notify,section:PreferenceSection,reference?:ReturnType<typeof latestGoalMeasurements>}) {
  const [edits,setEdits] = useState<Partial<Settings>>({})
  const draft = {...settings,...edits}
  const [guide,setGuide] = useState(false)
  const patch = (value:Partial<Settings>) => setEdits(previous => ({...previous,...value}))
  const persist = async (candidate:Settings) => {
    const validated = settingsSchema.parse(candidate)
    await db.transaction('rw',db.userSettings,async () => {
      const current = await db.userSettings.get('settings') ?? settings
      const personal = {age:validated.age,sex:validated.sex,bodyOverrides:validated.bodyOverrides}
      const patch = section === 'appearance' ? {theme:validated.theme}
        : section === 'shortcuts' ? {writeShortcut:validated.writeShortcut,readShortcut:validated.readShortcut}
        : section === 'meals' ? {meals:validated.meals}
        : section === 'profile' ? personal
        : {...personal,height:validated.height,weight:validated.weight,factor:validated.factor,bmr:validated.bmr,tdee:validated.tdee,plan:validated.plan,goals:validated.goals,addedSugar:validated.addedSugar,notes:validated.notes}
      const changedGoals = section === 'goals' && (validated.plan !== current.plan || keys.some(key => validated.goals[key] !== current.goals[key]) || validated.addedSugar !== current.addedSugar)
      await db.userSettings.put({...current,...patch,...(changedGoals ? {goalsSince:today()} : {})})
    })
  }
  const save = useSubmit(async () => {
    await persist(draft)
    setEdits({})
    setEditingBody(false)
    notify('設定已儲存')
  })
  const [view,setView] = useState<"current"|"suggested">("current")
  const [editingGoals,setEditingGoals] = useState(false)
  const [editingBody,setEditingBody] = useState(false)
  const [previewEdits,setPreviewEdits] = useState<{basis:string,values:Partial<Settings['goals']>}>()
  const hasDraftChanges = Object.entries(edits).some(([key,value]) => JSON.stringify(value) !== JSON.stringify(settings[key as keyof Settings]))
  const exitConfirmation = useSettingsExit(hasDraftChanges || previewEdits != null)
  const overrides = goalBodyOverrides(draft)
  const reading = (key:GoalBodyKey) => Object.hasOwn(overrides,key) ? overrides[key] ?? null : reference?.[key]?.[key] ?? null
  const setReading = (key:GoalBodyKey,value:number|null) => patch({bodyOverrides:{...overrides,[key]:value}})
  const restoreReading = (key:GoalBodyKey) => {
    const next = {...overrides}
    delete next[key]
    patch({bodyOverrides:next})
  }
  const estimate = energyEstimate(draft,reading('height_cm'),reading('weight_kg'),
    Object.hasOwn(overrides,'bmr_kcal') ? overrides.bmr_kcal ?? null : null, reference?.bmr_kcal)
  const suggested = suggestNutrition(draft.plan,estimate)
  const basis = JSON.stringify([draft.plan,draft.factor,estimate.bmr,estimate.tdee,reading('weight_kg'),reading('height_cm')])
  const preview = suggested && {...suggested,sugar:draft.goals.sugar,...(previewEdits?.basis === basis ? previewEdits.values : {})}
  const showingSuggestion = view === 'suggested' && preview != null
  const listed = showingSuggestion ? preview : draft.goals
  const hasPendingSuggestionEdit = previewEdits?.basis === basis && Object.entries(previewEdits.values).some(([key,value]) => value !== (key === 'sugar' ? draft.goals.sugar : suggested?.[key as Nutrient]))
  const hasGoalChanges = hasDraftChanges || keys.some(key => listed[key] !== settings.goals[key])
  const modeNeedsEnergy = draft.plan !== '單純飲食紀錄' && draft.plan !== '自訂'
  const missing = estimate.bmr == null ? [
    draft.age == null || draft.age < 18 ? '成人年齡' : '',
    draft.sex === '未設定' ? '性別' : '',
    !reading('height_cm') ? '身高' : '',
    !reading('weight_kg') ? '體重' : '',
  ].filter(Boolean) : []
  const needsInput = modeNeedsEnergy && !suggested && (estimate.tdee == null || draft.plan === '溫和減脂')
  const sourceGroups = new Map<string,string[]>()
  for (const key of goalBodyKeys) {
    const row = reference?.[key]
    const source = Object.hasOwn(overrides,key) && (key !== 'bmr_kcal' || overrides[key] != null)
      ? '手動設定' : row ? row.date + ' · ' + row.source : '尚無測量紀錄'
    sourceGroups.set(source,[...(sourceGroups.get(source) ?? []),bodyLabels[key]])
  }
  const saveGoals = useSubmit(async () => {
    await persist({...draft,goals:listed})
    setEdits({})
    setPreviewEdits(undefined)
    setEditingGoals(false)
    setEditingBody(false)
    setView('current')
    notify('設定已儲存')
  })
  const cancelGoals = () => {
    setEdits({})
    setPreviewEdits(undefined)
    setEditingGoals(false)
    setEditingBody(false)
    setView('current')
  }
  const showSuggestion = () => setView('suggested')
  const editReading = (key:GoalBodyKey,value:number|null) => {setReading(key,value);showSuggestion()}
  const identityFields = <>
    <NumberField label="年齡（歲）" positive value={draft.age} change={age => {patch({age});showSuggestion()}}/>
    <Field label="性別（公式係數）"><select value={draft.sex} onChange={e => {patch({sex:e.target.value as Settings['sex']});showSuggestion()}}><option>未設定</option><option>男</option><option>女</option></select></Field>
  </>
  return <><form className="stack settings-preferences" onSubmit={section === 'goals' ? saveGoals.submit : save.submit}>
    {section === 'appearance' && <section className="panel stack"><h2>主題配色</h2><p className="muted">跟隨系統會依目前裝置設定切換淺色與深色。</p><div className="segments appearance-segments">{([
        ['system','跟隨系統',Monitor],['light','淺色',Sun],['dark','深色',Moon],
      ] as const).map(([key,label,Icon]) => <button type="button" key={key} aria-pressed={draft.theme === key} onClick={() => patch({theme:key})}><Icon size={16}/>{label}</button>)}</div>
    </section>}
    {section === 'shortcuts' && <>
      <Notice>App 透過 iPhone 捷徑交換資料，健康資料權限由 iOS 管理。啟動捷徑後，請在 Apple 健康核對實際結果。</Notice>
      <section className="panel stack shortcut-flow"><h2>寫入飲食紀錄</h2>
        <Field label="飲食寫入捷徑名稱"><input required value={draft.writeShortcut} onChange={e => patch({writeShortcut:e.target.value})}/></Field>
        <ol><li>開啟一筆飲食紀錄，點選「寫入 Apple 健康」。</li><li>使用該筆飲食的 JSON 執行捷徑。</li><li>核對 Apple 健康後回到 App，確認寫入結果。</li></ol>
        <a className="button" href="#history">前往飲食紀錄測試寫入</a>
      </section>
      <section className="panel stack shortcut-flow"><h2>查詢健康資料</h2>
        <Field label="健康查詢捷徑名稱"><input required value={draft.readShortcut} onChange={e => patch({readShortcut:e.target.value})}/></Field>
        <ol><li>執行查詢捷徑，在 iPhone 選擇日期與來源。</li><li>取得 JSON 後，回到健康數據的「更新資料」。</li><li>貼上或選取 JSON，檢查預覽再匯入。</li></ol>
        <div className="button-row"><a className="button" href={shortcut(settings.readShortcut)}>開啟已儲存的查詢捷徑</a><a className="button plain" href="#health/update">更新資料</a></div>
      </section>
      <button type="button" className="button" onClick={() => setGuide(true)}>查看 iOS 捷徑教學</button>
    </>}
    {(section === 'goals' || section === 'profile') && <>
      <section className="panel stack" aria-labelledby="profile-heading">
        <div className="between"><h2 id="profile-heading">個人資料與能量估算</h2><button type="button" className="button" onClick={() => setEditingBody(!editingBody)}>{editingBody ? '完成編輯個人資料' : '編輯個人資料'}</button></div>
        {section === 'goals' && <div className="stack">
          <p className="muted settings-personal-line">年齡 {draft.age == null ? '未填寫' : draft.age + ' 歲'} · 性別 {draft.sex === '未設定' ? '未填寫' : draft.sex}</p>
          <dl className="settings-body-summary">{([
            ['height_cm','身高','公分'],['weight_kg','體重','公斤'],['body_fat_percent','體脂率','%'],
          ] as const).map(([key,label,unit]) => {
            const value = reading(key)
            return <div key={key}><dt>{label}</dt><dd>{value == null ? '未填寫' : <><span>{fmt(value)}</span> <small>{unit}</small></>}</dd></div>
          })}</dl>
        </div>}
        {section === 'goals' && <details className="settings-advanced"><summary>完整資料與引用來源</summary>
          <dl className="settings-readings">{goalBodyKeys.map(key => {
            const row = reference?.[key]
            const manual = Object.hasOwn(overrides,key) && (key !== 'bmr_kcal' || overrides[key] != null)
            const value = key === 'bmr_kcal' ? estimate.bmr : reading(key)
            const measurement = key === 'bmr_kcal' ? estimate.measurement : manual ? undefined : row
            return <div key={key}><dt>{bodyLabels[key]}<small>{manual ? '手動設定' : '自動引用'}{measurement ? ' · ' + measurement.date + ' · ' + measurement.source : key === 'bmr_kcal' && !manual ? ' · ' + estimate.source : ''}</small></dt><dd>{value == null ? '未填寫' : fmt(value)}</dd></div>
          })}</dl>
          <a className="button" href="#settings/profile">查看個人資料</a>
        </details>}
        {section === 'profile' && <dl className="settings-readings">
          <div><dt>年齡（歲）</dt><dd>{draft.age ?? '未填寫'}</dd></div><div><dt>性別</dt><dd>{draft.sex === '未設定' ? '未填寫' : draft.sex}</dd></div>
          {goalBodyKeys.map(key => {
            const value = key === 'bmr_kcal' ? estimate.bmr : reading(key)
            const row = reference?.[key]
            const source = key === 'bmr_kcal' ? estimate.measurement ? estimate.measurement.date + ' · ' + estimate.measurement.source : estimate.source
              : Object.hasOwn(overrides,key) ? '手動設定' : row ? row.date + ' · ' + row.source : ''
            return <div key={key}><dt>{bodyLabels[key]}{source && <small>{source}</small>}</dt><dd>{value == null ? '未填寫' : fmt(value)}</dd></div>
          })}
        </dl>}
        {reference == null && <p className="muted">正在讀取已儲存的身體數據。</p>}
        {section === 'goals' && reference != null && needsInput && (missing.length > 0
          ? <Notice>請補充{missing.join('、')}，即可用公式估算每日能量需求。</Notice>
          : <Notice>{estimate.bmr == null ? '目前無法用這組資料估算 BMR，可在進階設定填入已知的 BMR。' : '減脂建議需要 TDEE 高於 BMR。請檢查活動程度或手動 TDEE。'}</Notice>)}
        {section === 'goals' && !editingBody && reference != null && needsInput && missing.length > 0 && <div className="form-grid">
          {missing.includes('成人年齡') && <NumberField label="年齡（歲）" positive value={draft.age} change={age => {patch({age});showSuggestion()}}/>}
          {missing.includes('性別') && <Field label="性別（公式係數）"><select value={draft.sex} onChange={e => {patch({sex:e.target.value as Settings['sex']});showSuggestion()}}><option>未設定</option><option>男</option><option>女</option></select></Field>}
          {(['height_cm','weight_kg'] as const).filter(key => !reading(key)).map(key => <NumberField key={key} label={bodyLabels[key]} positive value={reading(key)} change={value => editReading(key,value)}/>)}
        </div>}
        {editingBody && <div className="form-grid settings-body-edit">{identityFields}{goalBodyKeys.filter(key => key !== 'bmr_kcal' || section === 'profile').map(key => {
          const manual = Object.hasOwn(overrides,key)
          return <div className="stack" key={key}>
            {manual && <NumberField label={bodyLabels[key]} positive value={reading(key)} change={value => editReading(key,value)}/>}
            <button className="button" type="button" onClick={() => {if (manual) {restoreReading(key);showSuggestion()} else editReading(key,reading(key))}}>{(manual ? '恢復自動引用 ' : '手動設定 ') + bodyLabels[key]}</button>
          </div>
        })}</div>}
      </section>
    </>}
    {section === 'goals' && <>
      <section className="panel stack" aria-labelledby="activity-heading">
        <h2 id="activity-heading">日常活動程度</h2>
        <Field label="平日活動情況"><select value={draft.factor} onChange={e => {patch({factor:Number(e.target.value)});showSuggestion()}}>{factors.map((v,i) => <option key={v} value={v}>{['久坐 · 大多坐著，少有運動','輕度 · 日常走路或偶爾運動','中度 · 每週規律運動','高度 · 幾乎每天運動或工作常需走動','極高度 · 高強度訓練或重體力工作'][i]}</option>)}</select></Field>
        <dl className="settings-energy"><div><dt>基礎代謝率 BMR</dt><dd>{showAmount('calories',estimate.bmr)}</dd><small>{estimate.source}</small></div>
          <div><dt>每日總能量消耗 TDEE</dt><dd>{showAmount('calories',estimate.tdee)}</dd><small>{estimate.manualTdee ? '手動設定' : '依 BMR 與活動程度估算'}</small></div></dl>
        <p className="muted">Apple 健康活動與靜態能量僅供參考。</p>
        <details className="settings-advanced"><summary>進階設定</summary>
          <div className="stack">
            <NumberField label="手動 BMR（大卡）" positive value={overrides.bmr_kcal} change={value => editReading('bmr_kcal',value)}/>
            {Object.hasOwn(overrides,'bmr_kcal') && <button type="button" className="button" onClick={() => {restoreReading('bmr_kcal');showSuggestion()}}>恢復自動引用基礎代謝率</button>}
            <NumberField label="手動 TDEE（大卡）" positive value={draft.tdee} change={tdee => {patch({tdee});showSuggestion()}}/>
            <p>BMR {fmt(estimate.bmr)} 大卡 · {estimate.source}。TDEE 採{estimate.manualTdee ? '手動值' : ' BMR × ' + draft.factor}。</p>
            <p>Mifflin–St Jeor 成人公式：10 × 體重（公斤）＋ 6.25 × 身高（公分）− 5 × 年齡＋性別係數（男 +5、女 −161）。活動與靜態能量僅供參考。</p>
            <p>建議熱量依管理模式調整 TDEE。脂肪約占 30%，蛋白質占 20% 至 25%，其餘由碳水化合物補足。</p>
            <dl>{[...sourceGroups].map(([source,labels]) => <div key={source}><dt>{source}</dt><dd>{labels.join('、')}</dd></div>)}</dl>
          </div>
        </details>
      </section>
      <section className="panel stack" aria-labelledby="plan-heading">
        <h2 id="plan-heading">飲食管理目標</h2>
        <div className="settings-plans" role="group" aria-label="目標計畫">{([
          ['單純飲食紀錄','僅紀錄'],['維持體重','維持體重'],['溫和減脂','減脂'],['增肌','增肌'],['自訂','自訂目標'],
        ] as const).map(([plan,label]) => <button type="button" className="button" key={plan} aria-pressed={draft.plan === plan} onClick={() => {
          patch({plan});showSuggestion()
        }}>{label}</button>)}</div>
      </section>
      <section className="panel stack settings-nutrition" aria-labelledby="nutrition-heading">
        <h2 id="nutrition-heading">每日營養目標</h2>
        <div className="button-row">
          <button type="button" className="button" aria-pressed={!showingSuggestion} onClick={() => {setView('current');setEditingGoals(false)}}>目前目標</button>
          {modeNeedsEnergy && <button type="button" className="button" disabled={!preview} aria-pressed={showingSuggestion} onClick={() => {showSuggestion();setEditingGoals(false)}}>建議目標</button>}
          <button type="button" className="button" onClick={() => setEditingGoals(!editingGoals)}>{editingGoals ? '完成調整' : '手動調整'}</button>
        </div>
        {showingSuggestion && <Notice>正在查看暫存建議。確認儲存後才會更新正式目標。</Notice>}
        {editingGoals ? <>
          <NutrientFields value={listed} change={values => showingSuggestion
            ? setPreviewEdits({basis,values:{...(previewEdits?.basis === basis ? previewEdits.values : {}),...values}})
            : patch({goals:{...listed,...values}})}/>
          <NumberField label="添加糖參考值（公克）" value={draft.addedSugar} change={addedSugar => patch({addedSugar})}/>
        </> : <><GoalNumbers goals={listed}/><dl className="settings-secondary-goals">
          {keys.filter(key => !mainTargets.some(item => item === key)).map(key => <div className="between nutrient-line" key={key}><dt style={{borderInlineStartColor:nutrientColor(key)}}>{key === 'sugar' ? '總糖（參考）' : names[key]}{limits.some(limit => limit === key) ? '（上限）' : key === 'fiber' ? '（建議攝取量）' : ''}</dt><dd>{showAmount(key,listed[key])}</dd></div>)}
          <div className="between nutrient-line"><dt>添加糖（參考）</dt><dd>{showAmount('sugar',draft.addedSugar)}</dd></div>
        </dl></>}
        <p className="muted">飲食紀錄中的糖是總糖。添加糖參考值獨立保存，需有添加糖紀錄才能比較。</p>
        <details><summary>健康管理備註（選填）</summary><Field label="健康管理備註"><textarea value={draft.notes} onChange={e => patch({notes:e.target.value})}/></Field></details>
        <Warning message={saveGoals.error}/>
        <div className="button-row settings-save"><button className="button primary" disabled={!hasGoalChanges || saveGoals.busy || (view === 'suggested' && modeNeedsEnergy && !preview)}>確認並儲存營養目標</button><button type="button" className="button" disabled={(!hasGoalChanges && !hasPendingSuggestionEdit) || saveGoals.busy} onClick={cancelGoals}>取消變更</button></div>
      </section>
    </>}
    {section === 'meals' && <section className="panel stack settings-meals">
      <h2>餐別排序與顯示</h2><p className="muted">隱藏餐別會從新增選項移除，歷史紀錄保留原有名稱。</p>
      {draft.meals.map((m,i) => <div className="meal-config" key={i}>
        <Field label={'餐別 ' + (i + 1)}><input required value={m.name} onChange={e => patch({meals:draft.meals.map((row,j) => j === i ? {...row,name:e.target.value} : row)})}/></Field>
        <label className="check"><input type="checkbox" checked={m.hidden} onChange={e => patch({meals:draft.meals.map((row,j) => j === i ? {...row,hidden:e.target.checked} : row)})}/>隱藏</label>
        {([-1,1] as const).map(offset => <button type="button" className="icon-button" key={offset} disabled={i + offset < 0 || i + offset >= draft.meals.length}
          aria-label={m.name + (offset < 0 ? '上移' : '下移')} onClick={() => {const meals = [...draft.meals];[meals[i],meals[i+offset]] = [meals[i+offset],meals[i]];patch({meals})}}>
          {offset < 0 ? <ArrowUp size={18}/> : <ArrowDown size={18}/>}</button>)}
      </div>)}
      <button type="button" className="button" disabled={draft.meals.length >= 30} onClick={() => patch({meals:[...draft.meals,{name:'',hidden:false}]})}>新增餐別</button>
    </section>}
    {section !== 'goals' && <><Warning message={save.error}/>{(section !== 'profile' || editingBody || Object.keys(edits).length > 0) &&
      <div className="button-row settings-save"><button className="button primary" disabled={save.busy}>儲存設定</button></div>}</>}
  </form>
    {guide && <Modal title="iOS 捷徑教學" page close={() => setGuide(false)}><div className="stack"><h1>iOS 捷徑教學</h1><pre className="preview-text settings-guide">{shortcutGuide}</pre></div></Modal>}
    {exitConfirmation}
  </>
}
function PromptPage() {
  const [prompt,setPrompt] = useState<'food'|'history'>('food')
  const [feedback,setFeedback] = useState('')
  const [problem,setProblem] = useState('')
  const content = prompt === 'food' ? importPrompt : analysisPrompt
  return <section className="panel stack settings-prompt">
    <div className="segments" aria-label="提示詞類型">
      {([['food','單筆飲食分析'],['history','歷史紀錄分析']] as const).map(([key,label]) =>
        <button key={key} type="button" aria-pressed={prompt === key} onClick={() => {setPrompt(key);setFeedback('');setProblem('')}}>{label}</button>)}
    </div>
    <p className="muted">{prompt === 'food' ? '貼到能輸出 JSON 的 AI 服務，附上餐點或食品標示，取得結果後再匯入飲食紀錄。' : '搭配「資料與備份」匯出的飲食或健康紀錄，交由相容的 AI 服務分析。'}</p>
    <button className="button primary" onClick={async () => {
      setProblem('');setFeedback('')
      try {await clipboardWrite(content);setFeedback('已複製提示詞')}
      catch {setProblem('剪貼簿暫不可用。可長按下方文字，手動選取及複製。')}
    }}><Copy size={17}/>複製提示詞</button>
    {feedback && <p className="notice" role="status">{feedback}</p>}
    <Warning message={problem}/>
    <Field label="完整提示詞"><textarea className="code" readOnly rows={12} value={content}/></Field>
  </section>
}

function AboutPage() {
  return <div className="stack">
    <section className="panel stack settings-about"><h2>AI 飲食管理</h2><dl className="settings-readings">
      <div><dt>應用程式版本</dt><dd>{version}</dd></div><div><dt>本機資料格式版本</dt><dd>v{DB_VERSION}</dd></div>
    </dl><p className="muted">飲食、健康紀錄與設定儲存在目前裝置。首次開啟並快取完成後，可離線使用。</p></section>
    <section className="panel stack"><h2>安裝 App</h2><p>iPhone 或 iPad 可在 Safari 開啟 HTTPS 網址，從分享選單選擇「加入主畫面」。</p><p className="muted">Android 或 Windows 可使用支援 PWA 的瀏覽器安裝。</p></section>
  </div>
}

export function SettingsPage({settings,notify}: {settings:Settings,notify:Notify}) {
  const route = location.hash.split('/')[1]
  const section = route && Object.hasOwn(sections,route) ? route as Section : undefined
  const reference = useLiveQuery(async () => latestGoalMeasurements(await db.bodyMeasurements.toArray()),[])
  const overrides = goalBodyOverrides(settings)
  const bodyValue = (key:GoalBodyKey) => Object.hasOwn(overrides,key) ? overrides[key] ?? null : reference?.[key]?.[key] ?? null
  const [analysis,setAnalysis] = useState(false)
  const bodyPreview = ([['height_cm','公分'],['weight_kg','公斤'],['body_fat_percent','%']] as const)
    .flatMap(([key,unit]) => {const value = bodyValue(key);return value == null ? [] : [bodyLabels[key].split('（')[0] + ' ' + fmt(value) + ' ' + unit]})
  return <div className="settings-page stack">
    {section ? <SettingsHeading title={sections[section]} back>{section === 'goals' ? '依身體資料與活動程度整理每日目標。' : undefined}</SettingsHeading> :
      <SettingsHeading title="設定">管理個人資料、飲食目標與本機紀錄。</SettingsHeading>}
    {!section && <div className="stack settings-hub">
      <section className="panel settings-feature"><h2>個人與目標</h2>
        <SettingRow section="profile">{bodyPreview.length ? bodyPreview.join(' · ') : '尚未填寫基本身體數據'}</SettingRow>
        <SettingRow section="goals">{settings.plan === '自訂' ? '自訂目標' : settings.plan}</SettingRow>
        <GoalNumbers goals={settings.goals}/>
      </section>
      <section className="panel"><h2>應用程式偏好</h2><SettingRow section="appearance">{{system:'跟隨系統',light:'淺色',dark:'深色'}[settings.theme]}</SettingRow>
        <SettingRow section="meals">排序與顯示</SettingRow></section>
      <section className="panel"><h2>AI 與健康整合</h2><SettingRow section="prompts">飲食分析與歷史紀錄</SettingRow>
        <SettingRow section="shortcuts">飲食寫入及健康查詢</SettingRow></section>
      <section className="panel"><h2>資料管理</h2><SettingRow section="storage">本機匯出、備份與還原</SettingRow>
        <SettingRow section="about">版本 {version}</SettingRow></section>
    </div>}
    {section === 'storage' ? <Storage settings={settings} notify={notify} analysis={() => setAnalysis(true)}/> :
      section === 'prompts' ? <PromptPage/> :
      section === 'about' ? <AboutPage/> :
      section && <Preferences key={section} settings={settings} notify={notify} section={section} reference={reference}/>}
    {analysis && <AnalysisExport close={() => setAnalysis(false)} settings={settings} notify={notify}/>}
  </div>
}

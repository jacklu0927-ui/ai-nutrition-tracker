import { beginReloadOperation, isApprovedReload, useReloadDraft } from './reload-guard'
import { bodyMeasurementIndex,effectiveBody,type BodyKey } from './body-changes'
import { BMIReading } from './body-change-view'
import { useLiveQuery } from "dexie-react-hooks"
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Database, Download, Monitor, Moon, Sun, Trash2 } from 'lucide-react'
import {
  bodyLabels, errorText, factors, fmt, fmtAmount, keys, names, now, settingsSchema, supportedHealthSample, today, displayUnit, nutrientColor,
  bodyKeys, goalBodyKeys, goalBodyOverrides, shortcut, type GoalBodyKey,
  type Nutrient, type Settings,
} from './domain'
import { confirmGoals, suggestNutrition } from './nutrition-goals'
import { clearDatabase, createBackup, db, DB_VERSION, inspectBackup, markBackup, MAX_BACKUP, restoreBackup } from './db'
import { chineseCsv, download, readFile } from './files'
import { Field, Modal, Notice, NumberField, NutrientFields, Warning, useConfirmation, useSubmit, type Notify } from './ui'
import { version } from '../package.json'
import { MealSettings } from './meal-settings'
import { releaseNotes } from './release-notes'
import { GuideButton,useGuide } from './guide'

const sections = {
  profile:'個人資料', goals:'營養目標', appearance:'外觀', meals:'餐別',
  shortcuts:'Apple 健康與捷徑', storage:'資料與備份', about:'版本與更新紀錄',
} as const
type Section = keyof typeof sections
type PreferenceSection = 'profile'|'goals'|'appearance'|'meals'|'shortcuts'
const mainTargets = ['calories','protein','carbs','fat'] as const
const limits = ['saturated_fat','trans_fat','sodium'] as const
const showAmount = (key:Nutrient,value:number|null) => fmtAmount(value,key,displayUnit(key))
const settingRoute = (section:Section) => 'settings/' + section
const openSetting = (section:Section) => {location.hash = settingRoute(section)}
const taipeiTime = (at:string) => new Date(at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})

function useSettingsExit(dirty:boolean) {
  const {confirm,confirmation} = useConfirmation()
  const skipHash = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (!dirty) return
    const beforeUnload = (event:BeforeUnloadEvent) => {if (isApprovedReload()) return;event.preventDefault();event.returnValue = ''}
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

function SettingsHeading({title,back}: {title:string,back?:boolean}) {
  return <header className="analysis-heading settings-heading">
    {back && <a href="#settings" className="settings-back"><ChevronLeft size={17}/>返回設定</a>}
    <h1>{title}</h1>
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
function Storage({settings,notify}: {settings:Settings,notify:Notify}) {
  const [file,setFile] = useState<{name:string,raw:string,createdAt:string,count:number,hasPhotos:boolean,contents:{label:string,count:number}[]}>()
  useReloadDraft(file != null)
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
    const done = beginReloadOperation()
    setBusy(true);setProblem('')
    try {await job()} catch (e) {setProblem(errorText(e))} finally {done();setBusy(false)}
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
      ...(await db.healthNutritionDaily.toArray()).map(row => ({kind:'Apple 健康營養',...row})),
      ...(await db.healthSamples.toArray()).filter(row => supportedHealthSample(row.metric)).map(row => ({kind:'Apple 健康樣本',...row})),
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
        void run(() => db.transaction('rw',db.userSettings,async () => {
          const current = await db.userSettings.get('settings') ?? settings
          await db.userSettings.put({...current,backupDays:days})
        }))
      }}/></Field>
      <p className="muted">使用 App 時，距離上次備份達到設定天數就會提醒。已有飲食紀錄且從未備份時，也會提醒。</p>
    </section>
    <section className="panel stack backup-restore"><h2>還原備份</h2>
      <label className="button file-control">選擇備份檔案<input aria-label="選擇備份檔案" disabled={busy} type="file" accept=".json,application/json" onChange={e => {
        const selected = e.currentTarget.files?.[0];e.currentTarget.value = '';setFile(undefined)
        if (selected) void run(async () => {
          const raw = await readFile(selected,MAX_BACKUP), parsed = inspectBackup(raw)
          const {data} = parsed
          const contents = [
            {label:'飲食紀錄',count:data.foodEntries.length},
            {label:'食物收藏',count:data.foodTemplates.length},
            {label:'身體測量',count:data.bodyMeasurements.length},
            {label:'Apple 健康資料',count:data.healthNutritionDaily.length + data.healthSamples.filter(row => supportedHealthSample(row.metric)).length},
            {label:'每日完成狀態',count:data.dailyStatuses.length},
            {label:'設定',count:data.userSettings.length},
            {label:'照片',count:data.photos.length},
          ]
          setFile({name:selected.name,raw,createdAt:parsed.created_at,count:Object.values(data).reduce((sum,rows) => sum + rows.length,0),hasPhotos:data.photos.length > 0,contents})
        })
      }}/></label>
      {file && <div className="inner-panel stack backup-file"><strong>已通過檔案驗證</strong><p>{file.name}</p><small>建立於 {taipeiTime(file.createdAt)} · {fmt(file.count,'count')} 筆資料 · {file.hasPhotos ? '含照片' : '無照片'}</small>
        <dl className="backup-counts">{file.contents.map(({label,count}) => <div key={label}><dt>{label}</dt><dd>{fmt(count,'count')}</dd></div>)}</dl>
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
      <p className="muted">持久儲存可降低瀏覽器自動清除資料的風險。本機資料未另行加密。</p>
    </section>
    <section className="panel stack settings-danger"><h2>清除本機資料</h2><p>清除資料會移除這個瀏覽器中的飲食、健康資料、照片與設定。</p>
      <button className="button danger" disabled={busy} onClick={async () => {
        if (await confirmTwice('清除資料','確認已備份需要保留的資料。','立即清除所有本機資料？','確認清除')) void run(async () => {await clearDatabase();setFile(undefined);notify('本機資料已清除')})
      }}><Trash2 size={17}/>清除所有資料</button>
    </section>{confirmation}
  </div>
}

const emptyMeasurements = bodyMeasurementIndex([])

function Preferences({settings,notify,section,reference}:{settings:Settings,notify:Notify,section:PreferenceSection,reference?:ReturnType<typeof bodyMeasurementIndex>}) {
  const [edits,setEdits] = useState<Partial<Settings>>({})
  const draft = {...settings,...edits}
  const patch = (value:Partial<Settings>) => setEdits(previous => ({...previous,...value}))
  const persist = async (candidate:Settings) => {
    const validated = settingsSchema.parse(candidate)
    await db.transaction('rw',db.userSettings,async () => {
      const current = await db.userSettings.get('settings') ?? settings
      const personal = {age:validated.age,sex:validated.sex,bodyOverrides:validated.bodyOverrides,height:validated.height,weight:validated.weight}
      const patch = section === 'appearance' ? {theme:validated.theme}
        : section === 'shortcuts' ? {writeShortcut:validated.writeShortcut,readShortcut:validated.readShortcut}
        : section === 'meals' ? {meals:validated.meals}
        : section === 'profile' ? personal
        : {...personal,factor:validated.factor,bmr:validated.bmr,tdee:validated.tdee,plan:validated.plan,goals:validated.goals,addedSugar:validated.addedSugar,notes:validated.notes}
      const next = {...current,...patch}
      await db.userSettings.put(section === 'goals' ? confirmGoals(current,next) : next)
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
  const dirty = hasDraftChanges || previewEdits != null
  useReloadDraft(dirty)
  const exitConfirmation = useSettingsExit(dirty)
  const overrides = goalBodyOverrides(draft)
  const effective = effectiveBody(reference ?? emptyMeasurements,draft,today())
  const reading = (key:BodyKey) => effective.reading(key).value
  const setReading = (key:GoalBodyKey,value:number|null) => patch({bodyOverrides:{...overrides,[key]:value}})
  const restoreReading = (key:GoalBodyKey) => {
    const next = {...overrides}
    delete next[key]
    patch({bodyOverrides:next})
  }
  const {estimate} = effective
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
  function readingSource(key:BodyKey) {
    const {row,source} = effective.reading(key)
    return [source ?? (row ? '自動引用' : undefined),row?.date,row?.time,row?.source].filter(Boolean).join(' · ')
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
  return <><form className="stack settings-preferences" onSubmit={section === 'goals' ? saveGoals.submit : save.submit}>
    {section === 'appearance' && <section className="panel stack"><h2>主題配色</h2><div className="segments appearance-segments">{([
        ['system','跟隨系統',Monitor],['light','淺色',Sun],['dark','深色',Moon],
      ] as const).map(([key,label,Icon]) => <button type="button" key={key} aria-pressed={draft.theme === key} onClick={() => patch({theme:key})}><Icon size={16}/>{label}</button>)}</div>
    </section>}
    {section === 'shortcuts' && <>
      <Notice>健康資料權限由 iOS 管理。</Notice>
      <section className="panel stack shortcut-flow"><h2>寫入飲食紀錄</h2>
        <Field label="飲食寫入捷徑名稱"><input required value={draft.writeShortcut} onChange={e => patch({writeShortcut:e.target.value})}/></Field>
        <p>從單筆飲食執行寫入後，請先到 Apple 健康核對，再回 App 確認。</p>
        <a className="button" href="#history">前往飲食紀錄測試寫入</a>
      </section>
      <section className="panel stack shortcut-flow"><h2>查詢健康資料</h2>
        <Field label="健康查詢捷徑名稱"><input required value={draft.readShortcut} onChange={e => patch({readShortcut:e.target.value})}/></Field>
        <p>先在 iPhone 捷徑選擇日期及來源，再匯入捷徑產生的 JSON。</p>
        <div className="button-row"><a className="button" href={shortcut(settings.readShortcut)}>開啟已儲存的查詢捷徑</a><a className="button plain" href="#health/update">更新 Apple 健康</a></div>
      </section>
      <GuideButton topic="apple" label="查看 iOS 捷徑教學"/>
    </>}
    {(section === 'goals' || section === 'profile') && <>
      <section className="panel stack" aria-labelledby="profile-heading">
        <div className="between"><h2 id="profile-heading">個人資料與能量估算</h2>{section === 'goals' ? <a className="button" href="#settings/profile">個人資料</a> : <button type="button" className="button" onClick={() => setEditingBody(!editingBody)}>{editingBody ? '完成編輯個人資料' : '編輯個人資料'}</button>}</div>
        {section === 'goals' && <div className="stack">
          <p className="muted settings-personal-line">年齡 {fmtAmount(draft.age,'count','歲')} · 性別 {draft.sex === '未設定' ? '未填寫' : draft.sex}</p>
          <dl className="settings-body-summary">{([
            ['height_cm','身高','公分'],['weight_kg','體重','公斤'],['body_fat_percent','體脂率','%'],
          ] as const).map(([key,label,unit]) => {
            const value = reading(key)
            const source = effective.reading(key).source
            return <div key={key}><dt>{label}</dt><dd>{value == null ? fmt(value,key) : <><span>{fmt(value,key)}</span> <small>{unit}</small></>}</dd>{source && <small>{source}</small>}</div>
          })}</dl>
        </div>}
        {section === 'goals' && <details className="settings-advanced"><summary>完整資料與引用來源 <small>查看身體數據及能量估算依據</small></summary>
          <dl className="settings-readings">{goalBodyKeys.map(key => {
            const source = readingSource(key)
            return <div key={key}><dt>{bodyLabels[key]}{source && <small>{source}</small>}</dt><dd>{key === "bmi" ? <BMIReading value={reading(key)} age={draft.age}/> : fmt(reading(key),key)}</dd></div>
          })}</dl>
          {estimate.source === 'Mifflin–St Jeor 公式' && <p className="muted">BMR：Mifflin–St Jeor 公式。</p>}
          {estimate.tdee != null && !estimate.manualTdee && <p className="muted">TDEE：BMR × {draft.factor}。</p>}
        </details>}
        {section === 'profile' && <dl className="settings-readings">
          <div className={editingBody ? 'profile-inline-edit' : undefined}><dt>年齡（歲）</dt><dd>{editingBody
            ? <NumberField label="年齡（歲）" positive value={draft.age} change={age => patch({age})}/> : fmt(draft.age,'count')}</dd></div>
          <div className={editingBody ? 'profile-inline-edit' : undefined}><dt>性別</dt><dd>{editingBody
            ? <Field label="性別（公式係數）"><select value={draft.sex} onChange={e => patch({sex:e.target.value as Settings['sex']})}><option>未設定</option><option>男</option><option>女</option></select></Field>
            : draft.sex === '未設定' ? '未填寫' : draft.sex}</dd></div>
          {bodyKeys.filter(key => goalBodyKeys.some(goalKey => goalKey === key) || reading(key) != null).map(key => {
            const source = readingSource(key)
            return <div key={key}><dt>{bodyLabels[key]}{source && <small>{source}</small>}</dt><dd>{key === "bmi" ? <BMIReading value={reading(key)} age={draft.age}/> : fmt(reading(key),key)}</dd></div>
          })}
        </dl>}
        {reference == null && <p className="muted">正在讀取已儲存的身體數據。</p>}
        {section === 'goals' && reference != null && needsInput && (missing.length > 0
          ? <Notice>請補充{missing.join('、')}，即可用公式估算每日能量需求。</Notice>
          : <Notice>{estimate.bmr == null ? '目前無法估算 BMR，可在自訂能量消耗填入已知的 BMR。' : '減脂建議需要 TDEE 高於 BMR。請檢查活動程度或手動 TDEE。'}</Notice>)}
        {editingBody && <div className="form-grid settings-body-edit">
          <details className="settings-advanced"><summary>進階手動覆寫</summary><div className="form-grid">{goalBodyKeys.filter(key => key === 'height_cm' || key === 'weight_kg' || (section === 'profile' && key === 'bmr_kcal') || (key !== 'bmr_kcal' && Object.hasOwn(overrides,key))).map(key => {
          const manual = Object.hasOwn(overrides,key)
          return <div className="stack" key={key}>
            {manual && <NumberField label={bodyLabels[key]} positive value={overrides[key]} change={value => editReading(key,value)}/>}
            <button className="button" type="button" onClick={() => {if (manual) {restoreReading(key);showSuggestion()} else editReading(key,reading(key))}}>{(manual ? '恢復自動引用 ' : '手動設定 ') + bodyLabels[key]}</button>
          </div>
        })}</div></details></div>}
      </section>
    </>}
    {section === 'goals' && <>
      <section className="panel stack" aria-labelledby="activity-heading">
        <h2 id="activity-heading">日常活動程度</h2>
        <Field label="平日活動情況"><select value={draft.factor} onChange={e => {patch({factor:Number(e.target.value)});showSuggestion()}}>{factors.map((v,i) => <option key={v} value={v}>{['久坐 · 大多坐著，少有運動','輕度 · 日常走路或偶爾運動','中度 · 每週規律運動','高度 · 幾乎每天運動或工作常需走動','極高度 · 高強度訓練或重體力工作'][i]}</option>)}</select></Field>
        <dl className="settings-energy"><div><dt>基礎代謝率 BMR</dt><dd>{showAmount('calories',estimate.bmr)}</dd><small>{estimate.source === 'Mifflin–St Jeor 公式' ? '公式估算' : estimate.measurement ? '測量數值' : estimate.source}</small></div>
          <div><dt>每日總能量消耗 TDEE</dt><dd>{showAmount('calories',estimate.tdee)}</dd><small>{estimate.manualTdee ? '手動設定' : '依 BMR 與活動程度估算'}</small></div></dl>
        <details className="settings-advanced settings-custom-energy"><summary>自訂能量消耗 <small>手動調整 BMR 與 TDEE 估算值</small></summary>
          <div className="stack">
            <p>留空時使用系統自動取得或估算的數值。</p>
            <NumberField placeholder="未設定，使用自動數值" label="手動 BMR（大卡）" positive value={overrides.bmr_kcal} change={value => editReading('bmr_kcal',value)}/>
            {Object.hasOwn(overrides,'bmr_kcal') && <button type="button" className="button" onClick={() => {restoreReading('bmr_kcal');showSuggestion()}}>恢復自動引用基礎代謝率</button>}
            <NumberField placeholder="未設定，使用自動數值" label="手動 TDEE（大卡）" positive value={draft.tdee} change={tdee => {patch({tdee});showSuggestion()}}/>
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
    {section === 'meals' && <MealSettings meals={draft.meals} change={meals => patch({meals})}/>}
    {section !== 'goals' && <><Warning message={save.error}/>{(section !== 'profile' || editingBody || Object.keys(edits).length > 0) &&
      <div className="button-row settings-save"><button className="button primary" disabled={save.busy}>儲存設定</button></div>}</>}
  </form>
    {exitConfirmation}
  </>
}
function AboutPage() {
  return <div className="stack">
    <section className="panel stack settings-about"><h2>AI 飲食管理</h2><dl className="settings-readings">
      <div><dt>應用程式版本</dt><dd>{version}</dd></div><div><dt>本機資料格式版本</dt><dd>v{DB_VERSION}</dd></div>
    </dl><p className="muted">飲食、健康紀錄與設定儲存在目前裝置。首次開啟並快取完成後，可離線使用。</p></section>
    <section className="panel release-history" aria-label="正式版本更新紀錄">
      {releaseNotes.map(release => {
        const current = release.version === version
        return <details key={release.version} open={current || undefined}>
          <summary>
            <span>V{release.version}</span>{current && <small>目前版本</small>}
            {release.date && <time dateTime={release.date}>{release.date}</time>}
          </summary>
          <ul>{release.changes.map(change => <li key={change}>{change}</li>)}</ul>
        </details>
      })}
    </section>
  </div>
}

export function SettingsPage({settings,notify,refresh}: {settings:Settings,notify:Notify,refresh:()=>void}) {
  const openGuide = useGuide()
  const route = location.hash.split('/')[1]
  const section = route && Object.hasOwn(sections,route) ? route as Section : undefined
  const reference = useLiveQuery(async () => bodyMeasurementIndex(await db.bodyMeasurements.toArray()),[])
  const bodyValue = (key:GoalBodyKey) => effectiveBody(reference ?? emptyMeasurements,settings,today()).reading(key).value
  const bodyPreview = ([['height_cm','公分'],['weight_kg','公斤'],['body_fat_percent','%']] as const)
    .flatMap(([key,unit]) => {const value = bodyValue(key);return value == null ? [] : [bodyLabels[key].split('（')[0] + ' ' + fmtAmount(value,key,unit)]})
  return <div className="settings-page stack">
    {section ? <SettingsHeading title={sections[section]} back/> :
      <SettingsHeading title="設定"/>}
    {!section && <div className="stack settings-hub">
      <section className="panel settings-feature"><h2>個人資料與營養目標</h2>
        <SettingRow section="profile">{bodyPreview.length ? bodyPreview.join(' · ') : '尚未填寫基本身體數據'}</SettingRow>
        <SettingRow section="goals">{settings.plan === '自訂' ? '自訂目標' : settings.plan}</SettingRow>
      </section>
      <section className="panel"><h2>App 偏好設定</h2><SettingRow section="appearance">{{system:'跟隨系統',light:'淺色',dark:'深色'}[settings.theme]}</SettingRow>
        <SettingRow section="meals">排序與顯示</SettingRow>
        <button type="button" className="setting-row" aria-label="重新整理 App" onClick={refresh}>
          <span><strong>重新整理 App</strong><small>重新載入畫面，保留已儲存資料。</small></span><ChevronRight size={18}/>
        </button></section>
      <section className="panel"><h2>健康整合</h2>
        <SettingRow section="shortcuts">飲食寫入及健康查詢</SettingRow></section>
      <section className="panel"><h2>資料管理</h2><SettingRow section="storage">本機匯出、備份與還原</SettingRow></section>
      <section className="panel"><h2>幫助與關於</h2>
        <button type="button" className="setting-row" onClick={() => openGuide()}><span><strong>使用教學</strong></span><ChevronRight size={18}/></button>
        <SettingRow section="about">版本 {version}</SettingRow></section>
    </div>}
    {(section === 'profile' || section === 'goals' || section === 'storage') &&
      <div className="guide-page-actions"><GuideButton topic={section === 'storage' ? 'backup' : 'goals'} chapter={section === 'goals' ? 1 : 0}/></div>}
    {section === 'storage' ? <Storage settings={settings} notify={notify}/> :
      section === 'about' ? <AboutPage/> :
      section && <Preferences key={section} settings={settings} notify={notify} section={section} reference={reference}/>}
  </div>
}

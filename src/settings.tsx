import { useLiveQuery } from "dexie-react-hooks"
import { useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Database, Download, Monitor, Moon, Settings2, Sun, Trash2 } from 'lucide-react'
import {
  bodyLabels, daysIn, errorText, factors, fmt, keys, names, now, recent, settingsSchema, today, total, displayUnit, nutrientColor,
  goalBodyKeys, goalBodyOverrides, latestGoalMeasurements, type GoalBodyKey,
  type Range, type Settings,
} from './domain'
import { activeGoal, energyEstimate, suggestNutrition } from './nutrition-goals'
import { clearDatabase, createBackup, db, inspectBackup, markBackup, MAX_BACKUP, restoreBackup } from './db'
import { clipboardWrite, csv, download, readFile } from './files'
import { Field, Modal, Notice, NumberField, NutrientFields, RangePicker, Warning, useSubmit, type Notify } from './ui'
import shortcutGuide from '../IOS_SHORTCUTS_SETUP.md?raw'
import analysisPrompt from '../CHATGPT_ANALYSIS_PROMPT.md?raw'
import importPrompt from '../CHATGPT_IMPORT_PROMPT.md?raw'

type Section = '外觀與捷徑' | '營養目標' | '餐別' | '資料與備份'
const cleanPhoto = <T extends {photoId:string|null}>({photoId: _photo, ...row}:T) => row
function chineseCsv(rows: Record<string,unknown>[]) {
  const labels: Record<string,string> = {kind:'類型',date:'日期',time:'時間',food:'食物名稱',meal:'餐別',quantity:'份量',unit:'單位',source:'資料來源',notes:'備註',advice:'飲食建議',status:'記錄狀態',estimated:'估算值',...bodyLabels}
  for (const key of keys) labels[key] = names[key] + '（' + displayUnit(key) + '）'
  return csv(rows.map(row => Object.fromEntries(Object.entries(row).map(([key,val]) => [labels[key] ?? key,val]))), rows.length ? undefined : ['日期'])
}
function doubleConfirm(first:string, second:string) {return window.confirm(first) && window.confirm(second)}
function Storage({settings,notify,analysis}: {settings:Settings,notify:Notify,analysis:()=>void}) {
  const [file,setFile] = useState<{name:string,raw:string,createdAt:string,count:number,hasPhotos:boolean}>()
  const [storage,setStorage] = useState('')
  const [mode,setMode] = useState<'merge'|'replace'>('merge')
  const [problem,setProblem] = useState('')
  const [busy,setBusy] = useState(false)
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
  return <div className="stack">
    <section className="panel stack"><h2>備份與還原</h2><p className="muted">最近備份　{settings.backupAt ? new Date(settings.backupAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'}) : '尚未備份'}</p>
      <div className="button-row"><button className="button primary" disabled={busy} onClick={() => void backup(true)}><Download size={17}/>下載含照片備份</button><button className="button" disabled={busy} onClick={() => void backup(false)}>下載輕量備份</button></div>
      <Notice>備份含私人健康資料，請妥善保管。清除網站資料、更換網址或裝置儲存空間管理都可能移除 IndexedDB 資料。</Notice>
      <Field label="App 開啟時的備份提醒間隔（天）"><input type="number" min="1" max="365" defaultValue={settings.backupDays} onBlur={e => {
        const days = Number(e.target.value)
        if (!Number.isInteger(days) || days < 1 || days > 365) {setProblem('請輸入 1 到 365 的整數');return}
        void db.userSettings.put({...settings,backupDays:days}).catch(e => setProblem(errorText(e)))
      }}/></Field>
      <label className="button file-control">選擇備份檔案<input aria-label="選擇備份檔案" disabled={busy} type="file" accept=".json,application/json" onChange={e => {
        const selected = e.currentTarget.files?.[0];e.currentTarget.value = '';setFile(undefined)
        if (selected) void run(async () => {
          const raw = await readFile(selected,MAX_BACKUP), parsed = inspectBackup(raw)
          setFile({name:selected.name,raw,createdAt:parsed.created_at,count:Object.values(parsed.data).reduce((sum,rows) => sum + rows.length,0),hasPhotos:parsed.data.photos.length > 0})
        })
      }}/></label>
      {file && <div className="inner-panel stack"><strong>{file.name}</strong><small>建立於 {new Date(file.createdAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})} · {file.count} 筆資料</small>
        <Field label="還原模式"><select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="merge">合併資料（現有主鍵優先）</option><option value="replace">完整覆蓋</option></select></Field>
        <button className="button primary" disabled={busy} onClick={() => {
          const photoWarning = file.hasPhotos ? '' : '此備份沒有照片，覆蓋後現有照片會移除。'
          if (mode === 'replace' && !doubleConfirm('完整覆蓋將清除目前資料。' + photoWarning + '請先下載現有備份。確定繼續？','第二次確認：以選定備份覆蓋所有本機資料？')) return
          void run(async () => {await restoreBackup(file.raw,mode);setFile(undefined);notify('備份已還原')})
        }}>還原備份</button></div>}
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
        setStorage(!navigator.storage?.persist ? '瀏覽器未提供持久儲存選項' : await navigator.storage.persist() ? '瀏覽器已授予持久儲存' : '瀏覽器未授予持久儲存')
      })}>申請持久儲存</button>
    </div>{storage && <p role="status">{storage}</p>}
      <p className="muted">IndexedDB 保存於本機瀏覽器。App 未另行加密資料庫。</p>
      <button className="button danger" disabled={busy} onClick={() => {
        if (doubleConfirm('清除資料會移除本機飲食、健康資料、照片與設定。請先備份。繼續？','第二次確認：立即清除所有本機資料？')) void run(async () => {await clearDatabase();setFile(undefined);notify('本機資料已清除')})
      }}><Trash2 size={17}/>清除所有資料</button>
    </section><Warning message={problem}/>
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
  return <Modal title="匯出供 AI 分析" close={close}>
    <div className="stack"><RangePicker range={range} change={r => {setRange(r);setPreview(undefined)}} forExport/>
      <div className="button-row">{(['food','body','apple'] as const).map((key,i) => <label className="check" key={key}><input type="checkbox" checked={types[key]} onChange={e => {setTypes({...types,[key]:e.target.checked});setPreview(undefined)}}/>{['飲食','身體數據','Apple 健康'][i]}</label>)}</div>
      <Notice>匯出內容由你自行保管或分享。照片不會包含在分析匯出中。分享前請檢查名稱、備註與健康資料。</Notice>
      <button className="button primary" disabled={make.busy || !Object.values(types).some(Boolean)} onClick={() => void make.submit()}>產生匯出預覽</button>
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

function Preferences({settings,notify,section}:{settings:Settings,notify:Notify,section:Section}) {
  const [edits,setEdits] = useState<Partial<Settings>>({})
  const draft = {...settings,...edits}
  const [guide,setGuide] = useState<'shortcuts'|'import'>()
  const patch = (value:Partial<Settings>) => setEdits(previous => ({...previous,...value}))
  const persist = async (candidate:Settings) => {
    const validated = settingsSchema.parse(candidate)
    await db.transaction('rw',db.userSettings,async () => {
      const current = await db.userSettings.get('settings') ?? settings
      const patch = section === '外觀與捷徑' ? {theme:validated.theme,writeShortcut:validated.writeShortcut,readShortcut:validated.readShortcut}
        : section === '餐別' ? {meals:validated.meals}
        : {age:validated.age,sex:validated.sex,height:validated.height,weight:validated.weight,factor:validated.factor,bmr:validated.bmr,tdee:validated.tdee,plan:validated.plan,goals:validated.goals,addedSugar:validated.addedSugar,notes:validated.notes,bodyOverrides:validated.bodyOverrides}
      const changedGoals = section === '營養目標' && (validated.plan !== current.plan || keys.some(key => validated.goals[key] !== current.goals[key]) || validated.addedSugar !== current.addedSugar)
      await db.userSettings.put({...current,...patch,...(changedGoals ? {goalsSince:today()} : {})})
    })
    notify('設定已儲存')
  }
  const save = useSubmit(() => persist(draft))
  const reference = useLiveQuery(async () => latestGoalMeasurements(await db.bodyMeasurements.toArray()),[])
  const [view,setView] = useState<"current"|"suggested">("current")
  const [editingGoals,setEditingGoals] = useState(false)
  const [editingBody,setEditingBody] = useState(false)
  const [previewEdits,setPreviewEdits] = useState<{basis:string,values:Partial<Settings['goals']>}>()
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
  return <form className="panel stack" onSubmit={section === '營養目標' ? saveGoals.submit : save.submit}>
    {section === '外觀與捷徑' && <>
      <h2>外觀</h2><div className="segments">{([
        ['system','跟隨系統',Monitor],['light','淺色',Sun],['dark','深色',Moon],
      ] as const).map(([key,label,Icon]) => <button type="button" key={key} aria-pressed={draft.theme === key} onClick={() => patch({theme:key})}><Icon size={16}/>{label}</button>)}</div>
      <h2>Apple 健康捷徑</h2><div className="form-grid"><Field label="飲食寫入捷徑名稱"><input required value={draft.writeShortcut} onChange={e => patch({writeShortcut:e.target.value})}/></Field>
        <Field label="健康查詢捷徑名稱"><input required value={draft.readShortcut} onChange={e => patch({readShortcut:e.target.value})}/></Field></div>
      <div className="button-row"><button type="button" className="button" onClick={() => setGuide('shortcuts')}><BookOpen size={17}/>查看 iOS 捷徑教學</button>
        <button type="button" className="button" onClick={() => setGuide('import')}><BookOpen size={17}/>查看 AI 營養分析提示詞</button></div>
      <details><summary>iPhone 主畫面安裝</summary><p>以 Safari 開啟部署後的 HTTPS 網址，點選分享，再選擇「加入主畫面」。第一次開啟時等待離線資源快取完成。</p></details>
      {guide && <Modal title={guide === 'shortcuts' ? 'iOS 捷徑教學' : 'AI 營養分析提示詞'} close={() => setGuide(undefined)}><pre className="preview-text">{guide === 'shortcuts' ? shortcutGuide : importPrompt}</pre></Modal>}
    </>}
    {section === '營養目標' && <>
      <section className="stack" aria-labelledby="profile-heading">
        <div className="between"><h2 id="profile-heading">個人資料與能量估算</h2><button type="button" className="button" onClick={() => setEditingBody(!editingBody)}>{editingBody ? '完成編輯個人資料' : '編輯個人資料'}</button></div>
        <dl className="detail-grid">
          {goalBodyKeys.map(key => <div key={key}><dt>{bodyLabels[key]}</dt><dd>{fmt(key === 'bmr_kcal' ? estimate.bmr : reading(key))}</dd></div>)}
          <div><dt>每日總能量消耗 TDEE（大卡）</dt><dd>{fmt(estimate.tdee)}</dd></div>
        </dl>
        {reference == null && <p className="muted">正在讀取已儲存的身體數據。</p>}
        {reference != null && needsInput && (missing.length > 0
          ? <Notice>請補充{missing.join('、')}，即可用公式估算每日能量需求。</Notice>
          : <Notice>{estimate.bmr == null ? '目前無法用這組資料估算 BMR，可在進階設定填入已知的 BMR。' : '減脂建議需要 TDEE 高於 BMR。請檢查活動程度或手動 TDEE。'}</Notice>)}
        {!editingBody && reference != null && needsInput && missing.length > 0 && <div className="form-grid">
          {missing.includes('成人年齡') && <NumberField label="年齡（歲）" positive value={draft.age} change={age => {patch({age});showSuggestion()}}/>}
          {missing.includes('性別') && <Field label="性別（公式係數）"><select value={draft.sex} onChange={e => {patch({sex:e.target.value as Settings['sex']});showSuggestion()}}><option>未設定</option><option>男</option><option>女</option></select></Field>}
          {(['height_cm','weight_kg'] as const).filter(key => !reading(key)).map(key => <NumberField key={key} label={bodyLabels[key]} positive value={reading(key)} change={value => editReading(key,value)}/>)}
        </div>}
        {editingBody && <div className="form-grid">{identityFields}{goalBodyKeys.filter(key => key !== 'bmr_kcal').map(key => {
          const manual = Object.hasOwn(overrides,key)
          return <div className="stack" key={key}>
            {manual && <NumberField label={bodyLabels[key]} positive value={reading(key)} change={value => editReading(key,value)}/>}
            <button className="button" type="button" onClick={() => {if (manual) {restoreReading(key);showSuggestion()} else editReading(key,reading(key))}}>{(manual ? '恢復自動引用 ' : '手動設定 ') + bodyLabels[key]}</button>
          </div>
        })}</div>}
        <details><summary>進階設定</summary>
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
      <section className="stack" aria-labelledby="plan-heading">
        <h2 id="plan-heading">飲食管理目標</h2>
        <Field label="目標計畫"><select value={draft.plan} onChange={e => {patch({plan:e.target.value as Settings['plan']});showSuggestion()}}><option value="單純飲食紀錄">單純飲食紀錄</option>{draft.plan === '自訂' && <option>自訂</option>}<option>維持體重</option><option value="溫和減脂">減脂</option><option>增肌</option></select></Field>
        <Field label="日常活動程度"><select value={draft.factor} onChange={e => {patch({factor:Number(e.target.value)});showSuggestion()}}>{factors.map((v,i) => <option key={v} value={v}>{['久坐 · 大多坐著，少有運動','輕度 · 日常走路或偶爾運動','中度 · 每週規律運動','高度 · 幾乎每天運動或工作常需走動','極高度 · 高強度訓練或重體力工作'][i]}</option>)}</select></Field>
      </section>
      <section className="stack" aria-labelledby="nutrition-heading">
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
        </> : <dl>
          {keys.map(key => <div className="between nutrient-line" key={key}><dt style={{borderInlineStartColor:nutrientColor(key)}}>{key === 'sugar' ? '總糖（參考）' : names[key]}</dt><dd>{fmt(listed[key])} {displayUnit(key)}</dd></div>)}
          <div className="between nutrient-line"><dt>添加糖（參考）</dt><dd>{fmt(draft.addedSugar)} 公克</dd></div>
        </dl>}
        <p className="muted">飲食紀錄中的糖是總糖。添加糖參考值獨立保存，需有添加糖紀錄才能比較。</p>
        <details><summary>健康管理備註（選填）</summary><Field label="健康管理備註"><textarea value={draft.notes} onChange={e => patch({notes:e.target.value})}/></Field></details>
        <Warning message={saveGoals.error}/>
        <div className="button-row"><button className="button primary" disabled={saveGoals.busy || (view === 'suggested' && modeNeedsEnergy && !preview)}>確認並儲存營養目標</button><button type="button" className="button" disabled={saveGoals.busy} onClick={cancelGoals}>取消變更</button></div>
      </section>
    </>}
    {section === '餐別' && <>
      <h2>餐別排序與顯示</h2><p className="muted">隱藏餐別會從新增選項移除，歷史紀錄保留原有名稱。</p>
      {draft.meals.map((m,i) => <div className="meal-config" key={i}>
        <Field label={'餐別 ' + (i + 1)}><input required value={m.name} onChange={e => patch({meals:draft.meals.map((row,j) => j === i ? {...row,name:e.target.value} : row)})}/></Field>
        <label className="check"><input type="checkbox" checked={m.hidden} onChange={e => patch({meals:draft.meals.map((row,j) => j === i ? {...row,hidden:e.target.checked} : row)})}/>隱藏</label>
        {([-1,1] as const).map(offset => <button type="button" className="icon-button" key={offset} disabled={i + offset < 0 || i + offset >= draft.meals.length}
          aria-label={m.name + (offset < 0 ? '上移' : '下移')} onClick={() => {const meals = [...draft.meals];[meals[i],meals[i+offset]] = [meals[i+offset],meals[i]];patch({meals})}}>
          {offset < 0 ? <ArrowUp size={18}/> : <ArrowDown size={18}/>}</button>)}
      </div>)}
      <button type="button" className="button" disabled={draft.meals.length >= 30} onClick={() => patch({meals:[...draft.meals,{name:'',hidden:false}]})}>新增餐別</button>
    </>}
    {section !== '營養目標' && <><Warning message={save.error}/><button className="button primary" disabled={save.busy}>儲存設定</button></>}
  </form>
}
export function SettingsPage({settings,notify}: {settings:Settings,notify:Notify}) {
  const [section,setSection] = useState<Section>(location.hash.endsWith("/goals") ? "營養目標" : "外觀與捷徑")
  const [analysis,setAnalysis] = useState(false)
  return <>
    <header className="page-heading"><div><div className="section-tag"><Settings2 size={15}/>設定</div><h1>設定</h1><p>管理顯示、營養目標、捷徑與本機資料</p></div></header>
    <div className="stack">
      <div className="segments">{(['外觀與捷徑','營養目標','餐別','資料與備份'] as const).map(s => <button key={s} aria-pressed={section === s} onClick={() => setSection(s)}>{s}</button>)}</div>
      {section === '資料與備份' ? <Storage settings={settings} notify={notify} analysis={() => setAnalysis(true)}/> :
        <Preferences key={section} settings={settings} notify={notify} section={section}/>}
    </div>
    {analysis && <AnalysisExport close={() => setAnalysis(false)} settings={settings} notify={notify}/>}
  </>
}

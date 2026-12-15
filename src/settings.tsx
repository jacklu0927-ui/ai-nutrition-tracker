import { useLiveQuery } from "dexie-react-hooks"
import { useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Database, Download, Monitor, Moon, Settings2, Sun, Trash2 } from 'lucide-react'
import {
  bodyLabels, daysIn, energy, errorText, factors, fmt, keys, names, now, recent, settingsSchema, today, total, displayUnit,
  type Range, type Settings,
} from './domain'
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
  const [file,setFile] = useState<{name:string,raw:string,createdAt:string,count:number}>()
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
          setFile({name:selected.name,raw,createdAt:parsed.created_at,count:Object.values(parsed.data).reduce((sum,rows) => sum + rows.length,0)})
        })
      }}/></label>
      {file && <div className="inner-panel stack"><strong>{file.name}</strong><small>建立於 {new Date(file.createdAt).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})} · {file.count} 筆資料</small>
        <Field label="還原模式"><select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="merge">合併資料（現有主鍵優先）</option><option value="replace">完整覆蓋</option></select></Field>
        <button className="button primary" disabled={busy} onClick={() => {
          if (mode === 'replace' && !doubleConfirm('完整覆蓋將清除目前資料。請先下載現有備份。確定繼續？','第二次確認：以選定備份覆蓋所有本機資料？')) return
          void run(async () => {await restoreBackup(file.raw,mode);setFile(undefined);notify('備份已還原')})
        }}>還原備份</button></div>}
    </section>
    <section className="panel stack"><h2>資料匯出</h2><div className="button-row">
      <button className="button" disabled={busy} onClick={() => void exportCSV('food')}>飲食 CSV</button><button className="button" disabled={busy} onClick={() => void exportCSV('health')}>健康數據 CSV</button>
      <button className="button primary" onClick={analysis}>匯出給 ChatGPT 分析</button>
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
      return {schema_version:1, type:'nutrition_analysis', timezone:'Asia/Taipei',range,goals:settings.goals,daily,body,apple}
    })
    const summary = ['飲食與健康摘要',range.start + ' 至 ' + range.end,
      ...Object.entries(data.goals).filter(([,v]) => v != null).map(([k,v]) => names[k as keyof typeof names] + '設定值 ' + fmt(v)),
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
  return <Modal title="匯出給 ChatGPT 分析" close={close}>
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
      <details><summary>ChatGPT 分析提示詞</summary><pre className="preview-text">{analysisPrompt}</pre></details>
      <Warning message={make.error || problem}/>
    </div>
  </Modal>
}

function Preferences({settings,notify,section}:{settings:Settings,notify:Notify,section:Section}) {
  const [draft,setDraft] = useState(settings)
  const [guide,setGuide] = useState<'shortcuts'|'import'>()
  const patch = (value:Partial<Settings>) => setDraft(previous => ({...previous,...value}))
  const save = useSubmit(async () => {
    const validated = settingsSchema.parse(draft)
    await db.transaction('rw',db.userSettings,async () => {
      const current = await db.userSettings.get('settings') ?? settings
      const patch = section === '外觀與捷徑' ? {theme:validated.theme,writeShortcut:validated.writeShortcut,readShortcut:validated.readShortcut}
        : section === '餐別' ? {meals:validated.meals}
        : {age:validated.age,sex:validated.sex,height:validated.height,weight:validated.weight,factor:validated.factor,bmr:validated.bmr,tdee:validated.tdee,plan:validated.plan,goals:validated.goals,addedSugar:validated.addedSugar,notes:validated.notes}
      await db.userSettings.put({...current,...patch})
    })
    notify('設定已儲存')
  })
  const bodies = useLiveQuery(() => db.bodyMeasurements.orderBy("date").reverse().toArray().then(rows => rows.sort((a,b) => (b.date + (b.time ?? "")).localeCompare(a.date + (a.time ?? "")))),[])
  const [useMeasured,setUseMeasured] = useState(false)
  const [suggestion,setSuggestion] = useState<Settings["goals"]>()
  const [suggestedSugar,setSuggestedSugar] = useState<number|null>(null)
  const referenceKeys = ["height_cm","weight_kg","body_fat_percent","bmi","bmr_kcal","waist_cm"] as const
  const reference = Object.fromEntries(referenceKeys.map(key => [key,bodies?.find(row => row[key] != null)])) as Partial<Record<typeof referenceKeys[number],NonNullable<typeof bodies>[number]>>
  const calculated = energy(draft.age,draft.sex,draft.height,draft.weight,draft.factor)
  const bmr = draft.bmr ?? calculated.bmr
  const tdee = draft.tdee ?? (bmr && bmr > 0 ? Math.round(bmr * draft.factor) : null)
  return <form className="panel stack" onSubmit={save.submit}>
    {section === '外觀與捷徑' && <>
      <h2>外觀</h2><div className="segments">{([
        ['system','跟隨系統',Monitor],['light','淺色',Sun],['dark','深色',Moon],
      ] as const).map(([key,label,Icon]) => <button type="button" key={key} aria-pressed={draft.theme === key} onClick={() => patch({theme:key})}><Icon size={16}/>{label}</button>)}</div>
      <h2>Apple 健康捷徑</h2><div className="form-grid"><Field label="飲食寫入捷徑名稱"><input required value={draft.writeShortcut} onChange={e => patch({writeShortcut:e.target.value})}/></Field>
        <Field label="健康查詢捷徑名稱"><input required value={draft.readShortcut} onChange={e => patch({readShortcut:e.target.value})}/></Field></div>
      <div className="button-row"><button type="button" className="button" onClick={() => setGuide('shortcuts')}><BookOpen size={17}/>查看 iOS 捷徑教學</button>
        <button type="button" className="button" onClick={() => setGuide('import')}><BookOpen size={17}/>查看 ChatGPT 匯入提示詞</button></div>
      <details><summary>iPhone 主畫面安裝</summary><p>以 Safari 開啟部署後的 HTTPS 網址，點選分享，再選擇「加入主畫面」。第一次開啟時等待離線資源快取完成。</p></details>
      {guide && <Modal title={guide === 'shortcuts' ? 'iOS 捷徑教學' : 'ChatGPT 匯入提示詞'} close={() => setGuide(undefined)}><pre className="preview-text">{guide === 'shortcuts' ? shortcutGuide : importPrompt}</pre></Modal>}
    </>}
    {section === '營養目標' && <>
      <h2>基本資料與能量估算</h2>
      <div className="form-grid">
        <NumberField label="年齡（歲）" positive value={draft.age} change={age => patch({age})}/><Field label="性別（公式係數）"><select value={draft.sex} onChange={e => patch({sex:e.target.value as Settings['sex']})}><option>未設定</option><option>男</option><option>女</option></select></Field>
        <NumberField label="身高（cm）" positive value={draft.height} change={height => patch({height})}/><NumberField label="體重（kg）" positive value={draft.weight} change={weight => patch({weight})}/>
        <Field label="日常活動程度"><select value={draft.factor} onChange={e => patch({factor:Number(e.target.value)})}>{factors.map((v,i) => <option key={v} value={v}>{['久坐','輕度','中度','高度','非常高度'][i]} · × {v}</option>)}</select></Field>
        <Field label="目標計畫"><select value={draft.plan} onChange={e => patch({plan:e.target.value as Settings['plan']})}><option>自訂</option><option>維持體重</option><option>溫和減脂</option><option>增肌</option></select></Field>
        <NumberField label="手動 BMR（kcal）" positive value={draft.bmr} change={bmr => patch({bmr})}/><NumberField label="手動 TDEE（kcal）" positive value={draft.tdee} change={tdee => patch({tdee})}/>
      </div>
      <Notice>Mifflin–St Jeor 成人估算。BMR = 10 × 體重（kg）＋ 6.25 × 身高（cm）− 5 × 年齡＋性別係數（男 +5、女 −161）。TDEE = BMR × {draft.factor}。公式估算 BMR {fmt(calculated.bmr)}，目前採用 TDEE {fmt(tdee)} kcal。</Notice>
      <details open><summary>依健康數據產生建議目標</summary>
        <p className="muted">年齡 {draft.age ?? '未設定'}、性別 {draft.sex} 取自個人設定。建議使用指定活動係數估算。</p>
        {referenceKeys.map(key => {const row = reference[key];return row && <p key={key} className="muted">{bodyLabels[key]} {fmt(row[key])} · {row.date} · {row.source}</p>})}
        {draft.notes && <p className="muted">健康管理備註　{draft.notes}</p>}
        <label className="check"><input type="checkbox" checked={useMeasured} disabled={!(reference.bmr_kcal?.bmr_kcal || draft.bmr)} onChange={e => setUseMeasured(e.target.checked)}/>採用已確認的 BMR</label>
        <button type="button" className="button" disabled={!bodies || draft.plan === '自訂'} onClick={() => {
          const formula = energy(draft.age,draft.sex,reference.height_cm?.height_cm ?? draft.height,reference.weight_kg?.weight_kg ?? draft.weight,draft.factor)
          const base = useMeasured ? reference.bmr_kcal?.bmr_kcal ?? draft.bmr : formula.bmr
          if (!base || base <= 0 || (draft.age != null && draft.age < 18)) {notify('請補充成人身高、體重、年齡和性別，或確認測量的 BMR。');return}
          const maintenance = base * draft.factor
          const calories = Math.round(draft.plan === '溫和減脂' ? Math.max(base,maintenance * 0.9) : draft.plan === '增肌' ? maintenance * 1.08 : maintenance)
          const protein = Math.round(calories * (draft.plan === '增肌' ? .25 : .20) / 4)
          const fat = Math.round(calories * .30 / 9)
          const carbs = Math.round((calories - protein * 4 - fat * 9) / 4)
          setSuggestedSugar(Math.floor(calories * .10 / 4))
          setSuggestion({...draft.goals,calories,protein,fat,carbs,saturated_fat:Math.floor(calories*.10/9),fiber:25,sodium:2000})
        }}>{bodies ? '預覽建議目標' : '載入身體測量中'}</button>
        {suggestion && <div className="stack"><p className="muted">{useMeasured ? '以確認的 BMR 估算 TDEE' : '以 Mifflin–St Jeor 公式估算 BMR 與 TDEE'}。可先修改以下建議，再確認套用至表單。</p>
          <NutrientFields value={suggestion} change={values => setSuggestion({...suggestion,...values})}/>
          <NumberField label="添加糖參考值（公克）" value={suggestedSugar} change={setSuggestedSugar}/>
          <button type="button" className="button" onClick={() => {patch({goals:suggestion,addedSugar:suggestedSugar});setSuggestion(undefined)}}>套用至表單</button>
        </div>}
      </details>
      <h2>每日營養設定</h2><NumberField label="添加糖參考值（公克）" value={draft.addedSugar} change={addedSugar => patch({addedSugar})}/><p className="muted">飽和脂肪與鈉採上限，總糖採參考值。活動消耗僅在健康頁呈現。</p>
      <NutrientFields value={draft.goals} change={values => patch({goals:{...draft.goals,...values}})}/>
      <Field label="健康管理備註"><textarea value={draft.notes} onChange={e => patch({notes:e.target.value})}/></Field>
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
    <Warning message={save.error}/><button className="button primary" disabled={save.busy}>儲存設定</button>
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

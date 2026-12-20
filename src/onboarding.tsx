import {Activity,ArrowLeft,Camera,Check,ClipboardList,Database,Dumbbell,HeartPulse,Leaf,Ruler,Scale,ShieldCheck,TrendingDown,TrendingUp,Weight} from 'lucide-react'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {useLiveQuery} from 'dexie-react-hooks'
import {db} from './db'
import {displayBMI} from './body-changes'
import {defaults,displayUnit,errorText,factors,fmtAmount,keys,names,num,type Settings} from './domain'
import {aiFoodSteps,guideTopics} from './guide-content'
import {describeOnboarding,onboardingSettings,storeOnboarding,type OnboardingDraft} from './onboarding-model'
import {useReloadDraft} from './reload-guard'
import {Field,Modal,NumberField,NutrientFields,Notice,Warning,useSubmit} from './ui'

const titles = ['AI 飲食管理','個人基本資料','身高與體重','選擇飲食目標','日常活動量','個人化營養目標','AI 飲食紀錄','資料儲存與健康整合']
const plans = [['溫和減脂','減脂'],['增肌','增肌'],['維持體重','維持體重'],['單純飲食紀錄','單純記錄飲食']] as const
const activity = ['久坐','輕度活動','中度活動','高度活動','極高活動']
const subtitles = ['', '這些資料可用於估算基礎代謝率，現在也可以留空。', '輸入目前身高與體重，日後可在個人資料更新。', '選擇最符合你目前需求的方向。', '用來估算你每天大約消耗多少熱量。', '預覽依你的資料算出的目標，再決定如何使用。', '從照片或文字開始，核對 AI 結果後再儲存。', '確認設定，了解離線使用及備份方式。']
const planDetails = [[TrendingDown,'調整攝取，管理體重與體脂。'],[Dumbbell,'搭配阻力訓練與適當營養。'],[Scale,'維持目前體重與飲食平衡。'],[ClipboardList,'先了解飲食習慣，無須設定營養目標。'],[Activity,'沿用已有的營養目標。']] as const
const activityDetails = ['大部分時間坐著，較少運動。','日常走動或偶爾運動。','每週規律運動。','經常運動或工作常需走動。','高強度訓練或重體力工作。']
const targetName = (key:typeof keys[number]) => key === 'sugar' ? '總糖' : names[key]

export function Onboarding({initial,onDone}:{initial:OnboardingDraft;onDone:()=>void}) {
  const [draft,setDraft] = useState(initial)
  const [problem,setProblem] = useState('')
  const loaded = useLiveQuery(async () => ({settings:await db.userSettings.get('settings') ?? defaults,rows:await db.bodyMeasurements.toArray()}),[])
  const shown = describeOnboarding(loaded?.settings ?? defaults,loaded?.rows ?? [],draft)
  const settings = loaded?.settings ?? defaults
  const {step} = draft
  const recording = shown.plan === '單純飲食紀錄'
  const mismatch = draft.choice === 'keep' && shown.plan !== settings.plan
  const heading = useRef<HTMLHeadingElement>(null)
  useReloadDraft(Object.keys(draft.personal).length > 0 || draft.plan != null || draft.choice === 'suggest' || draft.custom != null)

  useEffect(() => {
    heading.current?.closest('.onboarding-scroll')?.scrollTo(0,0)
    heading.current?.focus({preventScroll:true})
  },[step])
  function update(next:Partial<OnboardingDraft>) {
    const updated = {...draft,...next}
    setDraft(updated)
    try {storeOnboarding(updated);setProblem('')} catch {setProblem('暫時無法保留引導進度。你仍可繼續設定。')}
  }
  const personal = (values:OnboardingDraft['personal']) => update({personal:{...draft.personal,...values}})
  const submit = useSubmit(async () => {
    await db.transaction('rw',db.userSettings,async () => {
      const current = await db.userSettings.get('settings') ?? defaults
      await db.userSettings.put(onboardingSettings(current,draft,shown))
    })
    storeOnboarding('completed')
    onDone()
  })
  const skip = () => {
    if (submit.busy) return
    try {storeOnboarding('completed');onDone()} catch (error) {setProblem(errorText(error))}
  }
  function next(e:FormEvent) {
    e.preventDefault()
    if (step === 7) {void submit.submit();return}
    if (step === 5 && mismatch && !draft.keepConfirmed) return
    update({step:step === 3 && recording ? 5 : step+1})
  }
  const back = () => {
    if (submit.busy) return
    if (step === 0) skip()
    else update({step:step === 5 && recording ? 3 : step-1})
  }
  const editSize = (key:'height'|'weight',value:string) => personal({[key]:num(value)})
  const size = (key:'height'|'weight') => {
    const reading = shown.body.reading(key === 'height' ? 'height_cm' : 'weight_kg')
    return Object.hasOwn(draft.personal,key) ? draft.personal[key] ?? '' : reading.value ?? ''
  }
  const choice = (value:OnboardingDraft['choice'],label:string) => <label key={value} className="onboarding-choice">
    <input type="radio" name="target-choice" checked={draft.choice === value} onChange={() => update({choice:value,keepConfirmed:false})}/>{label}
  </label>
  const setPlan = (plan:Settings['plan']) => update({plan,choice:draft.returning ? 'keep' : plan === '單純飲食紀錄' ? 'record' : 'later',keepConfirmed:false,custom:undefined})
  const shownTitle = step === 0 ? draft.returning ? '歡迎回來' : '歡迎使用 AI 飲食管理' : titles[step]
  return <Modal title="個人化引導" page pageChrome={false} close={back}>
    <form className="onboarding" onSubmit={next}>
      <div className="onboarding-nav">
        <div className="onboarding-tools">
          {step ? <button type="button" className="icon-button" aria-label="上一步" onClick={back}><ArrowLeft size={21}/></button> : <Leaf size={24} aria-hidden="true"/>}
          <span role="status" aria-label={"第 " + (step+1) + " 步，共 8 步"}>{step+1}／8</span>
          <button type="button" className="button plain" disabled={submit.busy} onClick={skip}>略過引導</button>
        </div>
        <div className="onboarding-progress" role="progressbar" aria-label="個人化引導進度" aria-valuenow={step+1} aria-valuemin={0} aria-valuemax={8}>
          {titles.map((title,index) => <span key={title} data-filled={index <= step}/>)}
        </div>
      </div>
      <div className="onboarding-scroll">
      <div className="onboarding-content stack" data-step={step}>
      {step === 0 && <figure className="onboarding-hero">
        <svg viewBox="0 0 248 150" role="img" aria-label="營養進度示意圖">
          <circle className="hero-disc" cx="124" cy="73" r="60"/>
          <circle className="hero-track" cx="124" cy="73" r="45" fill="none" strokeWidth="11"/>
          <circle className="hero-fill" cx="124" cy="73" r="45" fill="none" strokeWidth="11" strokeLinecap="round" strokeDasharray="203 283" transform="rotate(-90 124 73)"/>
          <path className="hero-fill" d="m107 74 12 12 23-25" fill="none" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
          <rect className="hero-label" x="164" y="13" width="75" height="35" rx="10"/><text x="201.5" y="27">熱量</text><text x="201.5" y="41" className="hero-value">1,650 大卡</text>
          <rect className="hero-label" x="9" y="105" width="75" height="35" rx="10"/><text x="46.5" y="119">蛋白質</text><text x="46.5" y="133" className="hero-value">85 g</text>
        </svg>
        <figcaption>營養進度示意</figcaption>
      </figure>}
      <header className="onboarding-heading">
        <h1 tabIndex={-1} ref={heading}>{shownTitle}</h1>
        <p>{step === 0 ? draft.returning ? '花一點時間確認個人資料與飲食目標。' : '從每天的飲食開始，更了解自己的身體。' : subtitles[step]}</p>
      </header>
      {step === 0 && <section className="onboarding-feature-list">
        <p><Camera size={19}/>AI 輔助飲食紀錄</p>
        <p><TrendingUp size={19}/>掌握營養與身體變化</p>
        <p><ShieldCheck size={19}/>資料由自己掌握</p>
        {draft.returning && <small>原有飲食與健康紀錄、設定及正式營養目標會保留。確認後才會套用你選擇的變更。</small>}
      </section>}
      {step === 1 && <section className="stack">
        <fieldset className="onboarding-options"><legend>生理性別</legend>
          {(['男','女','未設定'] as const).map(sex => <label className="onboarding-choice" key={sex}>
            <strong>{sex === '未設定' ? '暫不設定' : sex === '男' ? '男性' : '女性'}</strong>
            <input type="radio" name="sex" aria-label={sex} checked={shown.profile.sex === sex} onChange={() => personal({sex})}/>
          </label>)}
        </fieldset>
        <Field label="年齡（歲）"><input type="number" min={1} max={130} step={1} inputMode="numeric" value={shown.profile.age ?? ''} onChange={e => personal({age:num(e.target.value)})}/></Field>
        <p className="muted">欄位可留空。填寫後可用於現有的能量估算。</p>
      </section>}
      {step === 2 && <section className="panel stack">
        <div className="onboarding-measure"><Ruler aria-hidden="true" size={23}/><Field label="身高（cm）"><input type="number" min={40} max={300} step="any" inputMode="decimal" value={size('height')} onChange={e => editSize('height',e.target.value)}/></Field></div>
        <div className="onboarding-measure"><Weight aria-hidden="true" size={23}/><Field label="體重（kg）"><input type="number" min={2} max={700} step="any" inputMode="decimal" value={size('weight')} onChange={e => editSize('weight',e.target.value)}/></Field></div>
        <div className="onboarding-bmi"><span>目前 BMI</span><strong>{displayBMI(shown.body.reading('bmi').value)}</strong></div>
        <p className="muted">目前數值沿用有效測量及手動覆寫。這裡修改的身高與體重會作為備用值，既有來源仍照原有優先順序選用。</p>
      </section>}
      {step === 3 && <fieldset className="onboarding-options"><legend>飲食模式</legend>
        {(settings.plan === '自訂' ? [...plans,['自訂','保留自訂模式'] as const] : plans).map(([value,label],index) => {
          const [Icon,caption] = planDetails[index]
          return <label key={value} className="onboarding-choice"><Icon size={22} aria-hidden="true"/><span><strong>{label}</strong><small>{caption}</small></span><input type="radio" name="plan" aria-label={label} checked={shown.plan === value} onChange={() => setPlan(value)}/></label>
        })}
        <p className="muted">增肌為既有的增重營養模式，實際肌肉變化仍與訓練等因素有關。</p>
      </fieldset>}
      {step === 4 && <fieldset className="panel stack"><legend>平日活動情況</legend>
        {factors.map((value,index) => <label className="onboarding-choice" key={value}><span><strong>{activity[index]}</strong><small>{activityDetails[index]}</small></span><input type="radio" name="factor" aria-label={activity[index]} checked={shown.profile.factor === value} onChange={() => personal({factor:value})}/></label>)}
      </fieldset>}
      {step === 5 && <div className="stack">
        <section className="panel stack">
          <div className="onboarding-energy"><div><small>{shown.plan} · 建議每日熱量</small><strong>{fmtAmount(shown.suggested?.goals.calories,'calories','大卡')}</strong></div>
            <dl><div><dt>基礎代謝率 BMR</dt><dd>{fmtAmount(shown.body.estimate.bmr,'bmr_kcal','大卡')}</dd></div>
            <div><dt>每日總消耗 TDEE</dt><dd>{fmtAmount(shown.body.estimate.tdee,'tdee','大卡')}</dd></div></dl></div>
          {!recording || draft.returning ? <details className="onboarding-nutrients" open={draft.returning}><summary>{draft.returning ? '比較營養目標' : '查看完整營養建議'}</summary><table className="onboarding-goals"><thead><tr><th>營養項目</th>{draft.returning && <th>目前正式目標</th>}<th>建議目標</th></tr></thead>
            <tbody>{keys.map(key => <tr key={key}><th scope="row">{targetName(key)}</th>{draft.returning && <td>{fmtAmount(settings.goals[key],key,displayUnit(key))}</td>}<td>{fmtAmount(shown.suggested?.goals[key],key,displayUnit(key))}</td></tr>)}
              <tr><th scope="row">添加糖</th>{draft.returning && <td>{fmtAmount(settings.addedSugar,'sugar','公克')}</td>}<td>{fmtAmount(shown.suggested?.addedSugar,'sugar','公克')}</td></tr>
            </tbody></table></details> : null}
          {!recording && !shown.suggested && <Notice>{shown.plan === '自訂' ? '可保留目前的自訂目標或自行調整。' : '目前無法計算建議目標。請確認基本資料、身高、體重及可用的能量估算，或先略過目標。'}</Notice>}
        </section>
        <fieldset className="panel stack"><legend>如何處理營養目標</legend>
          {draft.returning ? choice('keep','保留目前目標') : !recording && choice('later','暫不設定營養數值')}
          {recording ? choice('record','使用單純記錄飲食模式') : <>
            {shown.suggested && choice('suggest',draft.returning ? '採用最新建議' : '採用建議')}
            {choice('custom','自行調整')}
          </>}
          {mismatch && <label className="check"><input type="checkbox" checked={draft.keepConfirmed} onChange={e => update({keepConfirmed:e.target.checked})}/>
            保留目前「{settings.plan}」模式及正式目標，這次選擇的「{shown.plan}」暫不套用。</label>}
          {draft.choice === 'custom' && !recording && <>
            <NutrientFields fields={keys.filter(key => key !== 'sugar')} value={shown.custom.goals} change={patch => update({custom:{...shown.custom,goals:{...shown.custom.goals,...patch}}})}/>
            <NumberField label="總糖（公克）" value={shown.custom.goals.sugar} change={sugar => update({custom:{...shown.custom,goals:{...shown.custom.goals,sugar}}})}/>
            <NumberField label="添加糖（公克）" value={shown.custom.addedSugar} change={addedSugar => update({custom:{...shown.custom,addedSugar}})}/>
          </>}
        </fieldset>
      </div>}
      {step === 6 && <section className="stack"><ol className="onboarding-steps">{aiFoodSteps.map(item => <li key={item}>{item}</li>)}</ol>
        <p>也可使用「手動新增飲食」。</p></section>}
      {step === 7 && <div className="stack">
        <section className="panel stack">
          <h2>確認摘要</h2>
          <p>飲食模式：{draft.choice === 'keep' ? settings.plan : shown.plan}</p>
          <p>營養目標：{{keep:'保留目前正式目標',later:'暫不設定營養數值',suggest:'採用上一步的建議',custom:'採用上一步自行調整的數值',record:'單純記錄飲食'}[draft.choice]}</p>
          <p>個人資料：{shown.profile.sex} · {shown.profile.age == null ? '年齡未填' : shown.profile.age + ' 歲'} · {fmtAmount(shown.body.reading('height_cm').value,'height_cm','cm')} · {fmtAmount(shown.body.reading('weight_kg').value,'weight_kg','kg')}</p>
          {Object.hasOwn(draft.personal,'height') && <p>身高備用值 {fmtAmount(draft.personal.height,'height_cm','cm')}</p>}
          {Object.hasOwn(draft.personal,'weight') && <p>體重備用值 {fmtAmount(draft.personal.weight,'weight_kg','kg')}</p>}
          <p>按「進入 App」才會儲存。按「略過引導」會捨棄這次修改。</p>
        </section>
        <section className="onboarding-feature-list">
          <p><Database size={19}/><span><strong>定期備份</strong><small>{guideTopics[8].chapters[0].steps[1]}</small></span></p>
          <p><HeartPulse size={19}/><span><strong>Apple 健康</strong><small>{guideTopics[5].chapters[0].steps[2]}</small></span></p>
          <p><Check size={19}/><span><strong>離線使用</strong><small>{guideTopics[7].chapters[1].steps[1]}</small></span></p>
        </section>
      </div>}
      <Warning message={submit.error || problem}/>
      </div></div>
      <div className="onboarding-actions">
        <button className="button primary" disabled={!loaded || submit.busy || (step === 5 && mismatch && !draft.keepConfirmed)}>{submit.busy ? '儲存中' : step === 0 ? '開始' : step === 7 ? '進入 App' : '下一步'}</button>
      </div>
    </form>
  </Modal>
}

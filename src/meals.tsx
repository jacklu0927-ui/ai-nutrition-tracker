import { beginReloadOperation, useReloadDraft } from './reload-guard'
import { useState } from 'react'
import { deleteMealGroup, deleteWithPhoto, detachMealFoods, groupFoods, updateMealGroup } from './db'
import { errorText, fmt, fmtAmount, unitLabel, type Food, type MealPlacement, type Settings } from './domain'
import { FoodPreviewMetrics, FoodThumbnail } from './food'
import { MealNutrition } from './nutrition-view'
import { Field, LocalDateField, Modal, Warning, useConfirmation, useSubmit, type Notify } from './ui'

export function MergeFoods({foods,close,done}: {foods:Food[]; close:()=>void; done:(id:string)=>void}) {
  const [selected,setSelected] = useState<string[]>([])
  const [name,setName] = useState('')
  useReloadDraft(name.length > 0 || selected.length > 0)
  const eligible = foods.filter(food => !food.mealGroup)
  const first = eligible.find(food => food.id === selected[0])
  const submit = useSubmit(async () => done(await groupFoods(selected,name)))
  return <Modal title="合併既有飲食" sheet close={() => {if (!submit.busy) close()}}>
    <form className="stack" onSubmit={submit.submit}>
      <Field label="餐點名稱"><input required maxLength={160} value={name} onChange={event => setName(event.target.value)}/></Field>
      <div className="stack">
        {eligible.map(food => <label key={food.id} className="check">
          <input type="checkbox" checked={selected.includes(food.id)} disabled={!!first && first.meal !== food.meal} onChange={event => {
            setSelected(event.target.checked ? [...selected,food.id] : selected.filter(id => id !== food.id))
          }}/>{food.food} · {food.meal || '未指定餐別'} · {fmtAmount(food.calories,'calories','大卡')}
        </label>)}
      </div>
      <Warning message={submit.error}/>
      <button className="button primary" disabled={submit.busy || selected.length < 2}>確認合併 {fmt(selected.length,'count')} 筆飲食</button>
    </form>
  </Modal>
}

export function MealDetails({foods,settings,close,add,open,notify}: {
  foods:Food[]; settings:Settings; close:()=>void; add:()=>void; open:(food:Food)=>void; notify:Notify
}) {
  const first = foods[0]
  const group = first.mealGroup!
  const [draft,setDraft] = useState<MealPlacement>()
  useReloadDraft(!!draft && (draft.name !== group.name || draft.date !== first.date || draft.time !== group.time || draft.meal !== first.meal))
  const [apple,setApple] = useState(false)
  const {confirm,confirmation} = useConfirmation()
  const [pending,setPending] = useState<Food>()
  const [busy,setBusy] = useState(false)
  const [problem,setProblem] = useState('')
  const run = async (operation:()=>Promise<void>) => {
    if (busy) return
    const done = beginReloadOperation()
    setBusy(true);setProblem('')
    try {await operation()} catch (error) {setProblem(errorText(error))}
    finally {done();setBusy(false)}
  }
  const save = useSubmit(async () => {
    if (!draft) return
    const reopened = await updateMealGroup(draft)
    setDraft(undefined)
    notify(reopened ? '餐點已更新，請重新確認飲食紀錄。' : '餐點已更新')
  })
  const update = (patch:Partial<MealPlacement>) => setDraft(value => value && {...value,...patch})
  return <><Modal title="餐點詳細資料" page close={() => {
    if (save.busy || busy) return
    if (!draft) close()
    else void confirm({title:'放棄變更',message:'餐點修改尚未儲存。',accept:'放棄變更',danger:true}).then(ok => {if (ok) close()})
  }}>
    <div className="stack meal-detail">
      <header className="food-page-heading"><h1>{group.name}</h1><p>{first.date} · {group.time ?? '時間未填'} · {first.meal || '未指定餐別'}</p></header>
      {draft ? <form className="panel stack" onSubmit={save.submit}>
        <Field label="餐點名稱"><input required maxLength={160} value={draft.name} onChange={event => update({name:event.target.value})}/></Field>
        <div className="form-grid food-basic-fields">
          <LocalDateField label="餐點日期" required value={draft.date} change={date => update({date})}/>
          <LocalDateField label="餐點時間" time value={draft.time ?? ''} change={time => update({time:time || null})}/>
          <Field label="餐點餐別"><select value={draft.meal} onChange={event => update({meal:event.target.value})}>
            <option value="">未指定餐別</option>
            {[...new Set([first.meal,...settings.meals.filter(meal => !meal.hidden).map(meal => meal.name)])].filter(Boolean).map(meal => <option key={meal}>{meal}</option>)}
          </select></Field>
        </div>
        <Warning message={save.error}/>
        <div className="button-row"><button className="button primary" disabled={save.busy}>儲存餐點</button>
          <button className="button" type="button" disabled={save.busy} onClick={() => setDraft(undefined)}>取消編輯</button></div>
      </form> : <><div className="button-row">
        <button className="button" onClick={() => setDraft({...group,date:first.date,meal:first.meal})}>編輯餐點</button>
        <button className="button" onClick={add}>新增餐點食物</button>
      </div>
      <MealNutrition foods={foods}/>
      <section className="panel stack"><h2>食物明細</h2>
        {foods.map(food => <article className="stack meal-member" key={food.id}>
          <div className="between wrap"><h3>{food.food}</h3><button className="button plain" onClick={() => open(food)} aria-label={'查看及編輯 ' + food.food}>查看及編輯</button></div>
          <small>{[food.quantity != null ? fmt(food.quantity) + ' ' + unitLabel(food.unit) : '',food.source].filter(Boolean).join(' · ')}</small>
          {food.photoId && <FoodThumbnail photoId={food.photoId}/>}
          <FoodPreviewMetrics food={food}/>
          {food.notes && <p>{food.notes}</p>}
          <button className="button plain" aria-label={'移除 ' + food.food} onClick={() => {setProblem('');setPending(food)}}>移除食物</button>
        </article>)}
      </section>
      <section className="panel stack"><h2>Apple 健康</h2>
        <button className="button primary" onClick={() => setApple(value => !value)} aria-expanded={apple}>寫入 Apple 健康</button>
        {apple && <div className="stack"><p>請選擇食物逐筆寫入並確認。</p>
          {foods.map(food => <button key={food.id} className="button" onClick={() => open(food)}>{food.food} · {food.exportState}</button>)}
        </div>}
      </section>
      <div className="button-row">
        <button className="button" disabled={busy} onClick={async () => {
          if (await confirm({title:'解除餐點合併',message:'各項食物會恢復為獨立紀錄。',accept:'解除合併'})) {
            await run(async () => {await detachMealFoods(group.id);close()})
          }
        }}>解除合併</button>
        <button className="button danger" disabled={busy} onClick={async () => {
          if (await confirm({title:'刪除整份餐點',message:`將刪除「${group.name}」內的 ${fmt(foods.length,'count')} 筆食物。已寫入 Apple 健康的樣本需在 Apple 健康另行處理。`,accept:'確認刪除餐點',danger:true})) {
            await run(async () => {
              const reopened = await deleteMealGroup(group.id)
              notify(reopened ? '餐點已刪除，請重新確認飲食紀錄。' : '餐點已刪除')
              close()
            })
          }
        }}>刪除整份餐點</button>
      </div>
      {!pending && <Warning message={problem}/>}
      </>}
    </div>
  </Modal>
  {pending && <Modal title={'移除 ' + pending.food} sheet close={() => {if (!busy) setPending(undefined)}}>
    <div className="stack">
      <button className="button" disabled={busy} onClick={() => void run(async () => {
        await detachMealFoods(group.id,pending.id)
        setPending(undefined)
        if (foods.length === 1) close()
      })}>移出餐點並保留紀錄</button>
      <button className="button danger" disabled={busy} onClick={async () => {
        if (!await confirm({title:'刪除食物紀錄',message:'這筆本機飲食將被刪除。已寫入 Apple 健康的樣本需在 Apple 健康另行處理。',accept:'確認刪除食物',danger:true})) return
        await run(async () => {
          const reopened = await deleteWithPhoto('foodEntries',pending.id)
          notify(reopened ? '食物已刪除，請重新確認飲食紀錄。' : '食物已刪除')
          setPending(undefined)
          if (foods.length === 1) close()
        })
      }}>刪除食物紀錄</button>
      <Warning message={problem}/>
    </div>
  </Modal>}
  {confirmation}</>
}

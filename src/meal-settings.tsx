import { Toggle } from './ui'
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { GripVertical } from 'lucide-react'
import type { Settings } from './domain'

type Meals = Settings['meals']
export function MealSettings({meals,change}: {meals:Meals,change:(meals:Meals)=>void}) {
  const list = useRef<HTMLUListElement>(null)
  const gesture = useRef<{id:number,from:number,x:number,y:number,frame:number} | null>(null)
  const [drag,setDrag] = useState<{from:number,to:number}>()
  const [announcement,setAnnouncement] = useState('')
  const hint = useId()
  useEffect(() => () => {if (gesture.current) cancelAnimationFrame(gesture.current.frame)},[])
  function move(from:number,to:number) {
    if (to === from || to < 0 || to >= meals.length) return false
    const ordered = [...meals]
    const [meal] = ordered.splice(from,1)
    ordered.splice(to,0,meal)
    change(ordered)
    setAnnouncement((meal.name || '新餐別') + '已移至第 ' + (to + 1) + ' 項')
    return true
  }
  function targetAt(x:number,y:number) {
    const bounds = list.current?.getBoundingClientRect()
    if (!bounds) return undefined
    if (y < bounds.top) return 0
    if (y >= bounds.bottom) return meals.length - 1
    const row = document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-meal-row]')
    return row && list.current?.contains(row) ? Number(row.dataset.mealRow) : undefined
  }
  function startDrag(event:PointerEvent<HTMLButtonElement>,from:number) {
    if (event.button !== 0 || gesture.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const current = {id:event.pointerId,from,x:event.clientX,y:event.clientY,frame:0}
    gesture.current = current
    setDrag({from,to:from})
    const tick = () => {
      if (gesture.current !== current) return
      const step = current.y < 70 ? -8 : current.y > window.innerHeight - 95 ? 8 : 0
      if (step) window.scrollBy(0,step)
      const to = targetAt(current.x,current.y) ?? from
      setDrag(previous => previous?.to === to ? previous : {from,to})
      current.frame = requestAnimationFrame(tick)
    }
    current.frame = requestAnimationFrame(tick)
  }
  function finishDrag(event:PointerEvent<HTMLButtonElement>,drop:boolean) {
    const current = gesture.current
    if (!current || current.id !== event.pointerId) return
    cancelAnimationFrame(current.frame)
    gesture.current = null
    setDrag(undefined)
    if (drop) move(current.from,targetAt(event.clientX,event.clientY) ?? current.from)
  }
  const patch = (index:number,values:Partial<Meals[number]>) => change(meals.map((meal,i) => i === index ? {...meal,...values} : meal))
  return <section className="panel stack settings-meals">
    <h2>餐別排序與顯示</h2>
    <span id={hint} className="sr-only">拖曳把手排序，或聚焦後按方向鍵上移或下移。</span>
    <div role="status" className="sr-only">{announcement}</div>
    <ul className="meal-settings-list" ref={list}>
      {meals.map((meal,index) => <li className="meal-settings-row" key={index} data-meal-row={index}
        data-drop={drag?.to === index && drag.from !== index || undefined}>
        <button type="button" className="icon-button meal-drag" aria-label={'排序 ' + (meal.name || '新餐別')}
          aria-describedby={hint} aria-keyshortcuts="ArrowUp ArrowDown"
          onPointerDown={event => startDrag(event,index)}
          onPointerMove={event => {
            const current = gesture.current
            if (current?.id === event.pointerId) {current.x = event.clientX;current.y = event.clientY}
          }}
          onPointerUp={event => finishDrag(event,true)}
          onPointerCancel={event => finishDrag(event,false)}
          onLostPointerCapture={event => finishDrag(event,false)}
          onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            const to = index + (event.key === 'ArrowUp' ? -1 : 1)
            if (move(index,to)) requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>('[data-meal-row="' + to + '"] button')?.focus())
          }}><GripVertical size={18} aria-hidden="true"/></button>
        <input aria-label="餐別名稱" required value={meal.name} onChange={event => patch(index,{name:event.target.value})}/>
        <Toggle caption="顯示" label={'顯示 ' + (meal.name || '新餐別')} checked={!meal.hidden} change={checked => patch(index,{hidden:!checked})}/>
      </li>)}
    </ul>
    <button type="button" className="button" disabled={meals.length >= 30} onClick={() => {
      change([...meals,{name:'',hidden:false}])
      requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus())
    }}>新增餐別</button>
  </section>
}

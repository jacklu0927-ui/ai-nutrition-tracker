import { ArrowDown,ArrowUp,Minus } from 'lucide-react'
import { bodyChange,type BodyKey } from './body-changes'
import { isBackfilledMeasurement,type Body } from './domain'

export function BodyMeasurementSources({items}:{items:readonly {label:string;row?:Body}[]}) {
  const groups = new Map<string,{row:Body;labels:string[];backfilled:boolean}>()
  for (const {label,row} of items) {
    if (!row) continue
    const key = JSON.stringify([row.source,row.date,row.time || null])
    const group = groups.get(key)
    if (group) {
      group.labels.push(label)
      group.backfilled &&= isBackfilledMeasurement(row)
    } else groups.set(key,{row,labels:[label],backfilled:isBackfilledMeasurement(row)})
  }
  if (!groups.size) return null
  return <div className="body-measurement-sources muted">
    {[...groups].map(([key,{row,labels,backfilled}]) => <p key={key}>
      <span>測量日期 <time dateTime={row.time ? row.date + 'T' + row.time : row.date}>{row.date}{row.time && ' ' + row.time}</time>{backfilled && '（補登）'}</span>
      {' · '}{row.source}{groups.size > 1 && '（' + labels.join('、') + '）'}
    </p>)}
  </div>
}

export function BodyChange({metric,delta}:{metric:BodyKey; delta?:number}) {
  const change = bodyChange(metric,delta)
  if (!change) return null
  const {direction,tone,text} = change
  const Icon = direction === 'up' ? ArrowUp : direction === 'down' ? ArrowDown : Minus
  return <span className="body-change" data-tone={tone} data-direction={direction}>
    <Icon size={13} aria-hidden="true"/><span className="sr-only">較上次{direction === 'up' ? '增加 ' : direction === 'down' ? '減少 ' : ''}</span>{text}
  </span>
}

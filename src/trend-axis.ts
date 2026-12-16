import { displayIncrement,fmt } from './domain'

export function trendAxis(min:number,max:number,metric:Parameters<typeof fmt>[1]) {
  const increment = displayIncrement(metric)
  const minimumStep = Math.max(increment,max / 4 - min / 4)
  const order = 10 ** Math.floor(Math.log10(minimumStep))
  const multiplier = [1,2,2.5,5,10].find(value => value * order >= minimumStep)
  if (!multiplier) return
  const step = Math.ceil(multiplier * order / increment - 1e-10) * increment
  const first = Math.floor(min / step), last = Math.ceil(max / step)
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return
  const ticks = Array.from({length:Math.max(2,last - first + 1)},(_,index) => (first + index) * step)
  if (ticks.some(tick => !Number.isFinite(tick))) return
  return {ticks,domain:[ticks[0],ticks[ticks.length - 1]] as [number,number]}
}

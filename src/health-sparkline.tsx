export function HealthSparkline({points}: {points:readonly {date:string,value:number}[]}) {
  if (points.length < 2 || points[0].date === points.at(-1)?.date) return null
  const times = points.map(point => Date.parse(point.date + 'T00:00:00+08:00'))
  const values = points.map(point => point.value)
  const min = Math.min(...values), max = Math.max(...values)
  const start = times[0], duration = times[times.length - 1] - start
  const line = points.map(({value},index) => (2 + 96 * (times[index] - start) / duration) + ',' + (max === min ? 20 : 36 - 32 * (value - min) / (max - min))).join(' ')
  return <svg className="health-sparkline" viewBox="0 0 100 40" aria-hidden="true"><polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/></svg>
}

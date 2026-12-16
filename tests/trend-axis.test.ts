import { expect,test } from 'vitest'
import { fmt } from '../src/domain'
import { trendAxis } from '../src/trend-axis'

test.each([
  ['weight_kg',79.08,79.23],
  ['weight_kg',79.2,79.2],
  ['calories',0,2.05],
  ['protein',0,0.14],
  ['steps',0,2],
  ['walking_running_distance_km',0,0.026],
  ['flights_climbed',0,0],
] as const)('%s uses distinct labels at its normal precision (%s to %s)',(metric,min,max) => {
  const axis = trendAxis(min,max,metric)
  expect(axis).toBeDefined()
  const labels = axis!.ticks.map(tick => fmt(tick,metric))
  expect(labels.length).toBeGreaterThanOrEqual(2)
  expect(labels.length).toBeLessThanOrEqual(7)
  expect(new Set(labels).size).toBe(labels.length)
  expect(axis!.domain[0]).toBeLessThanOrEqual(min)
  expect(axis!.domain[1]).toBeGreaterThanOrEqual(max)
})

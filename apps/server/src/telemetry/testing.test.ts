import { metrics } from '@opentelemetry/api'
import { expect, it } from 'vitest'
import { setupTestTelemetry } from './testing.test-util.ts'

it('is idempotent and reset clears collected metrics', async () => {
  const telemetry = setupTestTelemetry()
  expect(setupTestTelemetry()).toBe(telemetry)
  const counter = metrics.getMeter('t').createCounter('c')
  counter.add(1)
  await telemetry.reset()
  counter.add(2)
  const points = (await telemetry.metrics()).flatMap((m) =>
    m.scopeMetrics.flatMap((s) => s.metrics.flatMap((x) => x.dataPoints.map((d) => d.value))),
  )
  expect(points).toEqual([2])
})

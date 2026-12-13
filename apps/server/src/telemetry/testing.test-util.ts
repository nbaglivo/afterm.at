import { context, metrics, trace } from '@opentelemetry/api'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
  type ResourceMetrics,
} from '@opentelemetry/sdk-metrics'
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  type ReadableSpan,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base'

type TestTelemetry = {
  spans(): ReadableSpan[]
  metrics(): Promise<ResourceMetrics[]>
  reset(): Promise<void>
}

let instance: TestTelemetry | undefined

export function setupTestTelemetry(): TestTelemetry {
  if (instance) return instance
  const spanExporter = new InMemorySpanExporter()
  const metricExporter = new InMemoryMetricExporter(AggregationTemporality.DELTA)
  const reader = new PeriodicExportingMetricReader({
    exporter: metricExporter,
    exportIntervalMillis: 3_600_000,
  })
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable())
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spanExporter)] }),
  )
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }))
  let pending: Promise<unknown> = Promise.resolve()
  instance = {
    spans: () => spanExporter.getFinishedSpans(),
    metrics: async () => {
      await pending
      metricExporter.reset()
      await reader.forceFlush()
      return metricExporter.getMetrics()
    },
    reset: async () => {
      spanExporter.reset()
      pending = reader.forceFlush().then(() => metricExporter.reset())
      await pending
    },
  }
  return instance
}

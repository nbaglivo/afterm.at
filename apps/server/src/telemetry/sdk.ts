import { context } from '@opentelemetry/api';
import { isTracingSuppressed, W3CTraceContextPropagator } from '@opentelemetry/core';
import { type Resource, resourceFromAttributes } from '@opentelemetry/resources';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { UndiciInstrumentation, type UndiciInstrumentationConfig } from '@opentelemetry/instrumentation-undici';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

const METRIC_INTERVAL_MS = 60_000;

/** Origin plus path: no query string or fragment, which can carry OAuth codes. */
export function stripQuery(url: string): string {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return url.split(/[?#]/)[0] ?? '';
  }
}

function envAttributes(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (raw ?? '').split(',')) {
    const i = pair.indexOf('=');
    if (i <= 0) continue;
    try {
      out[pair.slice(0, i).trim()] = decodeURIComponent(pair.slice(i + 1).trim());
    } catch {}
  }
  return out;
}

/** Outgoing spans keep origin and path; the query string can carry OAuth codes. */
export const undiciRequestHook: NonNullable<UndiciInstrumentationConfig['requestHook']> = (span, request) => {
  span.setAttribute('url.full', stripQuery(request.origin + request.path));
  span.setAttribute('url.query', '');
};

/** Suppressing tracing stops spans only; the client duration metric would still name the server, which can be a group's handle. */
export const ignoreSuppressed = () => isTracingSuppressed(context.active());

export function telemetryResource(env: NodeJS.ProcessEnv): Resource {
  return resourceFromAttributes({
    [ATTR_SERVICE_NAME]: env.OTEL_SERVICE_NAME || 'afterm-server',
    'service.namespace': 'afterm',
    ...envAttributes(env.OTEL_RESOURCE_ATTRIBUTES)
  });
}

export function startTelemetry(env: NodeJS.ProcessEnv): { shutdown(timeoutMs?: number): Promise<void> } | null {
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return null;
  const base = endpoint.replace(/\/+$/, '');
  const sdk = new NodeSDK({
    resource: telemetryResource(env),
    resourceDetectors: [],
    textMapPropagator: new W3CTraceContextPropagator(),
    spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: `${base}/v1/traces` }))],
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: `${base}/v1/metrics` }),
        exportIntervalMillis: METRIC_INTERVAL_MS
      })
    ],
    instrumentations: [
      new UndiciInstrumentation({ ignoreRequestHook: ignoreSuppressed, requestHook: undiciRequestHook })
    ]
  });
  sdk.start();
  return {
    async shutdown(timeoutMs = 5000) {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      });
      try {
        await Promise.race([sdk.shutdown().catch(() => {}), timeout]);
      } finally {
        clearTimeout(timer);
      }
    }
  };
}

import { describe, expect, it } from 'vitest';
import { startTelemetry, stripQuery, telemetryResource } from './sdk.ts';

describe('startTelemetry', () => {
  it('is off without an endpoint', () => {
    expect(startTelemetry({})).toBeNull();
  });

  it('requests succeed when the exporter fails', async () => {
    const telemetry = startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:9' });
    expect(telemetry).not.toBeNull();
    const started = Date.now();
    await telemetry!.shutdown(500);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('tags the product', () => {
    expect(telemetryResource({}).attributes['service.namespace']).toBe('afterm');
    expect(telemetryResource({}).attributes['service.name']).toBe('afterm-server');
    expect(telemetryResource({ OTEL_RESOURCE_ATTRIBUTES: 'service.namespace=other' }).attributes['service.namespace']).toBe('other');
  });
});

describe('stripQuery', () => {
  it('keeps origin and path only', () => {
    expect(stripQuery('https://a.test/oauth/callback?code=1&state=2#x')).toBe('https://a.test/oauth/callback');
  });
});

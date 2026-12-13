import { createServer, type AddressInfo, type Socket } from 'node:net';
import { httpInstrumentationMiddleware } from '@hono/otel';
import { propagation } from '@opentelemetry/api';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { startTelemetry, stripQuery, telemetryResource } from './sdk.ts';

describe('startTelemetry', () => {
  it('is off without an endpoint', () => {
    expect(startTelemetry({})).toBeNull();
  });

  it('requests succeed when the exporter never answers', async () => {
    const sockets = new Set<Socket>();
    const blackhole = createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {});
    });
    await new Promise<void>((resolve) => blackhole.listen(0, '127.0.0.1', resolve));
    const { port } = blackhole.address() as AddressInfo;
    const telemetry = startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}` });
    try {
      expect(telemetry).not.toBeNull();
      const app = new Hono();
      app.use(httpInstrumentationMiddleware({ serviceName: 'afterm-server' }));
      app.get('/ping', (c) => c.text('ok'));
      for (let i = 0; i < 5; i++) {
        const started = Date.now();
        expect((await app.request('/ping')).status).toBe(200);
        expect(Date.now() - started).toBeLessThan(200);
      }
      const started = Date.now();
      await telemetry!.shutdown(500);
      expect(Date.now() - started).toBeLessThan(1000);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => blackhole.close(resolve));
    }
  });

  it('requests succeed when the exporter refuses connections', async () => {
    const telemetry = startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:9' });
    expect(telemetry).not.toBeNull();
    const started = Date.now();
    await telemetry!.shutdown(500);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('propagates only W3C trace context, never baggage', async () => {
    const telemetry = startTelemetry({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:9' });
    try {
      expect(propagation.fields().sort()).toEqual(['traceparent', 'tracestate']);
    } finally {
      await telemetry!.shutdown(500);
    }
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

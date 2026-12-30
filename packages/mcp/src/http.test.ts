import { UmamiClient } from '@umami/api-client';
import { expect, test } from 'vitest';
import { createUmamiMcpHttpHandler } from './http';

const MODERN = '2026-07-28';
const LEGACY = '2025-06-18';

const handler = createUmamiMcpHttpHandler({
  createClient: () =>
    new UmamiClient({
      baseUrl: 'https://example.com/api',
      token: 'secret-token',
      fetch: async () => Response.json({ data: [], count: 0, page: 1, pageSize: 20 }),
    }),
});

function send(method: string, params: Record<string, unknown> = {}, version = MODERN) {
  const modern = version === MODERN;

  return handler.fetch(
    new Request('https://example.com/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': version,
        ...(modern && { 'mcp-method': method }),
        ...(modern && typeof params.name === 'string' && { 'mcp-name': params.name }),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          ...(modern && {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': version,
              'io.modelcontextprotocol/clientInfo': { name: 'test', version: '0.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          }),
        },
      }),
    }),
    { authInfo: { token: 'secret-token', clientId: 'test', scopes: [] } },
  );
}

const initialize = {
  protocolVersion: LEGACY,
  capabilities: {},
  clientInfo: { name: 'test', version: '0.0.0' },
};

// A response that never ends keeps a serverless function running until it times out, so reading
// the whole body is the assertion: on an open stream these tests hit the test timeout.
test.each([
  ['server/discover', {}, MODERN],
  ['tools/list', {}, MODERN],
  ['tools/call', { name: 'list_websites', arguments: {} }, MODERN],
  ['initialize', initialize, LEGACY],
  ['tools/list', {}, LEGACY],
  ['tools/call', { name: 'list_websites', arguments: {} }, LEGACY],
])('%s %j (%s) completes', async (method, params, version) => {
  const response = await send(method, params, version);
  const body = await response.text();

  expect(response.status).toBe(200);
  expect(body).toContain('"result"');
});

test('subscriptions/listen completes instead of holding the connection open', async () => {
  const response = await send('subscriptions/listen', {
    notifications: {
      toolsListChanged: true,
      promptsListChanged: true,
      resourcesListChanged: true,
    },
  });
  const body = await response.text();

  expect(response.status).toBe(200);
  expect(body).toContain('notifications/subscriptions/acknowledged');
  expect(body).toContain('"resultType":"complete"');
});

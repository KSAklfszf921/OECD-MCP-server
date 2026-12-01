import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/http-server.js';
import { testService } from './helpers.js';

let listener: Server;
let base: string;

const rpc = (body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  const app = createApp({ service: testService().service });
  await new Promise<void>((resolve) => {
    listener = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => listener.close(() => resolve())));

describe('HTTP transport', () => {
  it('answers health and info requests', async () => {
    expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ status: 'ok', name: 'oecd-mcp' });
    expect(await (await fetch(`${base}/`)).json()).toMatchObject({ endpoints: { mcp: 'POST /mcp' } });
  });

  it('handles initialize and stateless tool calls over POST /mcp', async () => {
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
    expect(init.status).toBe(200);
    expect((await init.json()).result.serverInfo.name).toBe('oecd-mcp');

    const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect((await list.json()).result.tools).toHaveLength(8);

    const called = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'search_dataflows', arguments: { query: 'unemployment' } } });
    const payload = JSON.parse((await called.json()).result.content[0].text);
    expect(payload.results[0].id).toBe('DSD_LFS@DF_IALFS_UNE_M');
  });

  it('rejects GET and DELETE on /mcp', async () => {
    expect((await fetch(`${base}/mcp`)).status).toBe(405);
    expect((await fetch(`${base}/mcp`, { method: 'DELETE' })).status).toBe(405);
  });

  it('answers CORS preflight requests', async () => {
    const response = await fetch(`${base}/mcp`, { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('rejects requests with a foreign Host header (DNS rebinding protection)', async () => {
    // fetch does not allow overriding Host, so use node:http directly.
    const status = await new Promise<number>((resolve, reject) => {
      const request = httpRequest(`${base}/mcp`, { method: 'POST', headers: { Host: 'evil.example.com', 'Content-Type': 'application/json' } }, (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      request.on('error', reject);
      request.end(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }));
    });
    expect(status).toBe(403);
  });
});

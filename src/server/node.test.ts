import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import { createNodeServer, MAX_BODY_BYTES } from './node.ts';

describe('Node HTTP adapter', () => {
  let server: Server;
  let base = '';
  const seen: Array<{ method: string; body: string; client: string }> = [];

  before(async () => {
    server = createNodeServer(
      async (request, client) => {
        seen.push({ method: request.method, body: await request.text(), client });
        return new Response(JSON.stringify({ ok: true }), {
          status: 201,
          headers: { 'x-test': 'yes' },
        });
      },
      { trustProxy: true },
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address && typeof address === 'object') base = `http://127.0.0.1:${address.port}`;
  });

  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('passes requests through and copies the response', async () => {
    const response = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9, 10.0.0.1' },
      body: '{"message":"hi"}',
    });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get('x-test'), 'yes');
    assert.deepEqual(seen.at(-1), { method: 'POST', body: '{"message":"hi"}', client: '9.9.9.9' });
  });

  it('rejects bodies over the limit with 413', async () => {
    const response = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(MAX_BODY_BYTES + 1),
    });
    assert.equal(response.status, 413);
  });
});

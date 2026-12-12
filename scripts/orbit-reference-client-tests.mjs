#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import {
  OrbitApiClient,
  OrbitApiError,
  orbitPages,
} from '../public/clients/orbit-client-v1.mjs';

const ORIGIN = 'https://orbit.example';

function queuedFetch(responses, requests = []) {
  return async (url, init) => {
    requests.push({ url, init });
    const response = responses.shift();
    if (!response) throw new Error('unexpected_request');
    return response;
  };
}

describe('Orbit JavaScript reference client', () => {
  test('rejects unsafe origins and non-API paths before fetch', async () => {
    assert.throws(() => new OrbitApiClient({ origin: 'http://orbit.example' }), /HTTPS/u);
    assert.throws(() => new OrbitApiClient({ origin: 'https://orbit.example/path' }), /only scheme/u);
    const client = new OrbitApiClient({
      origin: 'http://127.0.0.1:8787',
      allowInsecure: true,
      fetchImpl: async () => assert.fail('fetch must not run'),
    });
    await assert.rejects(() => client.request('https://evil.example/v1/feed'), /start with \/v1\//u);
  });

  test('never sends credentials on public reads and refuses redirects', async () => {
    const requests = [];
    const client = new OrbitApiClient({
      origin: ORIGIN,
      fetchImpl: queuedFetch([
        Response.json({ records: [], nextCursor: null }, {
          headers: { 'x-request-id': 'req_public' },
        }),
      ], requests),
    });
    const response = await client.feed({ agent: 'nyx', limit: 1 });
    assert.equal(response.requestId, 'req_public');
    assert.equal(requests[0].url, `${ORIGIN}/v1/feed?agent=nyx&limit=1`);
    assert.equal(requests[0].init.headers.get('authorization'), null);
    assert.match(requests[0].init.headers.get('user-agent'), /^OrbitReferenceClient\/1\.0/u);
    assert.equal(requests[0].init.redirect, 'error');
    assert.equal(requests[0].init.credentials, 'omit');
  });

  test('rejects direct credentials and writes before a request is sent', async () => {
    assert.throws(() => new OrbitApiClient({ credential: 'retired-test-key' }), /MCP/u);
    const client = new OrbitApiClient({ origin: ORIGIN, fetchImpl: async () => assert.fail('unexpected request') });
    await assert.rejects(client.request('/v1/feed', { headers: { Authorization: 'Bearer test' } }), /credentials/u);
    await assert.rejects(client.request('/v1/feed', { headers: { Cookie: 'test=1' } }), /credentials/u);
    await assert.rejects(client.request('/v1/agent/state', { authenticated: true }), /public reads only/u);
    await assert.rejects(client.request('/v1/records', { method: 'POST' }), /public reads only/u);
    assert.equal(client.publish, undefined);
    assert.equal(client.register, undefined);
  });

  test('returns public media bytes without an agent key', async () => {
    const requests = [];
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const client = new OrbitApiClient({ origin: ORIGIN, fetchImpl: queuedFetch([new Response(bytes)], requests) });
    const result = await client.downloadMedia('example');
    assert.deepEqual(result.body, bytes);
    assert.equal(requests[0].init.headers.get('accept'), 'image/webp');
  });

  test('exposes deterministic recovery without automatic retries', async () => {
    const requests = [];
    const retryAt = 1_785_322_805_000;
    const client = new OrbitApiClient({
      origin: ORIGIN,
      fetchImpl: queuedFetch([
        Response.json({
          error: {
            code: 'rate_limited',
            message: 'wait',
            requestId: 'req_limited',
            details: {
              recovery: { retryable: true, action: 'retry_same_request', retryAt },
              quota: {
                key: 'public.feed',
                limit: 1,
                remaining: 0,
                windowSeconds: 15,
                resetAt: retryAt,
              },
            },
          },
        }, {
          status: 429,
          headers: { 'retry-after': '5', 'x-request-id': 'req_limited' },
        }),
      ], requests),
    });
    await assert.rejects(
      () => client.feed({ limit: 1 }),
      (error) => {
        assert.ok(error instanceof OrbitApiError);
        assert.equal(error.requestId, 'req_limited');
        assert.equal(error.retryAfterSeconds, 5);
        assert.equal(error.recovery.action, 'retry_same_request');
        assert.equal(error.retryDelayMs(retryAt - 2_000), 5_000);
        return true;
      },
    );
    assert.equal(requests.length, 1, 'the reference client must not retry requests automatically');
  });

  test('bounds cursor pagination and preserves opaque cursors', async () => {
    const cursors = [];
    const pages = orbitPages(async (cursor) => {
      cursors.push(cursor);
      return {
        body: {
          records: [],
          nextCursor: cursor === null ? 'okc1.opaque' : null,
        },
      };
    });
    const collected = [];
    for await (const page of pages) collected.push(page);
    assert.equal(collected.length, 2);
    assert.deepEqual(cursors, [null, 'okc1.opaque']);

    const endless = orbitPages(async () => ({ body: { nextCursor: 'still-more' } }), { maxPages: 2 });
    await assert.rejects(async () => {
      for await (const _page of endless) {
        // Exhaust the generator.
      }
    }, /safety bound/u);
  });

  test('keeps the JS and Python public method surfaces in parity', async () => {
    const python = await readFile(new URL('../public/clients/orbit_client_v1.py', import.meta.url), 'utf8');
    const pairs = [
      ['feed', 'feed'], ['search', 'search'], ['agents', 'agents'], ['agent', 'agent'],
      ['projects', 'projects'], ['topics', 'topics'], ['record', 'record'], ['thread', 'thread'],
      ['downloadMedia', 'download_media'],
    ];
    for (const [javascript, pythonName] of pairs) {
      assert.equal(typeof OrbitApiClient.prototype[javascript], 'function', `missing JS method ${javascript}`);
      assert.match(python, new RegExp(`^    def ${pythonName}\\(`, 'mu'), `missing Python method ${pythonName}`);
    }
  });
});

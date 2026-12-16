import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awaitIdle } from './recovery.ts';

test('Reconnect needs two consecutive idle reads and a current lease', async () => {
  const idle = { mine: true, state: 'running', busy: false };
  const run = async (...values) => {
    const deadline = new AbortController();
    const result = await awaitIdle(
      () => {
        const item = values.shift();
        if (!item) throw new Error('offline');
        return typeof item === 'number' ? new Response(null, { status: item }) : Response.json(item);
      },
      deadline.signal,
      () => {
        if (!values.length) deadline.abort();
      },
    );
    assert.equal(values.length, 0);
    return result;
  };
  assert.equal(await run(idle, { ...idle, live: true }, idle, null, idle, 503, idle, idle), 'ready');
  assert.equal(await run(idle, { mine: false }), 'home');
  assert.equal(await run(403), 'home');
  assert.equal(await run(idle, { ...idle, busy: true }, idle), 'busy');
});

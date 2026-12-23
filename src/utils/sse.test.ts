import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSseBuffer } from './sse.ts';

test('parseSseBuffer parses complete SSE events and preserves incomplete tail', () => {
  const chunk =
    ': keepalive\n\n' +
    'event: meta\n' +
    'data: {"model":"gemini-helium"}\n\n' +
    'event: delta\n' +
    'data: {"text":"Hello "}\n\n' +
    'event: delta\n' +
    'data: {"text":"wor';

  const { events, remainder } = parseSseBuffer(chunk);
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], { event: 'meta', data: '{"model":"gemini-helium"}' });
  assert.deepEqual(events[1], { event: 'delta', data: '{"text":"Hello "}' });
  assert.equal(remainder, 'event: delta\ndata: {"text":"wor');
});

test('parseSseBuffer handles CRLF line endings and multi-line data', () => {
  const chunk = 'event: done\r\ndata: line1\r\ndata: line2\r\n\r\n';
  const { events, remainder } = parseSseBuffer(chunk);
  assert.equal(events.length, 1);
  assert.equal(events[0].event, 'done');
  assert.equal(events[0].data, 'line1\nline2');
  assert.equal(remainder, '');
});

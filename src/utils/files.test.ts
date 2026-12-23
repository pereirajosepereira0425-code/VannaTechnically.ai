import test from 'node:test';
import assert from 'node:assert/strict';
import { extractGeneratedFiles, formatBytes, sanitizeFilename } from './files';
import { SAMPLE_CHUB_CARD } from './chub';

test('extracts json, txt, and chub_v2 fenced blocks', () => {
  const md = [
    'Generated assets below:',
    '```txt filename=notes.txt',
    'Line one of the guide.',
    '```',
    '```json',
    JSON.stringify(SAMPLE_CHUB_CARD, null, 2),
    '```',
    '```json filename=config.json',
    '{"mode":"fast","retries":3}',
    '```',
  ].join('\n\n');

  const files = extractGeneratedFiles(md, 'auto');
  assert.equal(files.length, 3);
  assert.equal(files[0].kind, 'txt');
  assert.equal(files[0].filename, 'notes.txt');
  assert.equal(files[1].kind, 'chub_v2');
  assert.equal(files[1].isChubCard, true);
  assert.ok(files[1].filename.includes('vex_calder'));
  assert.equal(files[2].kind, 'json');
  assert.equal(files[2].filename, 'config.json');
  assert.equal(files[2].isValidJson, true);
});

test('falls back to raw txt file when outputMode is txt', () => {
  const files = extractGeneratedFiles('Pure un-fenced document text.', 'txt');
  assert.equal(files.length, 1);
  assert.equal(files[0].kind, 'txt');
  assert.equal(files[0].content, 'Pure un-fenced document text.');
});

test('sanitizeFilename blocks path traversal characters', () => {
  const safe = sanitizeFilename('../../etc/passwd', 'txt');
  assert.equal(safe.includes('/'), false);
  assert.equal(safe.includes('\\'), false);
  assert.equal(safe.endsWith('.txt'), true);
});

test('formatBytes formats B, KB, and MB cleanly', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLengthInstruction,
  clampLengthBounds,
  evaluateCharacterLength,
} from './length';

test('clampLengthBounds keeps min <= max and respects floor/ceiling', () => {
  assert.deepEqual(clampLengthBounds(-50, 999999), { minChars: 0, maxChars: 12000 });
  assert.deepEqual(clampLengthBounds(500, 200), { minChars: 200, maxChars: 200 });
  assert.deepEqual(clampLengthBounds(100, 800), { minChars: 100, maxChars: 800 });
});

test('evaluateCharacterLength classifies below_min, in_range, and above_max', () => {
  const short = evaluateCharacterLength('hello', 20, 100);
  assert.equal(short.status, 'below_min');
  assert.equal(short.delta, -15);

  const ok = evaluateCharacterLength('a'.repeat(50), 20, 100);
  assert.equal(ok.status, 'in_range');
  assert.equal(ok.delta, 0);

  const long = evaluateCharacterLength('a'.repeat(125), 20, 100);
  assert.equal(long.status, 'above_max');
  assert.equal(long.delta, 25);
});

test('buildLengthInstruction references exact min and max values', () => {
  const instr = buildLengthInstruction(150, 900);
  assert.ok(instr.includes('150'));
  assert.ok(instr.includes('900'));
});

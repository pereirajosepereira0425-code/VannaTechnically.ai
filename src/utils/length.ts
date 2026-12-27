import type { LengthEvaluation } from '../types.ts';

export const MIN_CHAR_FLOOR = 0;
export const MAX_CHAR_CEILING = 12000;

export function clampLengthBounds(minChars: number, maxChars: number): {
  minChars: number;
  maxChars: number;
} {
  const safeMin = Number.isFinite(minChars)
    ? Math.max(MIN_CHAR_FLOOR, Math.min(MAX_CHAR_CEILING - 20, Math.round(minChars)))
    : 80;
  const safeMax = Number.isFinite(maxChars)
    ? Math.max(20, Math.min(MAX_CHAR_CEILING, Math.round(maxChars)))
    : 1800;

  if (safeMin > safeMax) {
    return { minChars: safeMax, maxChars: safeMax };
  }
  return { minChars: safeMin, maxChars: safeMax };
}

export function evaluateCharacterLength(
  text: string,
  minChars: number,
  maxChars: number
): LengthEvaluation {
  const { minChars: min, maxChars: max } = clampLengthBounds(minChars, maxChars);
  const charCount = text.length;

  if (charCount < min) {
    return {
      charCount,
      minChars: min,
      maxChars: max,
      status: 'below_min',
      delta: charCount - min,
    };
  }
  if (charCount > max) {
    return {
      charCount,
      minChars: min,
      maxChars: max,
      status: 'above_max',
      delta: charCount - max,
    };
  }
  return {
    charCount,
    minChars: min,
    maxChars: max,
    status: 'in_range',
    delta: 0,
  };
}

export function buildLengthInstruction(minChars: number, maxChars: number): string {
  const { minChars: min, maxChars: max } = clampLengthBounds(minChars, maxChars);
  const targetMid = Math.round((min + max) / 2);

  return [
    `STRICT LENGTH CONSTRAINT:`,
    `Your entire response text (counting spaces and punctuation) MUST be between ${min} and ${max} characters long.`,
    `Aim right around ${targetMid} characters so you stay comfortably inside [${min}, ${max}].`,
    min > 0
      ? `Do NOT stop early under ${min} characters; add concrete detail, examples, or depth if needed to meet the minimum.`
      : `Keep it concise if the user asks for something brief.`,
    `Do NOT exceed ${max} characters; tighten phrasing and omit fluff to stay under the ceiling.`,
    `Do not mention character counts or meta-commentary about these bounds in your answer.`,
  ].join(' ');
}

export const LENGTH_PRESETS = [
  { id: 'brief', label: 'Brief', minChars: 50, maxChars: 350 },
  { id: 'balanced', label: 'Balanced', minChars: 150, maxChars: 1600 },
  { id: 'detailed', label: 'Detailed', minChars: 700, maxChars: 3600 },
  { id: 'longform', label: 'Longform', minChars: 1800, maxChars: 7500 },
] as const;

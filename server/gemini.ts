import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.'
    );
    (err as Error & { status?: number }).status = 500;
    throw err;
  }

  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }

  return cachedClient;
}

export const ALLOWED_MODELS = new Set([
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
]);

// Ordered by quota resilience & speed for automatic fallback on 429 / 503
export const FALLBACK_MODEL_ORDER = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
] as const;

export function resolveModel(requested?: unknown): string {
  if (typeof requested === 'string' && ALLOWED_MODELS.has(requested)) {
    return requested;
  }
  return 'gemini-3.5-flash-lite';
}

export function resolveThinkingLevel(
  model: string,
  requested?: unknown
): 'minimal' | 'low' | 'medium' | 'high' | undefined {
  const valid = new Set(['minimal', 'low', 'medium', 'high']);
  if (typeof requested !== 'string' || !valid.has(requested)) {
    return undefined;
  }
  // gemini-4-hydrogen does not support 'minimal'
  if (model === 'gemini-4-hydrogen' && requested === 'minimal') {
    return 'low';
  }
  return requested as 'minimal' | 'low' | 'medium' | 'high';
}

export function isRateLimitOrTransientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: number; code?: number; message?: string };
  const msg = record.message || '';
  const status =
    typeof record.status === 'number'
      ? record.status
      : typeof record.code === 'number'
        ? record.code
        : 0;
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    /RESOURCE_EXHAUSTED|quota|rate limit|429|503|UNAVAILABLE|high demand|overloaded|DEADLINE_EXCEEDED/i.test(
      msg
    )
  );
}

export function buildModelFallbackChain(primaryModel: string): string[] {
  const resolved = resolveModel(primaryModel);
  const chain: string[] = [resolved];
  for (const m of FALLBACK_MODEL_ORDER) {
    if (!chain.includes(m)) chain.push(m);
  }
  return chain;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type NonStreamingInteractionParams = Omit<
  Parameters<GoogleGenAI['interactions']['create']>[0],
  'model' | 'stream'
> & {
  model: string;
  stream?: false;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
};

type NonStreamingInteraction = Exclude<
  Awaited<ReturnType<GoogleGenAI['interactions']['create']>>,
  AsyncIterable<unknown>
>;

export interface FallbackInteractionResult {
  interaction: NonStreamingInteraction;
  usedModel: string;
  fallbackFromModel?: string;
}

/**
 * Calls ai.interactions.create with automatic short backoff and model fallback
 * when encountering 429 quota spikes or 503 high-demand errors.
 */
export async function createInteractionWithFallback(
  ai: GoogleGenAI,
  params: NonStreamingInteractionParams
): Promise<FallbackInteractionResult> {
  const chain = buildModelFallbackChain(params.model);
  const primary = chain[0];
  let lastError: unknown;

  for (let i = 0; i < chain.length; i += 1) {
    const candidateModel = chain[i];
    const resolvedThinking = resolveThinkingLevel(candidateModel, params.thinkingLevel);

    const requestBody: Record<string, unknown> = {
      ...(params as Record<string, unknown>),
      model: candidateModel,
      stream: false,
    };
    delete requestBody.thinkingLevel;

    if (resolvedThinking) {
      const existingGenConfig =
        requestBody.generation_config && typeof requestBody.generation_config === 'object'
          ? (requestBody.generation_config as Record<string, unknown>)
          : {};
      requestBody.generation_config = {
        ...existingGenConfig,
        thinking_level: resolvedThinking,
      };
    }

    // Try up to 2 attempts on the primary model before switching to fallback models
    const attempts = i === 0 ? 2 : 1;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const interaction = (await ai.interactions.create(
          requestBody as Parameters<GoogleGenAI['interactions']['create']>[0]
        )) as NonStreamingInteraction;
        return {
          interaction,
          usedModel: candidateModel,
          ...(candidateModel !== primary ? { fallbackFromModel: primary } : {}),
        };
      } catch (err) {
        lastError = err;
        if (!isRateLimitOrTransientError(err)) {
          throw err;
        }
        const delayMs = attempt === 0 && i === 0 ? 900 : 1200;
        await sleep(delayMs);
      }
    }
  }

  throw lastError ?? new Error('All fallback models failed to respond.');
}

type StreamingInteraction = Extract<
  Awaited<ReturnType<GoogleGenAI['interactions']['create']>>,
  AsyncIterable<unknown>
>;

export interface FallbackStreamResult {
  stream: AsyncIterable<unknown>;
  usedModel: string;
  fallbackFromModel?: string;
}

const FIRST_TOKEN_TIMEOUT_PRIMARY_MS = 8500;
const FIRST_TOKEN_TIMEOUT_LAST_MS = 45000;

function readNextWithTimeout<T>(
  iterator: AsyncIterator<T>,
  timeoutMs: number
): Promise<IteratorResult<T> | '__TIMEOUT__'> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve('__TIMEOUT__'), timeoutMs);
    iterator.next().then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Opens a streaming Gemini interaction with a first-token watchdog, short backoff,
 * and automatic model fallback when encountering 429/503 errors or stalled streams
 * that never emit text tokens.
 */
export async function openInteractionStreamWithFallback(
  ai: GoogleGenAI,
  params: Omit<NonStreamingInteractionParams, 'stream'>
): Promise<FallbackStreamResult> {
  const chain = buildModelFallbackChain(params.model);
  const primary = chain[0];
  let lastError: unknown;

  for (let i = 0; i < chain.length; i += 1) {
    const candidateModel = chain[i];
    const isLastModel = i === chain.length - 1;
    const resolvedThinking = resolveThinkingLevel(candidateModel, params.thinkingLevel);

    const requestBody: Record<string, unknown> = {
      ...(params as Record<string, unknown>),
      model: candidateModel,
      stream: true,
    };
    delete requestBody.thinkingLevel;

    if (resolvedThinking) {
      const existingGenConfig =
        requestBody.generation_config && typeof requestBody.generation_config === 'object'
          ? (requestBody.generation_config as Record<string, unknown>)
          : {};
      requestBody.generation_config = {
        ...existingGenConfig,
        thinking_level: resolvedThinking,
      };
    }

    const attempts = 1;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      let iterator: AsyncIterator<unknown> | null = null;
      try {
        const rawStream = (await ai.interactions.create(
          requestBody as Parameters<GoogleGenAI['interactions']['create']>[0]
        )) as StreamingInteraction;

        iterator = rawStream[Symbol.asyncIterator]();
        const buffered: unknown[] = [];
        const deadline =
          Date.now() + (isLastModel ? FIRST_TOKEN_TIMEOUT_LAST_MS : FIRST_TOKEN_TIMEOUT_PRIMARY_MS);
        let ready = false;
        let ended = false;

        while (true) {
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) {
            throw Object.assign(
              new Error(`${candidateModel} stalled before emitting its first token.`),
              { status: 504 }
            );
          }

          const step = await readNextWithTimeout(iterator, remainingMs);
          if (step === '__TIMEOUT__') {
            throw Object.assign(
              new Error(`${candidateModel} stalled before emitting its first token.`),
              { status: 504 }
            );
          }
          if (step.done) {
            ended = true;
            break;
          }

          buffered.push(step.value);
          const ev = step.value as {
            event_type?: string;
            delta?: { type?: string; text?: string };
          };
          if (
            (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) ||
            ev.event_type === 'interaction.completed'
          ) {
            ready = true;
            break;
          }
        }

        if (!ready && ended && !isLastModel) {
          throw Object.assign(new Error(`${candidateModel} ended stream without output.`), {
            status: 503,
          });
        }

        const activeIterator = iterator;
        const replayAndStream: AsyncIterable<unknown> = {
          async *[Symbol.asyncIterator]() {
            try {
              for (const item of buffered) {
                yield item;
              }
              if (!ended) {
                while (true) {
                  const next = await activeIterator.next();
                  if (next.done) break;
                  yield next.value;
                }
              }
            } finally {
              await activeIterator.return?.().catch(() => undefined);
            }
          },
        };

        return {
          stream: replayAndStream,
          usedModel: candidateModel,
          ...(candidateModel !== primary ? { fallbackFromModel: primary } : {}),
        };
      } catch (err) {
        if (iterator) {
          iterator.return?.().catch(() => undefined);
        }
        lastError = err;
        if (!isRateLimitOrTransientError(err)) {
          throw err;
        }
        if (!isLastModel) {
          await sleep(300);
        }
      }
    }
  }

  throw lastError ?? new Error('All fallback models failed to open stream.');
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  if (!err || typeof err !== 'object') {
    return { status: 500, message: 'Unexpected server error while calling AI model.' };
  }

  const record = err as { status?: number; code?: number; message?: string };
  const rawMessage = record.message || 'AI request failed.';
  const status = typeof record.status === 'number'
    ? record.status
    : typeof record.code === 'number'
      ? record.code
      : 500;

  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(rawMessage) || status === 403) {
    return {
      status: 403,
      message: 'API key was rejected or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|quota|429/i.test(rawMessage) || status === 429) {
    return {
      status: 429,
      message:
        'Rate limit or quota reached across available models (tried automatic fallback too). Wait ~15–30 seconds and retry, switch to gemini-3.5-flash-lite (Fast), or attach a billing-enabled key in Settings > Secrets.',
    };
  }
  if (/SAFETY|BLOCKED|prohibited/i.test(rawMessage)) {
    return {
      status: 422,
      message: 'This request triggered mandatory platform safety boundaries that cannot be bypassed, even in Unfiltered mode.',
    };
  }
  if (/NOT_FOUND/i.test(rawMessage) || status === 404) {
    return {
      status: 404,
      message: 'Requested model was not found. Try switching to gemini-3.5-flash-lite or gemini-helium.',
    };
  }

  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMessage,
  };
}

export interface ParsedSseEvent {
  event: string;
  data: string;
}

/**
 * Splits a raw SSE text buffer into complete parsed events plus any trailing
 * incomplete chunk to retain until the next network read.
 */
export function parseSseBuffer(buffer: string): {
  events: ParsedSseEvent[];
  remainder: string;
} {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = blocks.pop() ?? '';
  const events: ParsedSseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue; // SSE comment / keep-alive
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim() || 'message';
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length > 0) {
      events.push({ event: eventName, data: dataLines.join('\n') });
    }
  }

  return { events, remainder };
}

/**
 * POSTs JSON to an SSE endpoint and dispatches typed event callbacks as chunks arrive.
 */
export async function streamSsePost<TEvent extends string = string>(
  url: string,
  body: Record<string, unknown>,
  options: {
    signal?: AbortSignal;
    onEvent: (event: TEvent, data: unknown) => void;
  }
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!res.ok) {
    let errorMessage = `Request failed with HTTP ${res.status}`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json?.error) errorMessage = json.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(errorMessage);
  }

  if (!res.body) {
    throw new Error('Streaming response body is unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, remainder } = parseSseBuffer(buffer);
      buffer = remainder;

      for (const evt of events) {
        let parsed: unknown = evt.data;
        try {
          parsed = JSON.parse(evt.data);
        } catch {
          // keep raw string if not JSON
        }
        options.onEvent(evt.event as TEvent, parsed);
      }
    }

    // Flush any remaining complete block
    if (buffer.trim()) {
      const { events } = parseSseBuffer(`${buffer}\n\n`);
      for (const evt of events) {
        let parsed: unknown = evt.data;
        try {
          parsed = JSON.parse(evt.data);
        } catch {
          // keep raw string
        }
        options.onEvent(evt.event as TEvent, parsed);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

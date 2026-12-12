/** One parsed line of an OpenAI-style server-sent event stream. */
export type SseEvent = { type: 'delta'; text: string } | { type: 'done' } | { type: 'skip' };

const SKIP: SseEvent = { type: 'skip' };

/** Parse a single SSE line. Pure. Throws when the server sent an error object. */
export function parseSseLine(line: string): SseEvent {
  const l = line.trim();
  if (!l.startsWith('data:')) return SKIP;
  const data = l.slice(5).trim();
  if (data === '[DONE]') return { type: 'done' };
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return SKIP;
  }
  const obj = json as { error?: unknown; choices?: { delta?: { content?: unknown } }[] };
  if (obj && obj.error) {
    const e = obj.error as { message?: unknown };
    throw new Error(typeof e?.message === 'string' ? e.message : 'The provider returned an error.');
  }
  const text = obj?.choices?.[0]?.delta?.content;
  return typeof text === 'string' && text ? { type: 'delta', text } : SKIP;
}

/** Read an SSE response body and yield the text deltas. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const ev = parseSseLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (ev.type === 'done') return;
        if (ev.type === 'delta') yield ev.text;
      }
    }
    const tail = parseSseLine(buf);
    if (tail.type === 'delta') yield tail.text;
  } finally {
    reader.cancel().catch(() => {});
  }
}

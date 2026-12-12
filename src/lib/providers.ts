import { readSse } from './sse';

export type ProviderId = 'local' | 'pollinations' | 'key';
export type ProviderMode = 'auto' | ProviderId;

export interface KeyConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ProviderSettings {
  mode: ProviderMode;
  key: KeyConfig;
}

export interface ApiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type ProviderImpl = (messages: ApiMessage[], signal: AbortSignal) => AsyncIterable<string>;
export type ProviderImpls = Record<ProviderId, ProviderImpl>;

export class ProviderError extends Error {
  override name = 'ProviderError';
}

export const POLLINATIONS_URL = 'https://text.pollinations.ai/openai';
export const POLLINATIONS_MODEL = 'openai-fast';

export const DEFAULT_SETTINGS: ProviderSettings = {
  mode: 'auto',
  key: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: '' },
};

export const MODE_LABELS: Record<ProviderMode, string> = {
  auto: 'Auto (in-browser first, then Pollinations)',
  local: 'In-browser model only',
  pollinations: 'Pollinations only',
  key: 'My own API key',
};

/**
 * Which providers to try, in order. Pure.
 * Auto: the in-browser model first (only when WebGPU exists), then Pollinations.
 * Every other mode is explicit and has no silent fallback.
 */
export function planChain(mode: ProviderMode, caps: { webgpu: boolean }): ProviderId[] {
  if (mode === 'auto') return caps.webgpu ? ['local', 'pollinations'] : ['pollinations'];
  if (mode === 'local') return caps.webgpu ? ['local'] : [];
  return [mode];
}

/** Short label shown on each assistant message. Pure. */
export function providerLabel(id: ProviderId, settings: ProviderSettings): string {
  if (id === 'local') return 'In-browser model';
  if (id === 'pollinations') return 'Pollinations';
  let host = 'custom key';
  try {
    host = new URL(settings.key.baseUrl).hostname;
  } catch {
    /* keep the generic label */
  }
  return `Your key · ${host}`;
}

/** Returns an error message, or null when the key settings are usable. Pure. */
export function validateKeyConfig(c: KeyConfig): string | null {
  if (!c.apiKey.trim()) return 'Enter your API key in the settings below the header.';
  if (!c.model.trim()) return 'Enter a model name for your API key.';
  let u: URL;
  try {
    u = new URL(c.baseUrl);
  } catch {
    return 'Enter a valid base URL for your API key.';
  }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(loopback && u.protocol === 'http:')) {
    return 'The base URL must start with https://.';
  }
  return null;
}

async function* postStream(
  name: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): AsyncGenerator<string> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ProviderError(`${name}: network error`);
  }
  if (!res.ok) {
    const text = (await res.text().catch(() => '')).slice(0, 200);
    throw new ProviderError(`${name}: HTTP ${res.status} ${text}`.trim());
  }
  if (!res.body) throw new ProviderError(`${name}: empty response`);
  yield* readSse(res.body);
}

export const streamPollinations: ProviderImpl = (messages, signal) =>
  postStream('Pollinations', POLLINATIONS_URL, {}, { model: POLLINATIONS_MODEL, messages, stream: true }, signal);

export function makeKeyProvider(cfg: KeyConfig): ProviderImpl {
  return (messages, signal) => {
    const err = validateKeyConfig(cfg);
    if (err) throw new ProviderError(err);
    return postStream(
      'Your key',
      `${cfg.baseUrl.trim().replace(/\/+$/, '')}/chat/completions`,
      { Authorization: `Bearer ${cfg.apiKey.trim()}` },
      { model: cfg.model.trim(), messages, stream: true },
      signal,
    );
  };
}

export interface ProviderDelta {
  provider: ProviderId;
  delta: string;
}

/**
 * Try each provider in order. Fall back only while nothing has been streamed.
 * Once a provider has sent text, its failure is surfaced, never hidden.
 */
export async function* streamWithFallback(
  chain: ProviderId[],
  impls: ProviderImpls,
  messages: ApiMessage[],
  signal: AbortSignal,
  onFallback?: (id: ProviderId, reason: string) => void,
): AsyncGenerator<ProviderDelta> {
  if (chain.length === 0) {
    throw new ProviderError('No provider is available. This browser has no WebGPU for the in-browser model.');
  }
  const errors: string[] = [];
  for (const id of chain) {
    let got = false;
    try {
      for await (const delta of impls[id](messages, signal)) {
        got = true;
        yield { provider: id, delta };
      }
      if (got) return;
      throw new ProviderError('empty reply');
    } catch (e) {
      if (signal.aborted || got) throw e;
      const reason = e instanceof Error ? e.message : String(e);
      errors.push(`${id}: ${reason}`);
      onFallback?.(id, reason);
    }
  }
  throw new ProviderError(`All providers failed. ${errors.join(' | ')}`);
}

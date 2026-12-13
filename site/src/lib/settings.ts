import { DEFAULT_SETTINGS, type ProviderMode, type ProviderSettings } from './providers';

const STORAGE_KEY = 'oriz-chat:settings';
const MODES: ProviderMode[] = ['auto', 'local', 'pollinations', 'key'];

/** Parse stored settings, falling back to defaults field by field. Pure. */
export function parseSettings(raw: string | null): ProviderSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  try {
    const j = JSON.parse(raw) as {
      mode?: unknown;
      key?: { baseUrl?: unknown; apiKey?: unknown; model?: unknown };
    };
    const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
    return {
      mode: MODES.includes(j.mode as ProviderMode) ? (j.mode as ProviderMode) : DEFAULT_SETTINGS.mode,
      key: {
        baseUrl: str(j.key?.baseUrl, DEFAULT_SETTINGS.key.baseUrl),
        apiKey: str(j.key?.apiKey, ''),
        model: str(j.key?.model, ''),
      },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

/** The key stays in this browser only. It is never part of a Drive backup. */
export function loadSettings(): ProviderSettings {
  try {
    return parseSettings(localStorage.getItem(STORAGE_KEY));
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(s: ProviderSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* private mode or blocked storage: settings last for this tab only */
  }
}

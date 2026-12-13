import { describe, expect, it } from 'vitest'
import { parseSettings } from '../src/lib/settings'
import { DEFAULT_SETTINGS } from '../src/lib/providers'

describe('parseSettings', () => {
  it('returns defaults for null and bad json', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{bad')).toEqual(DEFAULT_SETTINGS)
  })
  it('keeps valid fields and defaults the rest', () => {
    const s = parseSettings(JSON.stringify({ mode: 'key', key: { apiKey: 'k', model: 'm' } }))
    expect(s.mode).toBe('key')
    expect(s.key).toEqual({ baseUrl: DEFAULT_SETTINGS.key.baseUrl, apiKey: 'k', model: 'm' })
  })
  it('rejects an unknown mode', () => {
    expect(parseSettings(JSON.stringify({ mode: 'evil' })).mode).toBe('auto')
  })
})

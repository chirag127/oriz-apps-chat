import { describe, expect, it } from 'vitest'
import { applyChatAds, chatAdsAllowed, type AttrTarget } from '../src/lib/ads'

function el(initial: Record<string, string> = {}): AttrTarget & { attrs: Record<string, string> } {
  const attrs = { ...initial }
  return {
    attrs,
    getAttribute: (n) => attrs[n] ?? null,
    setAttribute: (n, v) => void (attrs[n] = v),
    removeAttribute: (n) => void delete attrs[n],
  }
}

describe('chatAdsAllowed', () => {
  it('allows ads only on an empty, idle chat', () => {
    expect(chatAdsAllowed({ messages: 0, busy: false })).toBe(true)
    expect(chatAdsAllowed({ messages: 1, busy: false })).toBe(false)
    expect(chatAdsAllowed({ messages: 0, busy: true })).toBe(false)
  })
})

describe('applyChatAds', () => {
  it('turns ads off during a chat and back on after', () => {
    const e = el()
    applyChatAds(e, false)
    expect(e.attrs['data-oriz-ads']).toBe('off')
    applyChatAds(e, true)
    expect(e.attrs['data-oriz-ads']).toBeUndefined()
  })
  it('keeps the visitor ads-off choice', () => {
    const e = el({ 'data-oriz-ads': 'off' })
    applyChatAds(e, false)
    applyChatAds(e, true)
    expect(e.attrs['data-oriz-ads']).toBe('off')
  })
})

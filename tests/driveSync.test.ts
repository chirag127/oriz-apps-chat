import { describe, expect, it } from 'vitest'
import { conversationsToExport, conversationsToWrite } from '../src/lib/driveSync'
import type { Conversation } from '../src/lib/chat'

const c = (id: string, updatedAt: number): Conversation => ({
  id, title: id, model: 'auto', messages: [{ role: 'user', content: 'x', ts: 1 }], createdAt: 0, updatedAt,
})

describe('drive sync mapping', () => {
  it('exports conversations as oriz-sync entries', () => {
    const exp = conversationsToExport([c('a', 5)], 1000)
    expect(exp.format).toBe('oriz-sync')
    expect(Object.keys(exp.entries)).toEqual(['chat:a'])
  })
  it('restores new and newer chats only', () => {
    const backup = conversationsToExport([c('a', 10), c('b', 5), c('n', 1)], 1)
    const out = conversationsToWrite([c('a', 5), c('b', 9)], backup)
    expect(out.map((x) => x.id).sort()).toEqual(['a', 'n'])
  })
  it('rejects a file that is not an oriz-sync export', () => {
    expect(() => conversationsToWrite([], { hello: 1 })).toThrow()
  })
})

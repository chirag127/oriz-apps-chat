import { describe, expect, it } from 'vitest'
import { parseSseLine, readSse } from '../src/lib/sse'

const stream = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      const enc = new TextEncoder()
      for (const x of chunks) c.enqueue(enc.encode(x))
      c.close()
    },
  })

describe('parseSseLine', () => {
  it('reads a delta', () => {
    expect(parseSseLine('data: {"choices":[{"delta":{"content":"Hi"}}]}')).toEqual({ type: 'delta', text: 'Hi' })
  })
  it('reads done', () => {
    expect(parseSseLine('data: [DONE]')).toEqual({ type: 'done' })
  })
  it('skips blanks, comments, empty deltas and bad json', () => {
    expect(parseSseLine('')).toEqual({ type: 'skip' })
    expect(parseSseLine(': ping')).toEqual({ type: 'skip' })
    expect(parseSseLine('data: {"choices":[{"delta":{"content":""}}]}')).toEqual({ type: 'skip' })
    expect(parseSseLine('data: {oops')).toEqual({ type: 'skip' })
  })
  it('throws on a server error object', () => {
    expect(() => parseSseLine('data: {"error":{"message":"rate limited"}}')).toThrow('rate limited')
  })
})

describe('readSse', () => {
  it('joins deltas split across chunks', async () => {
    const body = stream([
      'data: {"choices":[{"delta":{"content":"He"}}]}\n\ndata: {"choi',
      'ces":[{"delta":{"content":"llo"}}]}\n\ndata: [DONE]\n\n',
    ])
    let out = ''
    for await (const d of readSse(body)) out += d
    expect(out).toBe('Hello')
  })
})

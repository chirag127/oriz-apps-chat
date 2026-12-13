import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  planChain,
  providerLabel,
  streamWithFallback,
  validateKeyConfig,
  type ProviderImpls,
} from '../src/lib/providers'

const ok = (text: string) =>
  async function* () {
    yield text
  }
const fail = (msg: string) =>
  // eslint-disable-next-line require-yield
  async function* () {
    throw new Error(msg)
  }
const impls = (o: Partial<Record<'local' | 'pollinations' | 'key', () => AsyncGenerator<string>>>): ProviderImpls =>
  ({ local: ok('L'), pollinations: ok('P'), key: ok('K'), ...o }) as ProviderImpls

async function run(chain: Parameters<typeof streamWithFallback>[0], i: ProviderImpls) {
  const out: string[] = []
  const used = new Set<string>()
  for await (const d of streamWithFallback(chain, i, [], new AbortController().signal)) {
    out.push(d.delta)
    used.add(d.provider)
  }
  return { text: out.join(''), used: [...used] }
}

describe('planChain', () => {
  it('auto puts the in-browser model first when WebGPU exists', () => {
    expect(planChain('auto', { webgpu: true })).toEqual(['local', 'pollinations'])
  })
  it('auto skips local without WebGPU', () => {
    expect(planChain('auto', { webgpu: false })).toEqual(['pollinations'])
  })
  it('explicit modes do not fall back', () => {
    expect(planChain('key', { webgpu: true })).toEqual(['key'])
    expect(planChain('local', { webgpu: false })).toEqual([])
  })
})

describe('streamWithFallback', () => {
  it('uses the first provider when it works', async () => {
    expect(await run(['local', 'pollinations'], impls({}))).toEqual({ text: 'L', used: ['local'] })
  })
  it('falls back when the first fails before any text', async () => {
    const r = await run(['local', 'pollinations'], impls({ local: fail('no gpu') }))
    expect(r).toEqual({ text: 'P', used: ['pollinations'] })
  })
  it('does not hide a failure after text was streamed', async () => {
    const half = async function* () {
      yield 'part'
      throw new Error('cut off')
    }
    await expect(run(['local', 'pollinations'], impls({ local: half }))).rejects.toThrow('cut off')
  })
  it('reports every failure when all fail', async () => {
    await expect(
      run(['local', 'pollinations'], impls({ local: fail('a'), pollinations: fail('b') }))
    ).rejects.toThrow(/local: a.*pollinations: b/)
  })
  it('fails clearly on an empty chain', async () => {
    await expect(run([], impls({}))).rejects.toThrow('No provider is available')
  })
})

describe('validateKeyConfig', () => {
  const good = { baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-x', model: 'gpt-4o-mini' }
  it('accepts a good config', () => expect(validateKeyConfig(good)).toBeNull())
  it('needs key, model and https', () => {
    expect(validateKeyConfig({ ...good, apiKey: '' })).toMatch(/API key/)
    expect(validateKeyConfig({ ...good, model: ' ' })).toMatch(/model/)
    expect(validateKeyConfig({ ...good, baseUrl: 'http://example.com/v1' })).toMatch(/https/)
    expect(validateKeyConfig({ ...good, baseUrl: 'nope' })).toMatch(/base URL/)
  })
  it('allows http on localhost', () => {
    expect(validateKeyConfig({ ...good, baseUrl: 'http://localhost:11434/v1' })).toBeNull()
  })
})

describe('providerLabel', () => {
  it('labels each provider', () => {
    expect(providerLabel('local', DEFAULT_SETTINGS)).toBe('In-browser model')
    expect(providerLabel('pollinations', DEFAULT_SETTINGS)).toBe('Pollinations')
    expect(providerLabel('key', DEFAULT_SETTINGS)).toBe('Your key · api.openai.com')
  })
})

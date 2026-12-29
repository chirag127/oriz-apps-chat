import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatRequest } from '@chirag127/oriz-ai'
import Studio from '../src/components/Studio'

const { chat, createAiClient } = vi.hoisted(() => ({ chat: vi.fn(), createAiClient: vi.fn() }))
vi.mock('@chirag127/oriz-ai', () => ({ createAiClient, groupMembers: () => ['g4f', 'g4f-oss'] }))
vi.mock('../src/lib/drafts', () => ({ listDrafts: async () => [], saveDraft: vi.fn(), deleteDraft: vi.fn(), newId: vi.fn(), deriveTitle: vi.fn() }))
vi.mock('@chirag127/oriz-ui/accordion', () => ({ Accordion: Box, AccordionItem: Box, AccordionTrigger: Box, AccordionContent: Box }))
vi.mock('@chirag127/oriz-ui/alert', () => ({ Alert: Box, AlertDescription: Box }))
vi.mock('@chirag127/oriz-ui/badge', () => ({ Badge: Box }))
vi.mock('@chirag127/oriz-ui/card', () => ({ Card: Box, CardContent: Box, CardHeader: Box, CardTitle: Box }))
vi.mock('@chirag127/oriz-ui/button', () => ({ Button: 'button' }))
vi.mock('@chirag127/oriz-ui/input', () => ({ Input: 'input' }))
vi.mock('@chirag127/oriz-ui/label', () => ({ Label: 'label' }))
vi.mock('@chirag127/oriz-ui/native-select', () => ({ NativeSelect: 'select', NativeSelectOption: 'option' }))
vi.mock('@chirag127/oriz-ui/textarea', () => ({ Textarea: 'textarea' }))
function Box({ children }: { children?: ReactNode }) { return createElement('div', null, children) }
let host: HTMLDivElement
let root: Root
beforeEach(async () => {
  chat.mockReset()
  createAiClient.mockReset().mockReturnValue({ chat })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(Studio)) })
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
async function fill(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
  const proto = input.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === label)!
  await act(async () => button.click())
}
const canvas = () => host.querySelector<HTMLTextAreaElement>('[aria-label="Writing canvas"]')!.value

it('waits for Generate, sends original prompts/model, and assembles content deltas', async () => {
  expect(createAiClient).not.toHaveBeenCalled()
  chat.mockImplementation(() => (async function* () { yield { content: 'Once ' }; yield { content: 'upon a time.' } })())
  await fill('#muse-topic', 'A lighthouse')
  await fill('#muse-model', 'chosen-model')
  await click('Generate')
  await vi.waitFor(() => expect(canvas()).toBe('Once upon a time.'))
  expect(createAiClient).toHaveBeenCalledWith({ models: { g4f: 'chosen-model', 'g4f-oss': 'chosen-model' } })
  expect(chat.mock.calls[0][0]).toMatchObject({
    messages: [{ role: 'system', content: expect.stringContaining('fiction') }, { role: 'user', content: expect.stringContaining('A lighthouse') }],
    stream: true,
    signal: expect.any(AbortSignal),
  })
})

it('shows a provider error while preserving partially streamed writing', async () => {
  chat.mockImplementation(() => (async function* () { yield { content: 'Still here.' }; throw new Error('offline') })())
  await fill('#muse-topic', 'A lighthouse')
  await click('Generate')
  await vi.waitFor(() => expect(host.textContent).toContain('AI providers are busy.'))
  expect(canvas()).toBe('Still here.')
})

it('Stop aborts the request without showing a provider failure', async () => {
  chat.mockImplementation((request: ChatRequest) => (async function* () {
    yield { content: 'Keep this.' }
    const { promise, reject } = Promise.withResolvers<void>()
    request.signal!.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true })
    await promise
  })())
  await fill('#muse-topic', 'A lighthouse')
  await click('Generate')
  await vi.waitFor(() => expect(canvas()).toBe('Keep this.'))
  await click('Stop')
  expect(chat.mock.calls[0][0].signal.aborted).toBe(true)
  expect(canvas()).toBe('Keep this.')
  expect(host.textContent).not.toContain('AI providers are busy.')
})

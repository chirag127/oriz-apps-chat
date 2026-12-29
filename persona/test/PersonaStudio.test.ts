import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatRequest } from '@chirag127/oriz-ai'
import PersonaStudio from '../src/components/PersonaStudio'
import { buildSystemPrompt } from '../src/lib/persona'
import { PRESETS } from '../src/lib/presets'

const { chat, createAiClient } = vi.hoisted(() => ({ chat: vi.fn(), createAiClient: vi.fn() }))
vi.mock('@chirag127/oriz-ai', () => ({ createAiClient }))
vi.mock('../src/lib/store', () => ({ loadAll: async () => [], saveOne: vi.fn(), removeOne: vi.fn(), exportJson: vi.fn(), importJson: vi.fn() }))
vi.mock('@chirag127/oriz-ui/alert', () => ({ Alert: Box, AlertDescription: Box }))
vi.mock('@chirag127/oriz-ui/badge', () => ({ Badge: Box }))
vi.mock('@chirag127/oriz-ui/card', () => ({ Card: Box, CardContent: Box, CardFooter: Box, CardHeader: Box }))
vi.mock('@chirag127/oriz-ui/button', () => ({ Button: 'button' }))
vi.mock('@chirag127/oriz-ui/input', () => ({ Input: 'input' }))
vi.mock('@chirag127/oriz-ui/label', () => ({ Label: 'label' }))
vi.mock('@chirag127/oriz-ui/native-select', () => ({ NativeSelect: 'select', NativeSelectOption: 'option' }))
vi.mock('@chirag127/oriz-ui/textarea', () => ({ Textarea: 'textarea' }))
function Box({ children }: { children?: ReactNode }) { return createElement('div', null, children) }
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo')
let host: HTMLDivElement
let root: Root
beforeEach(async () => {
  chat.mockReset()
  createAiClient.mockReset().mockReturnValue({ chat })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(createElement(PersonaStudio)))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  if (scrollToDescriptor) Object.defineProperty(HTMLElement.prototype, 'scrollTo', scrollToDescriptor)
  else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === label)!
  await act(async () => button.click())
}
async function sendMessage() {
  await click('Chat')
  const input = host.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Hello there')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Send')
}

it('loads AI only on Send and assembles native delta content with character history', async () => {
  expect(createAiClient).not.toHaveBeenCalled()
  chat.mockImplementation(() => (async function* () { yield { content: 'Welcome ' }; yield { content: 'back.' } })())
  await sendMessage()
  await vi.waitFor(() => expect(host.textContent).toContain('Welcome back.'))
  const request = chat.mock.calls[0][0]
  expect(request.messages[0]).toEqual({ role: 'system', content: buildSystemPrompt(PRESETS[0]) })
  expect(request.messages.at(-1)).toEqual({ role: 'user', content: 'Hello there' })
  expect(request.stream).toBe(true)
})

it('keeps user history and shows an error when providers fail', async () => {
  chat.mockImplementation(() => (async function* () { throw new Error('offline') })())
  await sendMessage()
  await vi.waitFor(() => expect(host.textContent).toContain('AI providers are busy'))
  expect(host.textContent).toContain('Hello there')
})

it('Stop aborts streaming without a provider error or lost partial reply', async () => {
  chat.mockImplementation((request: ChatRequest) => (async function* () {
    yield { content: 'Stay here.' }
    const { promise, reject } = Promise.withResolvers<void>()
    request.signal!.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true })
    await promise
  })())
  await sendMessage()
  await vi.waitFor(() => expect(host.textContent).toContain('Stay here.'))
  await click('Stop')
  expect(chat.mock.calls[0][0].signal.aborted).toBe(true)
  expect(host.textContent).not.toContain('AI providers are busy')
  expect(host.textContent).toContain('Stay here.')
})

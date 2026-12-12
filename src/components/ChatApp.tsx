import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { chat, listModels, OzAiError } from '@chirag127/oz-ai'
import { downloadBlob, onDropZone, readAsText } from '@chirag127/oz-file'
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  Label,
  NativeSelect,
  NativeSelectOption,
  cn,
} from '@chirag127/oriz-shell'
import { Textarea } from './ui/textarea'
import {
  type ChatMessage,
  type Conversation,
  deriveTitle,
  emptyConversation,
  toApiMessages,
} from '../lib/chat'
import { PRESETS, presetById } from '../lib/presets'
import { fileSlug, toJson, toMarkdown } from '../lib/exporter'
import {
  deleteConversation,
  listConversations,
  saveConversation,
} from '../lib/history'

// 'auto' = let oz-ai pick + fail over across its full provider/model space.
// Passing a concrete model to oz-ai pins it and DISABLES model-cycling, so the
// default must stay 'auto' for the failover chain to actually recover.
const DEFAULT_MODEL = 'auto'

type Status = 'idle' | 'thinking' | 'streaming' | 'error'

export default function ChatApp() {
  const [convo, setConvo] = useState<Conversation>(() => emptyConversation(DEFAULT_MODEL))
  const [input, setInput] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [models, setModels] = useState<string[]>([DEFAULT_MODEL])
  const [modelsLoading, setModelsLoading] = useState(true)
  const [presetId, setPresetId] = useState('general')
  const [history, setHistory] = useState<Conversation[]>([])
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [renderMd, setRenderMd] = useState<((s: string) => string) | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  const preset = presetById(presetId) ?? PRESETS[0]

  // lazy-load markdown renderer (marked+DOMPurify) once, off the critical path
  useEffect(() => {
    let live = true
    import('../lib/markdown').then((m) => {
      if (live) setRenderMd(() => m.renderMarkdown)
    })
    return () => {
      live = false
    }
  }, [])

  // load model list (all g4f models) with failover; never blocks the UI
  useEffect(() => {
    let live = true
    listModels()
      .then((list) => {
        if (!live) return
        if (list.length) {
          const uniq = Array.from(new Set([DEFAULT_MODEL, ...list]))
          setModels(uniq)
        }
      })
      .finally(() => live && setModelsLoading(false))
    return () => {
      live = false
    }
  }, [])

  // load history index
  const refreshHistory = useCallback(() => {
    listConversations().then(setHistory).catch(() => {})
  }, [])
  useEffect(refreshHistory, [refreshHistory])

  // autoscroll on new content
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [convo.messages, status])

  // drag-drop text/markdown files into the composer
  useEffect(() => {
    const el = dropRef.current
    if (!el) return
    return onDropZone(el, async (files) => {
      const f = files[0]
      if (!f) return
      try {
        const text = await readAsText(f)
        setInput((prev) => (prev ? prev + '\n\n' : '') + text)
        taRef.current?.focus()
      } catch {
        /* ignore unreadable files */
      }
    })
  }, [])

  const persist = useCallback((c: Conversation) => {
    saveConversation(c)
      .then(() => listConversations().then(setHistory))
      .catch(() => {})
  }, [])

  const stop = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setStatus('idle')
  }, [])

  const send = useCallback(async () => {
    const text = input.trim()
    if (!text || status === 'thinking' || status === 'streaming') return
    setError('')

    const now = Date.now()
    const userMsg: ChatMessage = { role: 'user', content: text, ts: now }
    const base: Conversation = {
      ...convo,
      messages: [...convo.messages, userMsg],
      updatedAt: now,
    }
    base.title = base.title === 'New chat' ? deriveTitle(base.messages) : base.title
    setConvo(base)
    setInput('')
    setStatus('thinking')

    const ac = new AbortController()
    abortRef.current = ac

    const apiMsgs = toApiMessages(base.messages, preset.system)
    // Only pin a model when the user picked a concrete one; 'auto' → omit so
    // oz-ai runs its default chain AND cycles the full model space on failure.
    const modelOpt = base.model === DEFAULT_MODEL ? {} : { model: base.model }

    const applyAssistant = (acc: string, aiTs: number) =>
      setConvo((c) => {
        const msgs = [...c.messages]
        const last = msgs[msgs.length - 1]
        if (last?.role === 'assistant') {
          msgs[msgs.length - 1] = { ...last, content: acc }
        } else {
          msgs.push({ role: 'assistant', content: acc, ts: aiTs })
        }
        return { ...c, messages: msgs, updatedAt: Date.now() }
      })

    try {
      const stream = await chat(apiMsgs, {
        ...modelOpt,
        stream: true,
        signal: ac.signal,
      })
      setStatus('streaming')
      let acc = ''
      const aiTs = Date.now()
      for await (const delta of stream) {
        acc += delta
        applyAssistant(acc, aiTs)
      }
      setStatus('idle')
      abortRef.current = null
      setConvo((c) => {
        const done = { ...c, updatedAt: Date.now() }
        persist(done)
        return done
      })
    } catch (e) {
      if (ac.signal.aborted) {
        abortRef.current = null
        setStatus('idle')
        setConvo((c) => {
          persist(c)
          return c
        })
        return
      }
      // Streaming has no model-cycling (oz-ai only cycles non-stream). One
      // retry as a non-streaming completion WITHOUT a pinned model exhausts the
      // whole provider/model space before surfacing an error.
      try {
        setStatus('thinking')
        const reply = await chat(apiMsgs, { signal: ac.signal })
        applyAssistant(reply, Date.now())
        setStatus('idle')
        abortRef.current = null
        setConvo((c) => {
          const done = { ...c, updatedAt: Date.now() }
          persist(done)
          return done
        })
        return
      } catch (e2) {
        abortRef.current = null
        if (ac.signal.aborted) {
          setStatus('idle')
          return
        }
        setStatus('error')
        setError(
          e2 instanceof OzAiError
            ? 'All AI providers are busy right now. Try again in a moment, or switch model.'
            : e2 instanceof Error
              ? e2.message
              : 'Something went wrong.'
        )
      }
    }
  }, [input, status, convo, preset.system, persist])

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  const newChat = () => {
    stop()
    setConvo(emptyConversation(convo.model))
    setError('')
    setSidebarOpen(false)
    taRef.current?.focus()
  }

  const openConvo = (c: Conversation) => {
    stop()
    setConvo(c)
    setError('')
    setSidebarOpen(false)
  }

  const removeConvo = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    await deleteConversation(id)
    refreshHistory()
    if (id === convo.id) newChat()
  }

  const exportMd = () => {
    const blob = new Blob([toMarkdown(convo)], { type: 'text/markdown' })
    downloadBlob(blob, `${fileSlug(convo.title)}.md`)
  }
  const exportJson = () => {
    const blob = new Blob([toJson(convo)], { type: 'application/json' })
    downloadBlob(blob, `${fileSlug(convo.title)}.json`)
  }

  const busy = status === 'thinking' || status === 'streaming'
  const empty = convo.messages.length === 0

  const rendered = useMemo(() => {
    if (!renderMd) return null
    return convo.messages.map((m) => (m.role === 'assistant' ? renderMd(m.content) : ''))
  }, [convo.messages, renderMd])

  return (
    <div className="chat-shell">
      <Card className={cn('chat-side gap-3 p-3', sidebarOpen && 'is-open')}>
        <Button className="w-full" onClick={newChat}>
          + New chat
        </Button>
        <div className="side-list" role="list" aria-label="Chat history">
          {history.length === 0 && <p className="p-2 text-sm text-muted-foreground">No saved chats yet.</p>}
          {history.map((c) => (
            <div key={c.id} role="listitem" className="flex items-center gap-1">
              <Button
                variant={c.id === convo.id ? 'secondary' : 'ghost'}
                size="sm"
                className="min-w-0 flex-1 justify-start"
                onClick={() => openConvo(c)}
              >
                <span className="truncate">{c.title}</span>
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${c.title}`}
                onClick={(e) => removeConvo(c.id, e)}
              >
                ×
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="chat-main gap-0 py-0">
        <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
          <Button
            variant="outline"
            size="icon"
            className="side-toggle"
            aria-label="Toggle history"
            onClick={() => setSidebarOpen((o) => !o)}
          >
            ☰
          </Button>
          <div className="flex flex-col gap-1">
            <Label htmlFor="chat-model" className="text-xs text-muted-foreground">
              Model
            </Label>
            <NativeSelect
              id="chat-model"
              className="max-w-32 sm:max-w-48"
              value={convo.model}
              onChange={(e) => setConvo((c) => ({ ...c, model: e.target.value }))}
              disabled={busy}
            >
              {models.map((m) => (
                <NativeSelectOption key={m} value={m}>
                  {m === DEFAULT_MODEL ? 'Auto (best available)' : m}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="chat-preset" className="text-xs text-muted-foreground">
              Preset
            </Label>
            <NativeSelect
              id="chat-preset"
              className="max-w-32 sm:max-w-48"
              value={presetId}
              onChange={(e) => {
                setPresetId(e.target.value)
                const p = presetById(e.target.value)
                if (p?.seed && !input) setInput(p.seed)
              }}
              disabled={busy}
            >
              {PRESETS.map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Badge variant={busy ? 'default' : 'secondary'} className="self-center" title="Model status">
            {busy ? 'Working' : 'Ready'}
          </Badge>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={exportMd} disabled={empty} title="Export Markdown">
              ↓ .md
            </Button>
            <Button variant="outline" size="sm" onClick={exportJson} disabled={empty} title="Export JSON">
              ↓ .json
            </Button>
          </div>
        </div>

        <div
          className={cn('chat-stream', empty && 'is-empty')}
          ref={scrollRef}
          aria-live="polite"
        >
          {empty && (
            <div className="empty-state">
              <h2>Start a conversation</h2>
              <p>
                Free AI chat, right in your browser. Pick a model, choose a preset, ask anything.
                Your history stays on this device.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  'Explain quantum entanglement simply',
                  'Write a haiku about the aurora',
                  'Debug this Python error',
                  'Ideas for a weekend project',
                ].map((s) => (
                  <Button key={s} variant="outline" size="sm" className="rounded-full" onClick={() => setInput(s)}>
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {convo.messages.map((m, i) => (
            <Card
              key={i}
              size="sm"
              className={cn(
                'max-w-[92%] gap-1 sm:max-w-[82%]',
                m.role === 'user' ? 'self-end bg-primary text-primary-foreground' : 'self-start bg-muted'
              )}
            >
              <CardContent className="gap-1">
                <div className="text-xs opacity-75">{m.role === 'user' ? 'You' : 'Assistant'}</div>
                {m.role === 'assistant' && rendered && rendered[i] ? (
                  <div
                    className="bubble__body md"
                    dangerouslySetInnerHTML={{ __html: rendered[i] }}
                  />
                ) : (
                  <div className="bubble__body">{m.content}</div>
                )}
              </CardContent>
            </Card>
          ))}

          {status === 'thinking' && (
            <Card size="sm" className="max-w-[92%] gap-1 self-start bg-muted sm:max-w-[82%]">
              <CardContent className="gap-1">
                <div className="text-xs opacity-75">Assistant</div>
                <div className="typing" role="status" aria-label="Assistant is thinking">
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {error && (
          <Alert variant="destructive" className="mx-4 mb-2 w-auto">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="composer" ref={dropRef}>
          <Textarea
            ref={taRef}
            className="max-h-36 flex-1 resize-none"
            placeholder="Message…  (Enter to send · Shift+Enter for newline · drop a .txt/.md file)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            aria-label="Message"
          />
          {busy ? (
            <Button variant="destructive" onClick={stop}>
              Stop
            </Button>
          ) : (
            <Button onClick={send} disabled={!input.trim()}>
              Send
            </Button>
          )}
        </div>
        {modelsLoading && <p className="px-4 pb-2 text-xs text-muted-foreground">Loading full model list…</p>}
      </Card>
    </div>
  )
}


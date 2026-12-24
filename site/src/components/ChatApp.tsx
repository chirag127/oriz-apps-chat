import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { downloadBlob, onDropZone, readAsText } from '@chirag127/oz-file'
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
  cn,
} from '@chirag127/oriz-shell'
import { DownloadIcon, MenuIcon, PlusIcon, XIcon } from 'lucide-react'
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
import {
  DEFAULT_SETTINGS,
  MODE_LABELS,
  makeKeyProvider,
  planChain,
  providerLabel,
  streamPollinations,
  streamWithFallback,
  type ProviderImpls,
  type ProviderMode,
  type ProviderSettings,
} from '../lib/providers'
import { loadSettings, saveSettings } from '../lib/settings'
import { applyChatAds, chatAdsAllowed } from '../lib/ads'

// The conversation record keeps a model field for export. The real provider is stored per message.
const DEFAULT_MODEL = 'auto'

type Status = 'idle' | 'thinking' | 'streaming' | 'error'

export default function ChatApp() {
  const [convo, setConvo] = useState<Conversation>(() => emptyConversation(DEFAULT_MODEL))
  const [input, setInput] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<ProviderSettings>(DEFAULT_SETTINGS)
  const [localNote, setLocalNote] = useState('')
  const [driveNote, setDriveNote] = useState('')
  const [driveBusy, setDriveBusy] = useState(false)
  const [presetId, setPresetId] = useState('general')
  const [history, setHistory] = useState<Conversation[]>([])
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [renderMd, setRenderMd] = useState<((s: string) => string) | null>(null)

  const requestRef = useRef<{ controller: AbortController; conversation: Conversation } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const historyToggleRef = useRef<HTMLButtonElement>(null)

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

  // provider settings live in this browser only
  useEffect(() => {
    setSettings(loadSettings())
  }, [])
  const updateSettings = (next: ProviderSettings) => {
    setSettings(next)
    saveSettings(next)
  }

  // progress text while the in-browser model downloads and loads
  useEffect(() => {
    let live = true
    import('../lib/localEngine').then((m) => {
      m.setLocalProgressListener((p, text) => {
        if (live) setLocalNote(p >= 1 ? '' : `In-browser model: ${Math.round(p * 100)}% ${text}`)
      })
    })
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
    const request = requestRef.current
    requestRef.current = null
    if (request) {
      request.controller.abort()
      persist(request.conversation)
    }
    setStatus('idle')
  }, [persist])

  useEffect(() => () => {
    const request = requestRef.current
    requestRef.current = null
    if (request) {
      request.controller.abort()
      void saveConversation(request.conversation).catch(() => {})
    }
  }, [])

  const send = useCallback(async () => {
    const text = input.trim()
    if (!text || requestRef.current) return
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
    const request = { controller: ac, conversation: base }
    requestRef.current = request
    persist(base)

    const apiMsgs = toApiMessages(base.messages, preset.system)
    const webgpu = typeof navigator !== 'undefined' && 'gpu' in navigator
    const impls: ProviderImpls = {
      local: (m, sig) =>
        (async function* () {
          const mod = await import('../lib/localEngine')
          yield* mod.streamLocal(m, sig)
        })(),
      pollinations: streamPollinations,
      key: makeKeyProvider(settings.key),
    }

    const applyAssistant = (acc: string, aiTs: number, provider: string) => {
      const c = request.conversation
      const msgs = [...c.messages]
      const last = msgs[msgs.length - 1]
      if (last?.role === 'assistant' && last.ts === aiTs) {
        msgs[msgs.length - 1] = { ...last, content: acc, provider }
      } else {
        msgs.push({ role: 'assistant', content: acc, ts: aiTs, provider })
      }
      request.conversation = { ...c, messages: msgs, updatedAt: Date.now() }
      setConvo(request.conversation)
    }

    const finish = () => {
      if (requestRef.current !== request) return
      requestRef.current = null
      setStatus('idle')
      persist(request.conversation)
    }

    try {
      const chain = planChain(settings.mode, { webgpu })
      let acc = ''
      const aiTs = Date.now()
      for await (const d of streamWithFallback(chain, impls, apiMsgs, ac.signal)) {
        if (requestRef.current !== request) return
        setStatus('streaming')
        acc += d.delta
        applyAssistant(acc, aiTs, providerLabel(d.provider, settings))
      }
      finish()
    } catch (e) {
      if (requestRef.current !== request) return
      finish()
      if (ac.signal.aborted) return
      setStatus('error')
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    }
  }, [input, convo, preset.system, persist, settings])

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
    if (id === convo.id) newChat()
    await deleteConversation(id)
    refreshHistory()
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

  // No ads during an active chat (owner answer 21).
  useEffect(() => {
    applyChatAds(document.documentElement, chatAdsAllowed({ messages: convo.messages.length, busy }))
  }, [convo.messages.length, busy])
  useEffect(() => () => applyChatAds(document.documentElement, true), [])

  const clientId = (import.meta.env.PUBLIC_GOOGLE_CLIENT_ID as string | undefined) ?? ''
  const runDrive = async (kind: 'backup' | 'restore') => {
    setDriveBusy(true)
    setDriveNote('')
    try {
      const { createChatDriveSync } = await import('../lib/driveSync')
      const sync = createChatDriveSync(clientId)
      const local = await listConversations()
      if (kind === 'backup') {
        const n = await sync.backup(local)
        setDriveNote(`Backed up ${n} chat${n === 1 ? '' : 's'} to your Google Drive.`)
      } else {
        const incoming = await sync.restore(local)
        for (const c of incoming) await saveConversation(c)
        refreshHistory()
        setDriveNote(`Restored ${incoming.length} chat${incoming.length === 1 ? '' : 's'} from your Google Drive.`)
      }
    } catch (e) {
      setDriveNote(e instanceof Error ? e.message : 'Google Drive sync failed.')
    } finally {
      setDriveBusy(false)
    }
  }

  const rendered = useMemo(() => {
    if (!renderMd) return null
    return convo.messages.map((m) => (m.role === 'assistant' ? renderMd(m.content) : ''))
  }, [convo.messages, renderMd])

  return (
    <div
      className="chat-shell"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && sidebarOpen && historyToggleRef.current?.offsetWidth) {
          event.preventDefault()
          setSidebarOpen(false)
          historyToggleRef.current.focus()
        }
      }}
    >
      <Button
        ref={historyToggleRef}
        variant="outline"
        size="icon"
        className="side-toggle"
        aria-label="Toggle history"
        aria-controls="chat-history"
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen((o) => !o)}
      >
        <MenuIcon aria-hidden="true" />
      </Button>
      <Card id="chat-history" className={cn('chat-side gap-3 p-3', sidebarOpen && 'is-open')}>
        <Button className="w-full" onClick={newChat}>
          <PlusIcon aria-hidden="true" />
          New chat
        </Button>
        <div className="side-list" role="list" aria-label="Chat history">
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
                <XIcon aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
        {history.length === 0 && <p className="p-2 text-sm text-muted-foreground">No saved chats yet.</p>}
        <div className="flex flex-col gap-2 border-t pt-3">
          <p className="text-xs text-muted-foreground">Backup to your own Google Drive (optional)</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={!clientId || driveBusy} onClick={() => runDrive('backup')}>
              Back up
            </Button>
            <Button variant="outline" size="sm" disabled={!clientId || driveBusy} onClick={() => runDrive('restore')}>
              Restore
            </Button>
          </div>
          {!clientId && <p className="text-xs text-muted-foreground">Drive sync is off until a Google client ID is set.</p>}
          {driveNote && <p className="text-xs" role="status">{driveNote}</p>}
        </div>
      </Card>

      <Card className="chat-main gap-0 py-0">
        <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="chat-provider" className="text-xs text-muted-foreground">
              Provider
            </Label>
            <NativeSelect
              id="chat-provider"
              className="max-w-40 sm:max-w-64"
              value={settings.mode}
              onChange={(e) => updateSettings({ ...settings, mode: e.target.value as ProviderMode })}
              disabled={busy}
            >
              {(Object.keys(MODE_LABELS) as ProviderMode[]).map((m) => (
                <NativeSelectOption key={m} value={m}>
                  {MODE_LABELS[m]}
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
              <DownloadIcon aria-hidden="true" />
              .md
            </Button>
            <Button variant="outline" size="sm" onClick={exportJson} disabled={empty} title="Export JSON">
              <DownloadIcon aria-hidden="true" />
              .json
            </Button>
          </div>
        </div>

        {settings.mode === 'key' && (
          <div className="grid gap-2 border-b px-4 py-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="key-base" className="text-xs text-muted-foreground">
                Base URL
              </Label>
              <Input
                id="key-base"
                value={settings.key.baseUrl}
                onChange={(e) => updateSettings({ ...settings, key: { ...settings.key, baseUrl: e.target.value } })}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="key-model" className="text-xs text-muted-foreground">
                Model name
              </Label>
              <Input
                id="key-model"
                value={settings.key.model}
                onChange={(e) => updateSettings({ ...settings, key: { ...settings.key, model: e.target.value } })}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="key-api" className="text-xs text-muted-foreground">
                API key
              </Label>
              <Input
                id="key-api"
                type="password"
                autoComplete="off"
                value={settings.key.apiKey}
                onChange={(e) => updateSettings({ ...settings, key: { ...settings.key, apiKey: e.target.value } })}
              />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-3">
              Your key stays in this browser. It goes only to the base URL above. It is never saved to Drive.
            </p>
          </div>
        )}
        {localNote && <p className="border-b px-4 py-2 text-xs text-muted-foreground">{localNote}</p>}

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
                  <Button key={s} variant="outline" size="sm" onClick={() => setInput(s)}>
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
                <div className="text-xs opacity-75">
                  {m.role === 'user' ? 'You' : m.provider ? `Assistant · ${m.provider}` : 'Assistant'}
                </div>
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
      </Card>
    </div>
  )
}


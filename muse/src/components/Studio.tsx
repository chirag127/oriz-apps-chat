import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@chirag127/oriz-ui/accordion'
import { Alert, AlertDescription } from '@chirag127/oriz-ui/alert'
import { Badge } from '@chirag127/oriz-ui/badge'
import { Button } from '@chirag127/oriz-ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@chirag127/oriz-ui/card'
import { Input } from '@chirag127/oriz-ui/input'
import { Label } from '@chirag127/oriz-ui/label'
import { NativeSelect, NativeSelectOption } from '@chirag127/oriz-ui/native-select'
import { Textarea } from '@chirag127/oriz-ui/textarea'
import { downloadBlob, readAsText } from '@chirag127/oriz-file'
import {
  GENRES,
  type Genre,
  type LengthId,
  LENGTHS,
  STYLES,
  TONES,
} from '../lib/genres'
import { libraryFor, PROMPT_LIBRARY } from '../lib/library'
import {
  buildContinuePrompt,
  buildGeneratePrompt,
  buildRewritePrompt,
  systemFor,
  wordCount,
} from '../lib/prompt'
import {
  type Draft,
  deleteDraft,
  deriveTitle,
  listDrafts,
  newId,
  saveDraft,
} from '../lib/drafts'

type Mode = 'generate' | 'continue' | 'rewrite'

// lazy marked — only pulled in when preview is toggled
let markedFn: ((s: string) => string) | null = null
async function renderMd(src: string): Promise<string> {
  if (!markedFn) {
    const mod = await import('marked')
    markedFn = (s: string) => mod.marked.parse(s, { async: false }) as string
  }
  return markedFn(src)
}

export default function Studio() {
  const [genre, setGenre] = useState<Genre>('story')
  const [topic, setTopic] = useState('')
  const [style, setStyle] = useState('')
  const [tone, setTone] = useState('')
  const [length, setLength] = useState<LengthId>('medium')
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<Mode>('generate')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const [previewHtml, setPreviewHtml] = useState('')
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [model, setModel] = useState<string>('') // '' = auto
  const abortRef = useRef<AbortController | null>(null)
  const editorRef = useRef<HTMLTextAreaElement>(null)

  const lib = useMemo(() => libraryFor(genre), [genre])
  const words = useMemo(() => wordCount(content), [content])

  const refreshDrafts = useCallback(() => {
    listDrafts().then(setDrafts).catch(() => {})
  }, [])

  useEffect(() => {
    refreshDrafts()
  }, [refreshDrafts])

  useEffect(() => {
    if (!preview) return
    let live = true
    renderMd(content).then((h) => {
      if (live) setPreviewHtml(h)
    })
    return () => {
      live = false
    }
  }, [preview, content])

  const stop = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
  }, [])

  const runStream = useCallback(
    async (system: string, prompt: string, append: boolean) => {
      setError('')
      setBusy(true)
      const ac = new AbortController()
      abortRef.current = ac
      const start = append ? `${content}${content && !content.endsWith('\n') ? '\n\n' : ''}` : ''
      if (!append) setContent('')
      let acc = start
      try {
        // Keep the AI bundle behind the user's Generate, Continue or Rewrite action.
        const { createAiClient, groupMembers } = await import('@chirag127/oriz-ai')
        const ai = createAiClient({
          models: model ? Object.fromEntries(groupMembers('g4f').map((id) => [id, model])) : undefined,
        })
        const stream = ai.chat({
          messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
          stream: true,
          signal: ac.signal,
        })
        for await (const delta of stream) {
          acc += delta.content
          setContent(acc)
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        if (!ac.signal.aborted && msg !== 'aborted')
          setError('AI providers are busy. Your text is safe — try again, or keep writing by hand.')
      } finally {
        setBusy(false)
        abortRef.current = null
      }
    },
    [content, model],
  )

  const onGenerate = useCallback(() => {
    if (!topic.trim() || busy) return
    setMode('generate')
    runStream(
      systemFor(genre, style),
      buildGeneratePrompt({ genre, topic, style, tone, length }),
      false,
    )
  }, [busy, genre, length, runStream, style, tone, topic])

  const onContinue = useCallback(() => {
    if (!content.trim() || busy) return
    setMode('continue')
    runStream(systemFor(genre, style), buildContinuePrompt(content, topic || undefined), true)
  }, [busy, content, genre, runStream, style, topic])

  const onRewrite = useCallback(() => {
    if (!content.trim() || busy || !style) return
    setMode('rewrite')
    runStream(systemFor(genre, style), buildRewritePrompt(content, style, tone), false)
  }, [busy, content, genre, runStream, style, tone])

  const onSave = useCallback(async () => {
    if (!content.trim()) return
    const id = activeId ?? newId()
    const existing = drafts.find((d) => d.id === id)
    const rec = await saveDraft({
      id,
      genre,
      content,
      title: deriveTitle(content),
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    })
    setActiveId(rec.id)
    refreshDrafts()
  }, [activeId, content, drafts, genre, refreshDrafts])

  const onNew = useCallback(() => {
    stop()
    setContent('')
    setActiveId(null)
    setTopic('')
    setError('')
    editorRef.current?.focus()
  }, [stop])

  const onLoad = useCallback((d: Draft) => {
    stop()
    setActiveId(d.id)
    setGenre(d.genre)
    setContent(d.content)
    setError('')
  }, [stop])

  const onDelete = useCallback(
    async (id: string) => {
      await deleteDraft(id)
      if (activeId === id) setActiveId(null)
      refreshDrafts()
    },
    [activeId, refreshDrafts],
  )

  const onExport = useCallback(() => {
    if (!content.trim()) return
    const name = `${deriveTitle(content, 'oriz-muse').replace(/[^\w-]+/g, '-')}.md`
    downloadBlob(new Blob([content], { type: 'text/markdown' }), name)
  }, [content])

  const onImport = useCallback(async (file: File) => {
    const text = await readAsText(file)
    setContent(text)
    setActiveId(null)
  }, [])

  const [drag, setDrag] = useState(false)
  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setDrag(false)
      const f = e.dataTransfer.files?.[0]
      if (f) onImport(f)
    },
    [onImport],
  )

  const items = lib.length ? lib : PROMPT_LIBRARY
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: file drop zone, pointer-only shortcut, the editor stays usable by keyboard
    <div
      className="relative grid items-start gap-4 @3xl:grid-cols-[18rem_minmax(0,1fr)] @7xl:grid-cols-[18rem_minmax(0,1fr)_15rem]"
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
    >
      <Card className="gap-4">
        <CardContent className="gap-4">
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-semibold">Genre</legend>
            <div className="flex flex-wrap gap-1.5">
              {GENRES.map((g) => (
                <Button key={g.id} type="button" size="xs" variant={genre === g.id ? 'default' : 'outline'} aria-pressed={genre === g.id} onClick={() => setGenre(g.id)} title={g.blurb}>
                  {g.label}
                </Button>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-2">
            <Label htmlFor="muse-topic">Topic / seed</Label>
            <Textarea id="muse-topic" ref={editorRef} rows={3} className="field-sizing-fixed resize-y" value={topic} placeholder="a lighthouse keeper, the last night of summer…" onChange={(e) => setTopic(e.target.value)} />
          </div>

          <div className="flex gap-2">
            <div className="grid min-w-0 flex-1 gap-2">
              <Label htmlFor="muse-style">Style</Label>
              <NativeSelect id="muse-style" className="w-full" value={style} onChange={(e) => setStyle(e.target.value)}>
                <NativeSelectOption value="">— auto —</NativeSelectOption>
                {STYLES.map((s) => (<NativeSelectOption key={s.id} value={s.label}>{s.label}</NativeSelectOption>))}
              </NativeSelect>
            </div>
            <div className="grid min-w-0 flex-1 gap-2">
              <Label htmlFor="muse-tone">Tone</Label>
              <NativeSelect id="muse-tone" className="w-full" value={tone} onChange={(e) => setTone(e.target.value)}>
                <NativeSelectOption value="">— auto —</NativeSelectOption>
                {TONES.map((t) => (<NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>))}
              </NativeSelect>
            </div>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-semibold">Length</legend>
            <div className="flex flex-wrap gap-1.5">
              {LENGTHS.map((l) => (
                <Button key={l.id} type="button" size="xs" variant={length === l.id ? 'default' : 'outline'} aria-pressed={length === l.id} onClick={() => setLength(l.id)} title={l.words}>
                  {l.label}
                </Button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-2">
            {!busy ? (
              <Button type="button" className="flex-1" onClick={onGenerate} disabled={!topic.trim()}>Generate</Button>
            ) : (
              <Button type="button" variant="destructive" className="flex-1" onClick={stop}>Stop</Button>
            )}
            <Button type="button" variant="outline" onClick={onContinue} disabled={busy || !content.trim()}>Continue</Button>
            <Button type="button" variant="outline" onClick={onRewrite} disabled={busy || !content.trim() || !style} title={!style ? 'Pick a style to rewrite' : 'Rewrite in the chosen style'}>Rewrite</Button>
          </div>

          <p className="text-xs text-muted-foreground">Generate, Continue and Rewrite send your prompt and relevant writing to external AI providers. Do not enter private or sensitive data.</p>
          <Accordion type="multiple">
            <AccordionItem value="library">
              <AccordionTrigger>Prompt library ({items.length})</AccordionTrigger>
              <AccordionContent>
                <ul className="grid max-h-64 gap-1 overflow-auto">
                  {items.map((p) => (
                    <li key={p.id}>
                      <Button type="button" variant="ghost" className="h-auto w-full flex-col items-start gap-0.5 whitespace-normal py-1.5 text-left" onClick={() => { setGenre(p.genre); setTopic(p.prompt) }}>
                        <strong className="text-sm">{p.title}</strong>
                        <span className="text-xs font-normal text-muted-foreground">{p.prompt}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
            <AccordionItem value="model">
              <AccordionTrigger>Model (optional)</AccordionTrigger>
              <AccordionContent className="grid gap-2">
                <Label htmlFor="muse-model" className="sr-only">Model</Label>
                <Input id="muse-model" type="text" value={model} placeholder="auto — leave blank" onChange={(e) => setModel(e.target.value)} />
                <p className="text-xs text-muted-foreground">Blank = automatic provider failover. A model choice applies to gpt4free; other fallback providers use their defaults.</p>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>

      <section className="flex min-h-[60vh] min-w-0 flex-col">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <Badge variant="secondary" aria-live="polite">{words} word{words === 1 ? '' : 's'}{busy ? ` · ${mode}…` : ''}</Badge>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={() => setPreview((p) => !p)} disabled={!content.trim()}>{preview ? 'Edit' : 'Preview'}</Button>
            <Button type="button" size="sm" variant="outline" onClick={onSave} disabled={!content.trim()}>Save</Button>
            <Button type="button" size="sm" variant="outline" onClick={onExport} disabled={!content.trim()}>Export .md</Button>
            <Button type="button" size="sm" variant="outline" onClick={onNew}>New</Button>
          </div>
        </div>

        {error && (
          <Alert variant="destructive" className="mb-2">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {preview ? (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: marked output of the user's own text, shown only to that user
          <article className="studio-preview" dangerouslySetInnerHTML={{ __html: previewHtml }} />
        ) : (
          <Textarea
            className={`field-sizing-fixed min-h-[55vh] flex-1 resize-y px-5 py-4 text-base leading-7${busy ? ' studio-flow' : ''}`}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Your page begins here. Pick a genre, seed a topic, and Generate — or just start writing and let the muse Continue."
            aria-label="Writing canvas"
          />
        )}
        {drag && <div className="studio-drop">Drop a .md or .txt to load it</div>}
      </section>

      <Card size="sm" className="@3xl:col-span-full @7xl:col-auto">
        <CardHeader>
          <CardTitle>
            <h2 className="text-lg font-semibold">Drafts</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {drafts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No saved drafts yet. Write something, then Save — it stays in this browser only.</p>
          ) : (
            <ul className="grid gap-1.5">
              {drafts.map((d) => (
                <li key={d.id} className={`flex items-stretch overflow-hidden rounded-md border ${d.id === activeId ? 'border-primary' : ''}`}>
                  <Button type="button" variant="ghost" className="h-auto min-w-0 flex-1 flex-col items-start gap-0 rounded-none py-1.5 text-left" onClick={() => onLoad(d)}>
                    <strong className="max-w-full truncate text-sm">{d.title}</strong>
                    <span className="text-xs font-normal text-muted-foreground">{d.genre} · {new Date(d.updatedAt).toLocaleDateString()}</span>
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="h-auto rounded-none border-l hover:text-destructive" aria-label={`Delete ${d.title}`} onClick={() => onDelete(d.id)}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

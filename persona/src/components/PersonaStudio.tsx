import { useEffect, useRef, useState, useCallback } from 'react';
import { ArrowLeftIcon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react';
import {
  type Persona,
  type ChatMessage,
  VOICES,
  ACCENTS,
  emptyPersona,
  buildSystemPrompt,
  validatePersona,
  initials,
  pickEmoji,
  uid,
} from '../lib/persona';
import { PRESETS } from '../lib/presets';
import { shareUrl, readShared } from '../lib/share';
import { loadAll, saveOne, removeOne, exportJson, importJson } from '../lib/store';
import { Alert, AlertDescription } from '@chirag127/oriz-ui/alert';
import { Badge } from '@chirag127/oriz-ui/badge';
import { Button } from '@chirag127/oriz-ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@chirag127/oriz-ui/card';
import { Input } from '@chirag127/oriz-ui/input';
import { Label } from '@chirag127/oriz-ui/label';
import { NativeSelect, NativeSelectOption } from '@chirag127/oriz-ui/native-select';
import { Textarea } from '@chirag127/oriz-ui/textarea';

type View = 'gallery' | 'edit' | 'chat';

function Avatar({ p, size = 44 }: { p: Persona; size?: number }) {
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, ${p.accent}, #22d3ee)` }}
      aria-hidden="true"
    >
      {p.emoji || initials(p.name)}
    </span>
  );
}

export default function PersonaStudio() {
  const [view, setView] = useState<View>('gallery');
  const [saved, setSaved] = useState<Persona[]>([]);
  const [draft, setDraft] = useState<Persona | null>(null);
  const [active, setActive] = useState<Persona | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [traitInput, setTraitInput] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => setSaved(await loadAll()), []);

  useEffect(() => {
    refresh();
    const shared = readShared(location.search);
    if (shared) {
      setActive(shared);
      setMessages(shared.greeting ? [{ role: 'assistant', content: shared.greeting }] : []);
      setView('chat');
      history.replaceState(null, '', location.pathname);
      flash(`Loaded shared character: ${shared.name}`);
    }
  }, [refresh]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  function flash(m: string) {
    setToast(m);
    setTimeout(() => setToast(''), 2600);
  }

  function startNew() {
    setDraft(emptyPersona());
    setErr('');
    setTraitInput('');
    setView('edit');
  }
  function editExisting(p: Persona) {
    setDraft({ ...p });
    setErr('');
    setTraitInput('');
    setView('edit');
  }

  function addTrait() {
    const t = traitInput.trim();
    if (!t || !draft) return;
    if (!draft.traits.includes(t)) setDraft({ ...draft, traits: [...draft.traits, t] });
    setTraitInput('');
  }

  async function saveDraft() {
    if (!draft) return;
    const p = { ...draft, emoji: draft.emoji || pickEmoji(draft.name) };
    const errs = validatePersona(p);
    if (errs.length) return setErr(errs.join(' · '));
    await saveOne(p);
    await refresh();
    flash(`Saved ${p.name}`);
    openChat(p);
  }

  function openChat(p: Persona) {
    setActive(p);
    setMessages(p.greeting ? [{ role: 'assistant', content: p.greeting }] : []);
    setView('chat');
  }

  async function send() {
    if (!active || !input.trim() || thinking) return;
    const userMsg: ChatMessage = { role: 'user', content: input.trim() };
    const history = [...messages, userMsg];
    setMessages(history);
    setInput('');
    setThinking(true);
    setErr('');
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      // Load AI only after Send, not while browsing or editing characters.
      const { createAiClient } = await import('@chirag127/oriz-ai');
      const stream = createAiClient().chat({
        messages: [
          { role: 'system', content: buildSystemPrompt(active) },
          ...history.map((m) => ({ role: m.role, content: m.content })),
        ],
        stream: true,
        signal: ac.signal,
      });
      let acc = '';
      setMessages([...history, { role: 'assistant', content: '' }]);
      for await (const chunk of stream) {
        acc += chunk.content;
        setMessages([...history, { role: 'assistant', content: acc }]);
      }
      if (!acc.trim()) throw new Error('empty');
    } catch (e) {
      const aborted = ac.signal.aborted || (e as Error)?.message === 'aborted';
      setMessages((m) => m.filter((x) => x.content !== ''));
      if (!aborted) setErr('AI providers are busy — try again in a moment. Your character and chat are safe.');
    } finally {
      setThinking(false);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function share() {
    if (!active) return;
    const url = shareUrl(active, location.origin + import.meta.env.BASE_URL);
    try {
      await navigator.clipboard.writeText(url);
      flash('Share link copied to clipboard');
    } catch {
      prompt('Copy this share link:', url);
    }
  }

  async function del(id: string) {
    await removeOne(id);
    await refresh();
    flash('Character deleted');
  }

  async function doExport() {
    const { downloadBlob } = await import('@chirag127/oriz-file');
    downloadBlob(new Blob([await exportJson()], { type: 'application/json' }), 'oriz-personas.json');
  }

  async function onImport(f: File) {
    const { readAsText } = await import('@chirag127/oriz-file');
    try {
      const n = await importJson(await readAsText(f));
      await refresh();
      flash(`Imported ${n} character${n === 1 ? '' : 's'}`);
    } catch {
      flash('Import failed — invalid file');
    }
  }

  const list = saved.length ? saved : PRESETS;

  return (
    <div className="studio">
      {toast && (
        <Alert className="toast" role="status">
          <AlertDescription className="text-primary-foreground">{toast}</AlertDescription>
        </Alert>
      )}

      {view === 'gallery' && (
        <section aria-label="Character gallery">
          <div className="bar">
            <h2 className="h">{saved.length ? 'Your characters' : 'Try a starter character'}</h2>
            <div className="bar__actions">
              <Button onClick={startNew}><PlusIcon aria-hidden="true" />New character</Button>
              {saved.length > 0 && <Button variant="outline" onClick={doExport}>Export</Button>}
              <Button variant="outline" onClick={() => fileRef.current?.click()}>Import</Button>
              <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
            </div>
          </div>
          {!saved.length && <p className="muted">These are examples. Chat with one, or hit <b>New character</b> to build your own. Everything stays in your browser.</p>}
          <div className="cast-grid">
            {list.map((p) => (
              <Card key={p.id} className="h-full gap-0 py-0">
                <div className="ccard__top" style={{ background: `linear-gradient(135deg, ${p.accent}, #22d3ee)` }}>
                  <Avatar p={p} size={58} />
                </div>
                <CardContent className="flex-1 gap-0 px-4 pt-3 pb-1">
                  <h3 className="ccard__name">{p.name}</h3>
                  <p className="ccard__tag">{p.tagline || '-'}</p>
                  <div className="ccard__traits">
                    {p.traits.slice(0, 4).map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}
                  </div>
                </CardContent>
                <CardFooter className="gap-2 px-4 pt-3 pb-4">
                  <Button className="flex-1" onClick={() => openChat(p)}>Chat</Button>
                  <Button variant="outline" size="icon" onClick={() => editExisting(p)} aria-label={`Edit ${p.name}`}><PencilIcon aria-hidden="true" /></Button>
                  {saved.length > 0 && <Button variant="outline" size="icon" onClick={() => del(p.id)} aria-label={`Delete ${p.name}`}><Trash2Icon aria-hidden="true" /></Button>}
                </CardFooter>
              </Card>
            ))}
          </div>
        </section>
      )}

      {view === 'edit' && draft && (
        <section className="editor" aria-label="Character editor">
          <div className="bar">
            <Button variant="outline" onClick={() => setView('gallery')}><ArrowLeftIcon aria-hidden="true" />Back</Button>
            <h2 className="h">{draft.name ? `Editing ${draft.name}` : 'New character'}</h2>
          </div>
          <div className="editor__grid">
            <Label className="lbl">Name
              <Input value={draft.name} maxLength={60} placeholder="e.g. Vera Sable" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Label>
            <Label className="lbl">Concept / tagline
              <Input value={draft.tagline} placeholder="razor-sharp noir detective" onChange={(e) => setDraft({ ...draft, tagline: e.target.value })} />
            </Label>
            <Label className="lbl">Voice / tone
              <NativeSelect className="w-full" value={draft.voice} onChange={(e) => setDraft({ ...draft, voice: e.target.value })}>
                {VOICES.map((v) => <NativeSelectOption key={v} value={v}>{v}</NativeSelectOption>)}
              </NativeSelect>
            </Label>
            <div className="lbl">Card colour
              <div className="swatches">
                {ACCENTS.map((c) => (
                  <Button
                    key={c}
                    variant="outline"
                    size="icon-sm"
                    className={`swatch${draft.accent === c ? ' swatch--on' : ''}`}
                    style={{ background: c }}
                    onClick={() => setDraft({ ...draft, accent: c })}
                    aria-label={`Colour ${c}`}
                    aria-pressed={draft.accent === c}
                  />
                ))}
              </div>
            </div>
            <div className="lbl lbl--full">Traits
              <div className="traitrow">
                <Input value={traitInput} placeholder="add a trait, press Enter" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTrait())} onChange={(e) => setTraitInput(e.target.value)} />
                <Button variant="outline" onClick={addTrait}>Add</Button>
              </div>
              <div className="ccard__traits">
                {draft.traits.map((t) => (
                  <Button key={t} variant="secondary" size="xs" onClick={() => setDraft({ ...draft, traits: draft.traits.filter((x) => x !== t) })} aria-label={`Remove trait ${t}`}>{t}<XIcon aria-hidden="true" /></Button>
                ))}
              </div>
            </div>
            <Label className="lbl lbl--full">Opening line (greeting)
              <Textarea rows={2} value={draft.greeting} placeholder="*lights a cigarette* Sit down. Talk." onChange={(e) => setDraft({ ...draft, greeting: e.target.value })} />
            </Label>
            <Label className="lbl lbl--full">Scene / setting
              <Input value={draft.scenario} placeholder="A dim office above a jazz bar, 1947." onChange={(e) => setDraft({ ...draft, scenario: e.target.value })} />
            </Label>
          </div>
          {err && <Alert variant="destructive" className="mt-3"><AlertDescription>{err}</AlertDescription></Alert>}
          <div className="editor__foot">
            <Button size="lg" onClick={saveDraft}>Save &amp; chat</Button>
          </div>
        </section>
      )}

      {view === 'chat' && active && (
        <section className="chat" aria-label={`Chat with ${active.name}`}>
          <Card className="chat__head gap-0 py-0">
            <CardHeader className="chat__headinner">
              <Button variant="outline" size="icon" onClick={() => { stop(); setView('gallery'); }} aria-label="Back to characters"><ArrowLeftIcon aria-hidden="true" /></Button>
              <Avatar p={active} size={40} />
              <div className="chat__who">
                <b>{active.name}</b>
                <span className="muted">{active.tagline}</span>
              </div>
              <div className="chat__headbtns">
                <Button variant="outline" onClick={share}>Share</Button>
                <Button variant="outline" onClick={() => setMessages(active.greeting ? [{ role: 'assistant', content: active.greeting }] : [])}>Restart</Button>
              </div>
            </CardHeader>
          </Card>

          <div className="chat__log" ref={scrollRef}>
            {messages.map((m, i) => (
              <div key={i} className={`bubble bubble--${m.role === 'user' ? 'me' : 'them'}`}>{m.content}</div>
            ))}
            {thinking && (
              <div className="bubble bubble--them dots" role="status" aria-label={`${active.name} is typing`}><span></span><span></span><span></span></div>
            )}
            {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
          </div>

          <p className="muted">Send shares this character and conversation with external AI providers. Do not enter private or sensitive data.</p>
          <form className="chat__input" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <Textarea
              className="min-h-10 resize-none"
              rows={1}
              value={input}
              aria-label={`Message ${active.name}`}
              placeholder={`Message ${active.name}…`}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            />
            {thinking
              ? <Button type="button" variant="outline" onClick={stop}>Stop</Button>
              : <Button type="submit" disabled={!input.trim()}>Send</Button>}
          </form>
        </section>
      )}
    </div>
  );
}

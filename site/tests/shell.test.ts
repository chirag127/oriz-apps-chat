// Build-output check for the shared Oriz kit shell on all three pages (chat, muse, persona).
// Run `npm run build` first: it writes dist/, dist/muse/ and dist/persona/.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const pages = {
  chat: 'index.html',
  muse: 'muse/index.html',
  persona: 'persona/index.html',
} as const

function read(rel: string): string {
  const file = `${dist}${rel}`
  if (!existsSync(file)) throw new Error(`${file} is missing. Run "npm run build" before the tests.`)
  return readFileSync(file, 'utf8')
}

function headerOf(html: string): string {
  const m = html.match(/<header data-oriz-header[\s\S]*?<\/header>/)
  if (!m) throw new Error('kit header not found')
  return m[0]
}

function footerOf(html: string): string {
  const m = html.match(/<footer[\s\S]*?<\/footer>/)
  if (!m) throw new Error('footer not found')
  return m[0]
}

function sidebarOf(html: string): string {
  const m = html.match(/<nav aria-label="Chat apps"[\s\S]*?<\/nav>/)
  if (!m) throw new Error('kit sidebar "Chat apps" not found')
  return m[0]
}

/** All CSS files that a page links. */
function cssOf(html: string): string {
  const hrefs = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1])
  if (hrefs.length === 0) throw new Error('no stylesheet linked')
  return hrefs.map((h) => readFileSync(`${dist}${h.replace(/^\/apps\/chat\//, '')}`, 'utf8')).join('\n')
}

describe.each(Object.entries(pages))('%s page uses the kit shell', (name, rel) => {
  const html = read(rel)

  it('has the plain kit header: no pills, nav Chat, Muse, Persona', () => {
    const header = headerOf(html)
    expect(header).not.toMatch(/rounded-full/)
    expect(header).not.toMatch(/\bsticky\b/)
    for (const href of ['/apps/chat/', '/apps/chat/muse/', '/apps/chat/persona/']) {
      expect(header).toContain(`href="${href}"`)
    }
    const current = name === 'chat' ? '/apps/chat/' : `/apps/chat/${name}/`
    expect(header).toMatch(new RegExp(`href="${current}" aria-current="page"[^>]*bg-muted`))
  })

  it('has the kit sidebar with the three chat apps', () => {
    const side = sidebarOf(html)
    expect(side).toContain('Chat apps')
    for (const label of ['Chat', 'Muse', 'Persona']) expect(side).toContain(`>${label}</a>`)
  })

  it('has one kit footer under AGPL-3.0-or-later with a Cookies link and no MIT', () => {
    expect(html.match(/<footer/g)?.length).toBe(1)
    const footer = footerOf(html)
    expect(footer).toContain('AGPL-3.0-or-later')
    expect(footer).toContain('href="/legal/cookies/"')
    expect(html).not.toMatch(/\bMIT\b/)
    expect(html).not.toContain('Cookie policy')
  })

  it('has no floating left "On this page" box: any TOC sits only in the right column', () => {
    const all = html.match(/aria-label="On this page"/g)?.length ?? 0
    const aside = html.match(/<aside aria-label="Page tools"[\s\S]*?<\/aside>/)?.[0] ?? ''
    const inAside = aside.match(/aria-label="On this page"/g)?.length ?? 0
    expect(inAside).toBe(all)
    if (name !== 'chat') expect(inAside).toBe(1)
  })

  it('ships CSS for the kit buttons and native select (shell.css is imported)', () => {
    const css = cssOf(html)
    // Native select: no doubled arrow needs appearance:none. Buttons: the h-9 height and the ghost hover.
    expect(css).toMatch(/\.appearance-none\{[^}]*appearance:none/)
    expect(css).toMatch(/\.h-9\{/)
    expect(css).toMatch(/\.bg-clip-padding\{/)
  })
})

describe('chat page', () => {
  it('has no pill suggestion chips', () => {
    const js = readdirSync(`${dist}_astro`)
      .filter((f) => f.startsWith('ChatApp') && f.endsWith('.js'))
      .map((f) => readFileSync(`${dist}_astro/${f}`, 'utf8'))
      .join('\n')
    expect(js).toContain('Start a conversation')
    expect(js).not.toContain('rounded-full')
  })
})

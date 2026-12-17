// Builds the sibling apps (muse, persona) into site/dist/<app>/ after the chat build.
// Each app sets outDir '../site/dist/<app>' and base '/apps/chat/<app>' in its own astro config.
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
for (const app of ['muse', 'persona']) {
  const cwd = fileURLToPath(new URL(`../../${app}/`, import.meta.url))
  const run = (args) => {
    const r = spawnSync(npm, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' })
    if (r.status !== 0) throw new Error(`${app}: npm ${args.join(' ')} failed (${r.status})`)
  }
  if (!existsSync(new URL(`../../${app}/node_modules/`, import.meta.url))) run(['install', '--no-audit', '--no-fund'])
  run(['run', 'build'])
}

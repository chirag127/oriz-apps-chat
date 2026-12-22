---
okf_version: "0.3"
title: "oriz-apps-chat knowledge"
description: "Repository scope, commands, and navigation for oriz-apps-chat within the ORIZ site family."
license: AGPL-3.0-or-later
---

# oriz-apps-chat knowledge

Free client-side AI chat — multi-turn, model picker, markdown, IndexedDB history, presets, export. No signup, runs in your browser.

## Scope and ownership

- Checkout: `subs/oriz-apps/subs/oriz-apps-chat` inside `oriz-site`.
- This repository owns its local source, commands, architecture, decisions, and review lessons. Family policy and routing belong to the [ORIZ umbrella](../../../../../okf/index.md).
- This checkout has no checked-out child repositories declared in its root `.gitmodules`.
- Parent bundle: [oriz-apps](../../../okf/index.md).

## Commands

Commands below are taken from the checked-out package manifests. Run them in the listed directory; deploy and publishing commands are not implied by a build.

### `site`

Source: [site/package.json](../site/package.json).

`pnpm install` installs this package.

| Command | Script |
| --- | --- |
| `pnpm run dev` | `astro dev` |
| `pnpm run build` | `astro build && node scripts/build-apps.mjs` |
| `pnpm run preview` | `astro preview` |
| `pnpm run check` | `astro check` |
| `pnpm run test` | `vitest run` |
| `pnpm run deploy` | `astro build && wrangler pages deploy dist --project-name oriz-chat --branch main --commit-dirty=true` |

## Local sources

- [README.md](../README.md)

Package scripts and `.gitmodules` describe this checkout. Older README names and URLs may describe a retired deployment; use the umbrella route table before deploying.

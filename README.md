# Note Taking (Tauri + Svelte)

Starter desktop app built with Tauri (desktop container) + SvelteKit (frontend) featuring:

- Workspace folder picker (native dialog)
- Persistent settings with `@tauri-apps/plugin-store` (last workspace path)
- Markdown file explorer sidebar (`.md` files in workspace)
- CodeMirror 6 editor with Vim keybindings
- Markdown preview that updates when the editor exits insert mode (typically `Esc`)
- Read/save files via Tauri filesystem APIs (`@tauri-apps/plugin-fs`)
- Live preview toggle
- Preview scroll follows editor cursor (normal mode)
- Code blocks include a Copy button
- Explorer shortcuts: `Leader`+`E` toggles, `a` creates file/folder

## Requirements

- Node.js 18+
- Rust toolchain (stable)
- Platform-specific Tauri prerequisites: https://tauri.app/start/prerequisites/

## Dev

```sh
pnpm install
pnpm tauri:dev
```

The app will:

1. Prompt you to select a workspace folder (or restore the last one).
2. List `.md` files from that folder.
3. Let you edit and save with `Ctrl/Cmd+S`.

## Build

```sh
pnpm tauri:build
```

## Notes

- Tauri plugin permissions live in `src-tauri/capabilities/default.json`.
- If you see an error about `esbuild` not being built, run `pnpm approve-builds` and allow `esbuild`, then retry.

## Recommended IDE Setup

[VS Code](https://code.visualstudio.com/) + [Svelte](https://marketplace.visualstudio.com/items?itemName=svelte.svelte-vscode) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).

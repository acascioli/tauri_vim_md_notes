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
- Theme toggle (light/dark) persisted
- Pane focus shortcuts: `Ctrl+←/→` (and `Ctrl+H/L`)
- Preview code blocks get syntax highlighting
- Explorer keyboard nav: arrows or `h/j/k/l` (right expands/opens, left collapses)
- macOS window shortcuts (fullscreen + center) with global shortcut fallback
- “Study Visual Mode” toggle (Vim visual selection highlight)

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

## Features in this repo

### 1) macOS Window Shortcuts (fullscreen + center)

Shortcuts:

- `Ctrl+Cmd+F`: toggle fullscreen (macOS-native convention).
- `Cmd+Shift+C`: center the window (custom; macOS has no universal built-in center shortcut).
- Fallbacks (if the above are reserved): `Alt+Cmd+F` fullscreen, `Alt+Cmd+C` center.

Implementation:

- `src-tauri/src/lib.rs` registers the menu accelerator for “Center Window” and enables the global-shortcut plugin backend.
- `src-tauri/capabilities/default.json` grants `global-shortcut:default`.
- `src/routes/+layout.svelte` registers the shortcuts via `@tauri-apps/plugin-global-shortcut`, with a webview keydown fallback so they work even if menu shortcuts are disabled.

### 2) Explorer → Editor → Preview sync

State lives in Svelte stores and flows through one function:

- Explorer calls `openFile(path)` from `src/stores.js`.
- `openFile` reads the file with Tauri FS (`readTextFile`) and updates:
  - `currentFilePath` (selected file)
  - `editorContent` (editor buffer)
  - `previewSource` (preview source)
- `src/components/Editor.svelte` subscribes to `currentFilePath` and resets CodeMirror state so the editor reliably re-renders on file switches.
- `src/components/Preview.svelte` renders `previewSource` via a derived `previewHtml` store.

### 3) Vim-style “Study Visual Mode” highlight

- Enter Vim visual mode (selection) via `v` (or `Cmd+Shift+V`).
- While selecting, press `Cmd/Ctrl+U` to commit a persistent underline by wrapping the selection in `^^...^^`.
- The Preview renders `^^underlined^^` text with a red underline (see `src/stores.js` for the markdown-it rule).

## Recommended IDE Setup

[VS Code](https://code.visualstudio.com/) + [Svelte](https://marketplace.visualstudio.com/items?itemName=svelte.svelte-vscode) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer).

<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { get } from "svelte/store";

  import { Compartment, EditorState } from "@codemirror/state";
  import { drawSelection, EditorView, keymap } from "@codemirror/view";
  import { defaultKeymap, history, historyKeymap, redo, undo } from "@codemirror/commands";
  import { markdown } from "@codemirror/lang-markdown";
  import { languages } from "@codemirror/language-data";
  import { oneDark } from "@codemirror/theme-one-dark";
  import { Vim, getCM, vim } from "@replit/codemirror-vim";

  import {
    currentFilePath,
    currentFileLabel,
    cursorLine,
    chooseWorkspace,
    editorContent,
    livePreview,
    previewSource,
    saveFeedback,
    saveCurrentFile,
    saveAsCurrentFile,
    sidebarOpen,
    toggleSidebar,
    theme,
    vimMode as vimModeStore,
  } from "../stores.js";

  let container: HTMLDivElement;
  let view: EditorView | undefined;

  const themeCompartment = new Compartment();

  let isApplyingExternalChange = false;
  let vimMode = "unknown";
  let cmApi: any | null = null;

  function isInsertModeNow() {
    if (vimMode === "insert") return true;
    if (!view) return false;
    const cm = cmApi ?? getCM(view);
    const state = cm?.state?.vim;
    if (!state) return false;
    if (state.insertMode === true) return true;
    if (typeof state.mode === "string" && state.mode.toLowerCase() === "insert") return true;
    return false;
  }

  // codemirror-vim uses global keymaps; configure once per bundle load.
  let didConfigureVim = false;
  function configureVimMappingsOnce() {
    if (didConfigureVim) return;
    didConfigureVim = true;

    // Remove the vim plugin's default <Space> mapping (it has no context).
    Vim.unmap("<Space>", undefined as unknown as string);
    // Leader mappings (only in normal mode).
    Vim.map("<Space>e", ":Explorer<CR>", "normal");
    Vim.map("<Space>w", ":Workspace<CR>", "normal");

    // UX helpers for “study mode” and muscle memory:
    // - Some people expect `U` to behave like undo.
    // - `Ctrl-r` is often intercepted by the webview (reload) unless we preventDefault in a keymap.
    Vim.map("U", "u", "normal");
  }

  function updatePreviewFromEditor() {
    if (!view) return;
    previewSource.set(view.state.doc.toString());
  }

  function setVimMode(nextMode: unknown) {
    if (typeof nextMode !== "string" || nextMode.length === 0) return;
    vimMode = nextMode;
    vimModeStore.set(nextMode);
  }

  function underlineSelection() {
    if (!view) return false;
    const sel = view.state.selection.main;
    const from = Math.min(sel.from, sel.to);
    const to = Math.max(sel.from, sel.to);
    if (from === to) return false;

    // Wrap selection in `^^...^^` so the Preview renders a persistent underline.
    // Insert end marker first so the start position stays stable.
    view.dispatch({
      changes: [
        { from: to, insert: "^^" },
        { from, insert: "^^" },
      ],
      selection: { anchor: from + 2, head: to + 2 },
    });

    // Exit Vim visual mode after committing the underline.
    const cm = cmApi ?? getCM(view);
    if (cm) {
      try {
        Vim.handleKey(cm, "<Esc>", "keyboard");
      } catch {
        // ignore
      }
    }

    return true;
  }

  function focusExplorer() {
    document
      .querySelector<HTMLElement>('[aria-label="Workspace file explorer tree"]')
      ?.focus();
  }

  function focusExplorerSoon(attempt = 0) {
    const el = document.querySelector<HTMLElement>('[aria-label="Workspace file explorer tree"]');
    if (el) {
      el.focus();
      return;
    }
    if (attempt < 12) requestAnimationFrame(() => focusExplorerSoon(attempt + 1));
  }

  function focusPreview() {
    (
      document.querySelector<HTMLElement>('[aria-label="Markdown preview content"]') ??
      document.querySelector<HTMLElement>('[aria-label="Markdown preview"]')
    )?.focus();
  }

  function lightEditorTheme() {
    return EditorView.theme(
      {
        "&": {
          backgroundColor: "var(--panel2)",
          color: "var(--text)",
        },
        ".cm-content": {
          caretColor: "var(--text)",
        },
        ".cm-gutters": {
          backgroundColor: "var(--panel2)",
          color: "var(--muted2)",
          borderRight: "1px solid var(--border)",
        },
        ".cm-activeLineGutter": {
          backgroundColor: "var(--btn-bg)",
        },
        ".cm-selectionBackground": {
          backgroundColor: "var(--selected-bg)",
        },
        "&.cm-focused .cm-selectionBackground": {
          backgroundColor: "var(--selected-bg)",
        },
      },
      { dark: false }
    );
  }

  function editorThemeExtension(nextTheme: "light" | "dark") {
    if (nextTheme === "dark") return oneDark;
    return lightEditorTheme();
  }

  function createEditorState(doc: string, initialTheme: "light" | "dark") {
    return EditorState.create({
      doc,
      extensions: [
        themeCompartment.of(editorThemeExtension(initialTheme)),
        markdown({ codeLanguages: languages }),
        drawSelection(),
        EditorView.lineWrapping,
        history(),
        vim(),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            const line = update.state.doc.lineAt(update.state.selection.main.head).number;
            cursorLine.set(line);
          }

          if (update.docChanged) {
            if (isApplyingExternalChange) return;
            const text = update.state.doc.toString();
            editorContent.set(text);
            if (get(livePreview)) {
              previewSource.set(text);
            }
          }
        }),
        keymap.of([
          // Vim undo/redo (normal mode): align with NeoVim muscle memory.
          {
            key: "u",
            run: () => {
              if (!view) return false;
              if (isInsertModeNow()) return false;
              const cm = cmApi ?? getCM(view);
              if (!cm) return false;
              try {
                const handled = Vim.handleKey(cm, "u", "keyboard");
                if (handled) return true;
              } catch {
                // ignore
              }
              return undo(view);
            },
          },
          // Commit a persistent Study underline: wraps selection in `^^...^^`.
          {
            key: "Mod-u",
            run: () => underlineSelection(),
          },
          // Toggle Study Visual Mode (Cmd+Shift+V / Ctrl+Shift+V).
          // We intentionally avoid using plain `v` here since Vim already uses it.
          {
            key: "Mod-Shift-v",
            run: () => {
              if (!view) return false;
              const cm = cmApi ?? getCM(view);
              if (!cm) return false;
              try {
                Vim.exitInsertMode(cm);
              } catch {
                // ignore
              }
              Vim.handleKey(cm, "v", "keyboard");
              return true;
            },
          },
          // Vim normal-mode correctness:
          // In many web editors, Enter can fall through to CodeMirror's default binding (insert newline),
          // which is surprising in Vim normal/visual mode. Force it to behave like a motion.
          {
            key: "Enter",
            run: () => {
              if (!view) return false;
              if (isInsertModeNow()) return false;
              const cm = cmApi ?? getCM(view);
              if (!cm) return false;
              Vim.handleKey(cm, "j", "keyboard");
              return true;
            },
          },
          // Redo (Vim): Ctrl-r. Capture it so the webview doesn't treat it as “reload”.
          {
            key: "Ctrl-r",
            run: () => {
              if (!view) return false;
              const cm = cmApi ?? getCM(view);
              if (!cm) return false;
              const insert = isInsertModeNow();
              try {
                const handled = Vim.handleKey(cm, "<C-r>", "keyboard");
                if (handled) return true;
              } catch {
                // Fallback to CodeMirror redo if the Vim API doesn't handle it.
                if (!insert) return redo(view);
                // In insert mode, never allow Ctrl-r to bubble to the webview (reload).
                return true;
              }
              // If Vim doesn't bind Ctrl-r, still redo in normal mode and block reload in insert mode.
              if (!insert) return redo(view);
              return true;
            },
          },
          {
            key: "Mod-s",
            run: () => {
              void saveCurrentFile();
              return true;
            },
          },
          {
            key: "Mod-Shift-s",
            run: () => {
              void saveAsCurrentFile();
              return true;
            },
          },
          {
            key: "Mod-o",
            run: () => {
              void chooseWorkspace();
              return true;
            },
          },
          {
            key: "Ctrl-ArrowLeft",
            run: () => {
              focusExplorer();
              return true;
            },
          },
          {
            key: "Ctrl-ArrowRight",
            run: () => {
              focusPreview();
              return true;
            },
          },
          {
            key: "Ctrl-ArrowUp",
            run: () => {
              focusExplorer();
              return true;
            },
          },
          {
            key: "Ctrl-ArrowDown",
            run: () => {
              focusPreview();
              return true;
            },
          },
          {
            key: "Ctrl-h",
            run: () => {
              focusExplorer();
              return true;
            },
          },
          {
            key: "Ctrl-l",
            run: () => {
              focusPreview();
              return true;
            },
          },
          {
            key: "Ctrl-k",
            run: () => {
              focusExplorer();
              return true;
            },
          },
          {
            key: "Ctrl-j",
            run: () => {
              focusPreview();
              return true;
            },
          },
          ...defaultKeymap,
          ...historyKeymap,
        ]),
      ],
    });
  }

  onMount(() => {
    configureVimMappingsOnce();

    const initialDoc = get(editorContent);
    setVimMode("normal");

    const initialTheme = get(theme);

    view = new EditorView({
      state: createEditorState(initialDoc, initialTheme),
      parent: container,
    });
    cursorLine.set(view.state.doc.lineAt(view.state.selection.main.head).number);

    function attachVim(cm: any) {
      cmApi = cm;
      Vim.defineEx("Explorer", "Ex", () => {
        toggleSidebar();
        if (get(sidebarOpen)) focusExplorerSoon();
      });
      Vim.defineEx("Workspace", "Ws", () => {
        void chooseWorkspace();
      });

      const onVimModeChange = (e: any) => {
        const nextMode = typeof e?.mode === "string" ? e.mode : "normal";
        setVimMode(nextMode);
        if (nextMode === "normal" && !get(livePreview)) {
          updatePreviewFromEditor();
        }
      };

      // Use the vim plugin's internal event system (not DOM events).
      cm?.on?.("vim-mode-change", onVimModeChange);
      // Sync immediately so insert/normal checks work even if the mode changed before we attached.
      try {
        const state = cm?.state?.vim;
        const nextMode =
          typeof state?.mode === "string"
            ? state.mode
            : state?.insertMode
              ? "insert"
              : "normal";
        setVimMode(nextMode);
      } catch {
        // ignore
      }

      onDestroy(() => {
        // `cm.off` is not typed, but exists on the emulated CM5 API.
        cm?.off?.("vim-mode-change", onVimModeChange);
      });
    }

    function ensureVimApiReady(attempt = 0) {
      if (!view) return;
      const cm = getCM(view);
      if (!cm) {
        if (attempt < 8) requestAnimationFrame(() => ensureVimApiReady(attempt + 1));
        return;
      }
      attachVim(cm);
    }

    ensureVimApiReady();

    const unsubscribe = editorContent.subscribe((value) => {
      if (!view) return;
      const current = view.state.doc.toString();
      if (value === current) return;

      isApplyingExternalChange = true;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value ?? "" },
        selection: { anchor: 0 },
        effects: EditorView.scrollIntoView(0, { y: "start" }),
      });
      view.focus();
      isApplyingExternalChange = false;
    });

    const unsubscribeFilePath = currentFilePath.subscribe(() => {
      if (!view) return;
      // Switching files is best handled by resetting the editor state so plugins (vim) stay consistent.
      const nextDoc = get(editorContent);
      const nextTheme = get(theme);
      isApplyingExternalChange = true;
      view.setState(createEditorState(nextDoc ?? "", nextTheme));
      // Reset any study visual selection when switching files.
      cmApi = null;
      view.dispatch({
        selection: { anchor: 0 },
        effects: EditorView.scrollIntoView(0, { y: "start" }),
      });
      view.focus();
      isApplyingExternalChange = false;
      cursorLine.set(1);
      ensureVimApiReady();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      queueMicrotask(() => {
        setVimMode("normal");
        updatePreviewFromEditor();
      });
    };

    // Fallback: pressing Escape is the common way to exit insert mode.
    view.dom.addEventListener("keydown", onKeyDown, true);

    onDestroy(() => {
      unsubscribe();
      unsubscribeFilePath();
      view?.dom.removeEventListener("keydown", onKeyDown, true);
      view?.destroy();
      view = undefined;
    });

    const unsubscribeTheme = theme.subscribe((t) => {
      if (!view) return;
      view.dispatch({
        effects: themeCompartment.reconfigure(editorThemeExtension(t)),
      });
    });

    onDestroy(() => unsubscribeTheme());
  });
</script>

<div class="editor">
  <div class="editor-header">
    <div class="file" title={$currentFilePath ?? ""}>
      {#if $currentFileLabel}
        <span class="fileLabel">{$currentFileLabel}</span>
      {:else}
        No file open
      {/if}
    </div>
    <div class="hint">
      Vim: {vimMode} · Save: Ctrl/Cmd+S · Save As: Ctrl/Cmd+Shift+S ·
      {#if $livePreview}
        Live preview
      {:else}
        Preview updates on Esc
      {/if}
    </div>
  </div>

  <div class="subheader">
    <div class="save">
      {#if $saveFeedback.state === "saving"}
        <span class="dot saving"></span> Saving…
      {:else if $saveFeedback.state === "saved"}
        <span class="dot saved"></span> Saved
      {:else if $saveFeedback.state === "error"}
        <span class="dot error"></span> {$saveFeedback.message}
      {:else}
        <span class="dot idle"></span> Ready
      {/if}
    </div>
	    <div class="nav">
	      <span class="help">Select (v / Cmd+Shift+V) · Undo (u) · Redo (Ctrl-r) · `Cmd/Ctrl+U` underlines · `Esc` exits</span>
	      <span class="sep">·</span>
	      <span>Focus: Ctrl+←/→ (or Ctrl+H/L)</span>
	    </div>
	  </div>

  <div class="cm" bind:this={container}></div>
</div>

<style>
  .editor {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--panel2);
  }

  .editor-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
    color: var(--text);
  }

  .file {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    opacity: 0.92;
  }

  .fileLabel {
    font-weight: 650;
  }

  .hint {
    font-size: 12px;
    color: var(--muted2);
    white-space: nowrap;
  }

	  .subheader {
	    display: flex;
	    justify-content: space-between;
	    gap: 12px;
	    padding: 8px 12px;
	    border-bottom: 1px solid var(--border);
	    font-size: 12px;
	    color: var(--muted);
	  }

	  .save {
	    display: flex;
	    align-items: center;
	    gap: 8px;
	    min-width: 0;
	    flex: 0 0 auto;
	  }

	  .nav {
	    white-space: nowrap;
	    color: var(--muted2);
	    display: flex;
	    align-items: center;
	    gap: 8px;
	    min-width: 0;
	    flex: 1 1 auto;
	    justify-content: flex-end;
	  }

	  .sep {
	    opacity: 0.6;
	  }

	  .help {
	    color: var(--muted2);
	    overflow: hidden;
	    text-overflow: ellipsis;
	  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    display: inline-block;
    background: var(--muted2);
  }

  .dot.saving {
    background: #d29922;
  }
  .dot.saved {
    background: var(--primary);
  }
  .dot.error {
    background: #da3633;
  }

  .cm {
    flex: 1;
    min-height: 0;
  }

  :global(.cm-editor) {
    height: 100%;
    font-size: 13px;
  }
</style>

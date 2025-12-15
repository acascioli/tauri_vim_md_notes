<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { get } from "svelte/store";

  import { EditorState } from "@codemirror/state";
  import { EditorView, keymap } from "@codemirror/view";
  import { defaultKeymap } from "@codemirror/commands";
  import { markdown } from "@codemirror/lang-markdown";
  import { oneDark } from "@codemirror/theme-one-dark";
  import { vim } from "@replit/codemirror-vim";

  import {
    currentFilePath,
    cursorLine,
    editorContent,
    livePreview,
    previewSource,
    saveCurrentFile,
    saveAsCurrentFile,
    vimMode as vimModeStore,
  } from "../stores.js";

  let container: HTMLDivElement;
  let view: EditorView | undefined;

  let isApplyingExternalChange = false;
  let vimMode = "unknown";

  function updatePreviewFromEditor() {
    if (!view) return;
    previewSource.set(view.state.doc.toString());
  }

  function setVimMode(nextMode: unknown) {
    if (typeof nextMode !== "string" || nextMode.length === 0) return;
    vimMode = nextMode;
    vimModeStore.set(nextMode);
  }

  onMount(() => {
    const initialDoc = get(editorContent);
    vimModeStore.set("normal");

    const state = EditorState.create({
      doc: initialDoc,
      extensions: [
        oneDark,
        markdown(),
        EditorView.lineWrapping,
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
          ...defaultKeymap,
        ]),
        vim(),
      ],
    });

    view = new EditorView({ state, parent: container });
    cursorLine.set(view.state.doc.lineAt(view.state.selection.main.head).number);

    const unsubscribe = editorContent.subscribe((value) => {
      if (!view) return;
      const current = view.state.doc.toString();
      if (value === current) return;

      isApplyingExternalChange = true;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: value ?? "" },
      });
      isApplyingExternalChange = false;
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      queueMicrotask(() => {
        setVimMode("normal");
        updatePreviewFromEditor();
      });
    };

    const onVimModeChange = (event: Event) => {
      const detail =
        (event as CustomEvent<{ mode?: string; to?: string; name?: string }>).detail ??
        {};
      const nextMode = detail.mode ?? detail.to ?? detail.name;
      setVimMode(nextMode);

      // If live preview is off, update when leaving insert mode.
      if (nextMode === "normal" && !get(livePreview)) {
        updatePreviewFromEditor();
      }
    };

    // @replit/codemirror-vim emits `vim-mode-change` on the editor DOM.
    view.dom.addEventListener("vim-mode-change", onVimModeChange as EventListener);
    // Fallback: pressing Escape is the common way to exit insert mode.
    view.dom.addEventListener("keydown", onKeyDown, true);

    onDestroy(() => {
      unsubscribe();
      view?.dom.removeEventListener("vim-mode-change", onVimModeChange as EventListener);
      view?.dom.removeEventListener("keydown", onKeyDown, true);
      view?.destroy();
      view = undefined;
    });
  });
</script>

<div class="editor">
  <div class="editor-header">
    <div class="file" title={$currentFilePath ?? ""}>
      {#if $currentFilePath}
        {$currentFilePath}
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

  <div class="cm" bind:this={container}></div>
</div>

<style>
  .editor {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: #0b0f14;
  }

  .editor-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    color: #e6edf3;
  }

  .file {
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    opacity: 0.92;
  }

  .hint {
    font-size: 12px;
    color: rgba(230, 237, 243, 0.7);
    white-space: nowrap;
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

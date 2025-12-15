<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";

  import Editor from "../components/Editor.svelte";
  import FileTree from "../components/FileTree.svelte";
  import Preview from "../components/Preview.svelte";

  import {
    chooseWorkspace,
    currentFilePath,
    isBusy,
    livePreview,
    refreshFileTree,
    restoreLastWorkspace,
    saveCurrentFile,
    saveAsCurrentFile,
    sidebarOpen,
    statusMessage,
    toggleSidebar,
    vimMode,
    workspacePath,
  } from "../stores.js";

  onMount(() => {
    void restoreLastWorkspace();

    let leaderArmed = false;
    let leaderTimer: number | undefined;

    const onKeyDown = async (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      // Don't interfere with normal typing in insert mode.
      if ($vimMode === "insert") return;

      if (event.key === " ") {
        leaderArmed = true;
        if (leaderTimer) window.clearTimeout(leaderTimer);
        leaderTimer = window.setTimeout(() => {
          leaderArmed = false;
        }, 900);
        event.preventDefault();
        return;
      }

      if (leaderArmed && event.key.toLowerCase() === "e") {
        leaderArmed = false;
        event.preventDefault();
        toggleSidebar();
        await tick();
        if ($sidebarOpen) {
          document
            .querySelector<HTMLElement>('[aria-label="Workspace file explorer tree"]')
            ?.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    onDestroy(() => window.removeEventListener("keydown", onKeyDown, true));
  });
</script>

<main class="app">
  <header class="topbar" data-tauri-drag-region>
    <div class="left" data-tauri-drag-region>
      <div class="brand" data-tauri-drag-region>Note Taking</div>
      <div class="meta" data-tauri-drag-region>
        {#if $workspacePath}
          <span class="pill" title={$workspacePath}>{$workspacePath}</span>
        {:else}
          <span class="pill dim">No workspace</span>
        {/if}
        {#if $currentFilePath}
          <span class="pill" title={$currentFilePath}>File open</span>
        {/if}
      </div>
    </div>

    <div class="actions">
      <button class="ghost" on:click={() => chooseWorkspace()} disabled={$isBusy}>
        Open workspace…
      </button>
      <button
        class="ghost"
        on:click={() => refreshFileTree()}
        disabled={!$workspacePath || $isBusy}
      >
        Refresh
      </button>
      <button
        class="ghost"
        on:click={() => livePreview.update((v) => !v)}
        disabled={$isBusy}
        title="Toggle live preview"
      >
        {$livePreview ? "Live preview: on" : "Live preview: off"}
      </button>
      <button
        class="primary"
        on:click={() => saveCurrentFile()}
        disabled={$isBusy}
      >
        Save
      </button>
      <button class="ghost" on:click={() => saveAsCurrentFile()} disabled={$isBusy}>
        Save As…
      </button>
    </div>
  </header>

  <div class="body" class:sidebarClosed={!$sidebarOpen}>
    {#if $sidebarOpen}
      <FileTree />
    {/if}

    <div class="main">
      {#if !$workspacePath}
        <div class="welcome">
          <h1>Pick a workspace folder</h1>
          <p>
            The sidebar lists Markdown files (<code>.md</code>) from your chosen folder.
          </p>
          <p>
            The editor uses CodeMirror 6 with Vim keybindings. The preview updates when you exit insert
            mode (typically <code>Esc</code>) or continuously when live preview is enabled.
          </p>
          <button class="primary big" on:click={() => chooseWorkspace()}>
            Select workspace…
          </button>
        </div>
      {:else}
        <div class="panes">
          <Editor />
          <Preview />
        </div>
      {/if}
    </div>
  </div>

  <footer class="status">
    <div class="message" title={$statusMessage}>{$statusMessage}</div>
    <div class="right">Leader+E toggles explorer · In explorer: a = add</div>
  </footer>
</main>

<style>
  :global(body) {
    margin: 0;
    background: #0b0f14;
  }

  .app {
    height: 100vh;
    display: grid;
    grid-template-rows: auto 1fr auto;
    color: #e6edf3;
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica,
      Arial, "Apple Color Emoji", "Segoe UI Emoji";
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    background: #0f1218;
  }

  .left {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .brand {
    font-weight: 650;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .meta {
    display: flex;
    gap: 8px;
    min-width: 0;
    overflow: hidden;
  }

  .pill {
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.04);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 40vw;
  }

  .pill.dim {
    opacity: 0.65;
  }

  .actions {
    display: flex;
    gap: 8px;
  }

  button {
    border: 0;
    border-radius: 10px;
    padding: 8px 12px;
    font-size: 13px;
    cursor: pointer;
    color: #e6edf3;
    background: rgba(255, 255, 255, 0.07);
  }

  button.ghost:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.1);
  }

  button.primary {
    background: #238636;
  }

  button.primary:hover:not(:disabled) {
    background: #2ea043;
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  button.big {
    padding: 12px 16px;
    font-size: 14px;
  }

  .body {
    display: grid;
    grid-template-columns: 280px 1fr;
    min-height: 0;
  }

  .body.sidebarClosed {
    grid-template-columns: 0 1fr;
  }

  .main {
    min-width: 0;
    min-height: 0;
  }

  .panes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    height: 100%;
    min-height: 0;
    min-width: 0;
  }

  .welcome {
    max-width: 680px;
    margin: 60px auto;
    padding: 0 18px;
  }

  .welcome h1 {
    margin: 0 0 12px;
    font-size: 22px;
  }

  .welcome p {
    margin: 10px 0;
    color: rgba(230, 237, 243, 0.78);
    line-height: 1.5;
  }

  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono",
      "Courier New", monospace;
    font-size: 0.95em;
  }

  .status {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 12px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    background: #0f1218;
    font-size: 12px;
    color: rgba(230, 237, 243, 0.75);
  }

  .message {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    flex: 1;
  }

  .right {
    white-space: nowrap;
  }

  @media (max-width: 980px) {
    .body {
      grid-template-columns: 240px 1fr;
    }
    .panes {
      grid-template-columns: 1fr;
    }
  }
</style>

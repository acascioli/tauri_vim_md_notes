<script lang="ts">
  import { onMount } from "svelte";

  import Editor from "../components/Editor.svelte";
  import FileTree from "../components/FileTree.svelte";
  import Preview from "../components/Preview.svelte";

  import {
    chooseWorkspace,
    currentFilePath,
    currentFileLabel,
    currentFileName,
    isBusy,
    isDirty,
    livePreview,
    refreshFileTree,
    restoreLastWorkspace,
    saveCurrentFile,
    saveAsCurrentFile,
    sidebarOpen,
    toggleTheme,
    themeMode,
    statusMessage,
    workspacePath,
  } from "../stores.js";

  onMount(() => {
    void restoreLastWorkspace();
  });
</script>

<main class="app">
  <header class="topbar">
    <div class="left" data-tauri-drag-region>
      <div class="brand" data-tauri-drag-region>Note Taking</div>
      <div class="meta" data-tauri-drag-region>
        {#if $workspacePath}
          <span class="pill" title={$workspacePath}>{$workspacePath}</span>
        {:else}
          <span class="pill dim">No workspace</span>
        {/if}
        {#if $currentFilePath}
          <span class="pill" title={$currentFilePath}>
            {$currentFileName ?? "File open"}{#if $isDirty} *{/if}
          </span>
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
      <button class="ghost" on:click={() => toggleTheme()} disabled={$isBusy} title="Toggle theme">
        Theme: {$themeMode === "system" ? "System" : $themeMode === "dark" ? "Dark" : "Light"}
      </button>
      <button
        class="primary"
        on:click={() => saveCurrentFile()}
        disabled={$isBusy}
      >
        Save{#if $isDirty}*{/if}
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
          {#key $currentFilePath}
            <Editor />
          {/key}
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
    background: var(--bg);
  }

  .app {
    height: 100vh;
    display: grid;
    grid-template-rows: auto 1fr auto;
    color: var(--text);
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica,
      Arial, "Apple Color Emoji", "Segoe UI Emoji";
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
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
    border: 1px solid var(--pill-border);
    background: var(--pill-bg);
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
    color: var(--text);
    background: var(--btn-bg);
  }

  button.ghost:hover:not(:disabled) {
    background: var(--btn-bg-hover);
  }

  button.primary {
    background: var(--primary);
    color: #fff;
  }

  button.primary:hover:not(:disabled) {
    background: var(--primary-hover);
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
    grid-column: 2;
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
    color: var(--muted);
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
    border-top: 1px solid var(--border);
    background: var(--panel);
    font-size: 12px;
    color: var(--muted);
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

<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";

  import FileTreeNode from "./FileTreeNode.svelte";
  import {
    createInWorkspace,
    fileTree,
    openFile,
    selectedPath,
    sidebarCommand,
    selectNode,
    statusMessage,
    workspacePath,
  } from "../stores.js";

  let rootEl: HTMLElement;
  let createInputEl: HTMLInputElement;

  let expandedDirs = new Set<string>();
  let isCreating = false;
  let createValue = "";

  function toggleExpanded(path: string) {
    const next = new Set(expandedDirs);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    expandedDirs = next;
  }

  async function activateNode(node: any) {
    if (!node) return;
    await selectNode(node);

    if (node.type === "dir") {
      toggleExpanded(node.path);
      return;
    }
    await openFile(node.path);
  }

  async function beginCreate() {
    if (!$workspacePath) return;
    isCreating = true;
    createValue = "";
    await tick();
    createInputEl?.focus();
    statusMessage.set('Create: type "notes/" for folder, or "notes/today.md" for file.');
  }

  async function submitCreate() {
    const value = createValue.trim();
    if (!value) {
      isCreating = false;
      return;
    }
    isCreating = false;
    await createInWorkspace(value);
  }

  function onSidebarKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return;

    if (isCreating) {
      if (event.key === "Escape") {
        event.preventDefault();
        isCreating = false;
      }
      return;
    }

    if (event.key === "a" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      void beginCreate();
    }
  }

  onMount(() => {
    const unsubscribe = sidebarCommand.subscribe((cmd) => {
      if (!cmd) return;
      if (cmd.type === "create") void beginCreate();
      sidebarCommand.set(null);
    });

    onDestroy(() => unsubscribe());
  });

  $: if ($fileTree?.path) {
    // Ensure the workspace root is always expanded.
    if (!expandedDirs.has($fileTree.path)) {
      expandedDirs = new Set([...expandedDirs, $fileTree.path]);
    }
  }
</script>

<aside class="sidebar" aria-label="Workspace file explorer">
  <div
    class="focus"
    bind:this={rootEl}
    tabindex="0"
    role="tree"
    on:keydown={onSidebarKeydown}
    aria-label="Workspace file explorer tree"
  >
  <div class="sidebar-header">
    <div class="title">Explorer</div>
    <div class="path" title={$workspacePath ?? ""}>
      {#if $workspacePath}
        {$workspacePath}
      {:else}
        No folder selected
      {/if}
    </div>
  </div>

  {#if !$workspacePath}
    <div class="empty">
      Pick a folder to begin. Only Markdown files (<code>.md</code>) are shown.
    </div>
  {:else}
    <div class="toolbar">
      <button type="button" class="ghost" on:click={() => beginCreate()}>Add (a)</button>
    </div>

    {#if isCreating}
      <div class="create">
        <input
          bind:this={createInputEl}
          bind:value={createValue}
          placeholder='New file/folder (e.g. "notes/today" or "notes/")'
          on:keydown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submitCreate();
            } else if (e.key === "Escape") {
              e.preventDefault();
              isCreating = false;
            }
          }}
        />
        <button type="button" class="primary" on:click={() => submitCreate()}>Create</button>
      </div>
    {/if}

    {#if $fileTree}
      <ul class="tree">
        <FileTreeNode
          node={$fileTree}
          depth={0}
          expandedDirs={expandedDirs}
          selectedPath={$selectedPath}
          onActivate={activateNode}
          onToggleDir={(node: any) => toggleExpanded(node.path)}
        />
      </ul>
    {:else}
      <div class="empty">Failed to load workspace.</div>
    {/if}
  {/if}
  </div>
</aside>

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    border-right: 1px solid rgba(255, 255, 255, 0.08);
    background: #0f1218;
    color: #e6edf3;
    overflow: hidden;
    outline: none;
  }

  .focus:focus {
    outline: 2px solid rgba(56, 139, 253, 0.35);
    outline-offset: -2px;
  }

  .focus {
    display: flex;
    flex-direction: column;
    height: 100%;
    outline: none;
  }

  .sidebar-header {
    padding: 12px 12px 10px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  .title {
    font-size: 12px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    opacity: 0.7;
    margin-bottom: 8px;
  }

  .path {
    font-size: 12px;
    opacity: 0.9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .toolbar {
    padding: 8px 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    gap: 8px;
  }

  .create {
    padding: 10px 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 8px;
  }

  input {
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.04);
    color: #e6edf3;
    border-radius: 10px;
    padding: 8px 10px;
    font-size: 13px;
    outline: none;
  }

  input:focus {
    border-color: rgba(56, 139, 253, 0.55);
    box-shadow: 0 0 0 3px rgba(56, 139, 253, 0.18);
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

  button.ghost:hover {
    background: rgba(255, 255, 255, 0.1);
  }

  button.primary {
    background: #238636;
  }

  button.primary:hover {
    background: #2ea043;
  }

  .empty {
    padding: 12px;
    font-size: 13px;
    color: rgba(230, 237, 243, 0.72);
  }

  .tree {
    list-style: none;
    margin: 0;
    padding: 8px;
    overflow: auto;
  }

  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono",
      "Courier New", monospace;
  }
</style>

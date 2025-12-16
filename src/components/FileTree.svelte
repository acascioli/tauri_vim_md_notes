<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";

  import FileTreeNode from "./FileTreeNode.svelte";
  import {
    chooseWorkspace,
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

  type TreeNode =
    | {
        type: "dir";
        name: string;
        path: string;
        relativePath: string;
        children: TreeNode[];
      }
    | { type: "file"; name: string; path: string; relativePath: string };

  type FlatNode = { node: TreeNode; depth: number; parentPath: string | null };

  let expandedDirs = new Set<string>();
  let isCreating = false;
  let createValue = "";
  let visibleNodes: FlatNode[] = [];
  let parentByPath = new Map<string, string | null>();
  let typeByPath = new Map<string, "dir" | "file">();

  function toggleExpanded(path: string) {
    const next = new Set(expandedDirs);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    expandedDirs = next;
  }

  function focusEditor() {
    document.querySelector<HTMLElement>(".cm-content")?.focus();
  }

  async function activateNode(node: TreeNode) {
    if (!node) return;
    if (node.type === "dir") {
      await selectNode(node);
      toggleExpanded(node.path);
      return;
    }
    const opened = await openFile(node.path);
    if (opened) focusEditor();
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

  async function setSelectionByIndex(nextIndex: number) {
    const bounded = Math.max(0, Math.min(visibleNodes.length - 1, nextIndex));
    const entry = visibleNodes[bounded];
    if (!entry) return;
    await selectNode(entry.node);
  }

  function currentIndex() {
    if (visibleNodes.length === 0) return -1;
    if (!$selectedPath) return 0;
    const idx = visibleNodes.findIndex((v) => v.node.path === $selectedPath);
    return idx === -1 ? 0 : idx;
  }

  function parentPathForSelected() {
    const idx = currentIndex();
    if (idx === -1) return null;
    return visibleNodes[idx]?.parentPath ?? null;
  }

  function onSidebarKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return;

    if (event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === "ArrowRight" || event.key.toLowerCase() === "l") {
        event.preventDefault();
        focusEditor();
        return;
      }
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "h") {
        event.preventDefault();
        document.querySelector<HTMLElement>('[aria-label="Markdown preview content"]')?.focus();
        return;
      }
      if (event.key === "ArrowDown" || event.key.toLowerCase() === "j") {
        event.preventDefault();
        document.querySelector<HTMLElement>('[aria-label="Markdown preview content"]')?.focus();
        return;
      }
      if (event.key === "ArrowUp" || event.key.toLowerCase() === "k") {
        event.preventDefault();
        focusEditor();
        return;
      }
    }

    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "o") {
      event.preventDefault();
      void chooseWorkspace();
      return;
    }

    if (isCreating) {
      if (event.key === "Escape") {
        event.preventDefault();
        isCreating = false;
      }
      return;
    }

    if (event.key === "ArrowDown" || event.key.toLowerCase() === "j") {
      event.preventDefault();
      const idx = currentIndex();
      void setSelectionByIndex(idx + 1);
      return;
    }

    if (event.key === "ArrowUp" || event.key.toLowerCase() === "k") {
      event.preventDefault();
      const idx = currentIndex();
      void setSelectionByIndex(idx - 1);
      return;
    }

    if (event.key === "ArrowRight" || event.key.toLowerCase() === "l") {
      const idx = currentIndex();
      const entry = idx === -1 ? null : visibleNodes[idx];
      const node = entry?.node;
      if (!node) return;
      event.preventDefault();

      if (node.type === "dir") {
        if (!expandedDirs.has(node.path)) {
          toggleExpanded(node.path);
          return;
        }
        if (node.children.length > 0) {
          const nextIdx = visibleNodes.findIndex((v) => v.node.path === node.children[0]?.path);
          if (nextIdx !== -1) void setSelectionByIndex(nextIdx);
        }
        return;
      }

      void openFile(node.path).then((opened) => {
        if (opened) focusEditor();
      });
      return;
    }

    if (event.key === "ArrowLeft" || event.key.toLowerCase() === "h") {
      const idx = currentIndex();
      const entry = idx === -1 ? null : visibleNodes[idx];
      const node = entry?.node;
      if (!node) return;
      event.preventDefault();

      if (node.type === "dir" && expandedDirs.has(node.path)) {
        toggleExpanded(node.path);
        return;
      }

      const parentPath = entry?.parentPath ?? parentPathForSelected();
      if (parentPath) {
        const parentIdx = visibleNodes.findIndex((v) => v.node.path === parentPath);
        if (parentIdx !== -1) void setSelectionByIndex(parentIdx);
      }
      return;
    }

    if (event.key === "Enter") {
      const idx = currentIndex();
      const entry = idx === -1 ? null : visibleNodes[idx];
      const node = entry?.node;
      if (!node) return;
      event.preventDefault();

      if (node.type === "dir") {
        toggleExpanded(node.path);
      } else {
        void openFile(node.path).then((opened) => {
          if (opened) focusEditor();
        });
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

  function indexTree(root: TreeNode) {
    const nextParent = new Map<string, string | null>();
    const nextType = new Map<string, "dir" | "file">();

    const walk = (node: TreeNode, parent: string | null) => {
      nextParent.set(node.path, parent);
      nextType.set(node.path, node.type);
      if (node.type !== "dir") return;
      for (const child of node.children) walk(child, node.path);
    };

    walk(root, null);
    parentByPath = nextParent;
    typeByPath = nextType;
  }

  $: if ($fileTree?.path) {
    // Ensure the workspace root is always expanded.
    if (!expandedDirs.has($fileTree.path)) {
      expandedDirs = new Set([...expandedDirs, $fileTree.path]);
    }
  }

  $: if ($fileTree) {
    indexTree($fileTree as unknown as TreeNode);
  } else {
    parentByPath = new Map<string, string | null>();
    typeByPath = new Map<string, "dir" | "file">();
  }

  $: if ($fileTree && !$selectedPath) {
    void selectNode($fileTree as unknown as TreeNode);
  }

  $: if ($fileTree) {
    const list: FlatNode[] = [];
    const walk = (node: TreeNode, depth: number, parentPath: string | null) => {
      list.push({ node, depth, parentPath });
      if (node.type !== "dir") return;
      if (!expandedDirs.has(node.path)) return;
      for (const child of node.children) {
        walk(child, depth + 1, node.path);
      }
    };
    walk($fileTree as TreeNode, 0, null);
    visibleNodes = list;
  } else {
    visibleNodes = [];
  }

  $: if ($selectedPath && parentByPath.size > 0) {
    const next = new Set(expandedDirs);
    let changed = false;

    if (typeByPath.get($selectedPath) === "dir" && !next.has($selectedPath)) {
      next.add($selectedPath);
      changed = true;
    }

    let current: string | null = $selectedPath;
    for (let i = 0; i < 200; i++) {
      const parentPath: string | null = current ? parentByPath.get(current) ?? null : null;
      if (!parentPath) break;
      if (!next.has(parentPath)) {
        next.add(parentPath);
        changed = true;
      }
      current = parentPath;
    }

    if (changed) expandedDirs = next;
  }

  $: if ($selectedPath && rootEl) {
    queueMicrotask(() => {
      rootEl
        ?.querySelector<HTMLElement>("button.selected")
        ?.scrollIntoView({ block: "nearest" });
    });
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
    border-right: 1px solid var(--border);
    background: var(--panel);
    color: var(--text);
    overflow: hidden;
    outline: none;
  }

  .focus:focus {
    outline: 2px solid var(--focus);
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
    border-bottom: 1px solid var(--border);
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
    border-bottom: 1px solid var(--border);
    display: flex;
    gap: 8px;
  }

  .create {
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 8px;
  }

  input {
    border: 1px solid var(--pill-border);
    background: var(--pill-bg);
    color: var(--text);
    border-radius: 10px;
    padding: 8px 10px;
    font-size: 13px;
    outline: none;
  }

  input:focus {
    border-color: var(--focus);
    box-shadow: 0 0 0 3px var(--focus-ring);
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

  button.ghost:hover {
    background: var(--btn-bg-hover);
  }

  button.primary {
    background: var(--primary);
    color: #fff;
  }

  button.primary:hover {
    background: var(--primary-hover);
  }

  .empty {
    padding: 12px;
    font-size: 13px;
    color: var(--muted);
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

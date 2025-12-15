<script>
  /** @typedef {{ type: "dir"; name: string; path: string; relativePath: string; children: TreeNode[] } | { type: "file"; name: string; path: string; relativePath: string }} TreeNode */

  /** @type {TreeNode} */
  export let node;

  /** @type {number} */
  export let depth = 0;

  /** @type {Set<string>} */
  export let expandedDirs;

  /** @type {string | null} */
  export let selectedPath;

  /** @type {(node: TreeNode) => void} */
  export let onActivate;

  /** @type {(node: TreeNode) => void} */
  export let onToggleDir;
</script>

<li class="node">
  <button
    class:selected={selectedPath === node.path}
    style={`--depth:${depth}`}
    title={node.path}
    on:click={() => onActivate(node)}
    type="button"
  >
    {#if node.type === "dir"}
      <span class="caret">{expandedDirs.has(node.path) ? "▾" : "▸"}</span>
      <span class="label">{node.name}</span>
    {:else}
      <span class="caret empty">•</span>
      <span class="label">{node.name}</span>
    {/if}
  </button>

  {#if node.type === "dir" && expandedDirs.has(node.path)}
    <ul class="children">
      {#each node.children as child (child.path)}
        <svelte:self
          node={child}
          depth={depth + 1}
          expandedDirs={expandedDirs}
          selectedPath={selectedPath}
          onActivate={onActivate}
          onToggleDir={onToggleDir}
        />
      {/each}
    </ul>
  {/if}
</li>

<style>
  .node {
    margin: 0;
    padding: 0;
  }

  button {
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    color: inherit;
    padding: 7px 10px 7px calc(10px + var(--depth) * 14px);
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
    display: flex;
    gap: 8px;
    align-items: center;
  }

  button:hover {
    background: rgba(255, 255, 255, 0.06);
  }

  button.selected {
    background: rgba(56, 139, 253, 0.18);
    outline: 1px solid rgba(56, 139, 253, 0.35);
  }

  .caret {
    width: 16px;
    text-align: center;
    opacity: 0.85;
  }

  .caret.empty {
    opacity: 0.35;
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .children {
    list-style: none;
    margin: 0;
    padding: 2px 0 2px 0;
  }
</style>

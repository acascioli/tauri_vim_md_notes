<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { chooseWorkspace, cursorLine, livePreview, previewHtml, vimMode } from "../stores.js";

  let contentEl: HTMLDivElement;
  let lastRenderedHtml = "";
  let lastLine = -1;

  function focusEditor() {
    document.querySelector<HTMLElement>(".cm-content")?.focus();
  }

  function focusExplorer() {
    document
      .querySelector<HTMLElement>('[aria-label="Workspace file explorer tree"]')
      ?.focus();
  }

  function findClosestLineElement(line: number) {
    if (!contentEl) return null;
    const candidates = Array.from(
      contentEl.querySelectorAll<HTMLElement>("[data-line]")
    );
    if (candidates.length === 0) return null;

    let best: HTMLElement | null = null;
    let bestLine = -1;

    for (const el of candidates) {
      const value = Number(el.getAttribute("data-line"));
      if (!Number.isFinite(value)) continue;
      if (value <= line && value > bestLine) {
        best = el;
        bestLine = value;
      }
    }

    if (best) return best;

    // Fallback: first element after the cursor line.
    let after: HTMLElement | null = null;
    let afterLine = Number.POSITIVE_INFINITY;
    for (const el of candidates) {
      const value = Number(el.getAttribute("data-line"));
      if (!Number.isFinite(value)) continue;
      if (value > line && value < afterLine) {
        after = el;
        afterLine = value;
      }
    }

    return after ?? candidates[0];
  }

  function clearActive() {
    contentEl?.querySelector(".active-line")?.classList.remove("active-line");
  }

  function syncScrollToCursor() {
    if (!contentEl) return;
    if ($vimMode === "insert") return;

    const el = findClosestLineElement($cursorLine);
    if (!el) return;

    clearActive();
    el.classList.add("active-line");
    el.scrollIntoView({ block: "center" });
  }

  async function copyCode(button: HTMLButtonElement) {
    const wrapper = button.closest(".codeblock");
    const code = wrapper?.querySelector("pre code");
    const text = code?.textContent ?? "";
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      const prev = button.textContent;
      button.textContent = "Copied";
      button.disabled = true;
      setTimeout(() => {
        button.textContent = prev ?? "Copy";
        button.disabled = false;
      }, 900);
    } catch {
      // ignore
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "o") {
      event.preventDefault();
      void chooseWorkspace();
      return;
    }
    if (!event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "ArrowLeft" || event.key.toLowerCase() === "h") {
      event.preventDefault();
      focusEditor();
    } else if (event.key === "ArrowRight" || event.key.toLowerCase() === "l") {
      event.preventDefault();
      focusExplorer();
    } else if (event.key === "ArrowUp" || event.key.toLowerCase() === "k") {
      event.preventDefault();
      focusEditor();
    } else if (event.key === "ArrowDown" || event.key.toLowerCase() === "j") {
      event.preventDefault();
      focusExplorer();
    }
  }

  onMount(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>("button[data-copy]");
      if (!btn) return;
      event.preventDefault();
      void copyCode(btn);
    };

    contentEl.addEventListener("click", onClick);
    onDestroy(() => contentEl.removeEventListener("click", onClick));
  });

  $: if ($previewHtml !== lastRenderedHtml) {
    lastRenderedHtml = $previewHtml;
    queueMicrotask(() => syncScrollToCursor());
  }

  $: if ($cursorLine !== lastLine) {
    lastLine = $cursorLine;
    queueMicrotask(() => syncScrollToCursor());
  }
</script>

<section class="preview" aria-label="Markdown preview">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="focus"
    tabindex="0"
    role="region"
    aria-label="Markdown preview content"
    on:keydown={onKeydown}
  >
  <div class="preview-header">
    <div class="title">Preview</div>
    <div class="hint">
      {#if $livePreview}
        Live ·
      {/if}
      Follows cursor (normal mode)
    </div>
  </div>
  <div class="content" bind:this={contentEl}>
    {@html $previewHtml}
  </div>
  </div>
</section>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-left: 1px solid var(--border);
    background: var(--panel);
    color: var(--text);
    outline: none;
  }

  .focus:focus {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .focus {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    outline: none;
  }

  .preview-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
  }

  .title {
    font-size: 13px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.8;
  }

  .hint {
    font-size: 12px;
    color: var(--muted2);
    white-space: nowrap;
  }

  .content {
    padding: 14px 16px;
    overflow: auto;
    min-height: 0;
  }

  /* Persistent Study underline from markdown: `^^underlined^^` */
  .content :global(.study-underline) {
    text-decoration: underline;
    text-decoration-color: rgba(255, 59, 48, 0.9);
    text-decoration-thickness: 2px;
    text-underline-offset: 2px;
    text-decoration-skip-ink: none;
  }

  .content :global(h1),
  .content :global(h2),
  .content :global(h3) {
    margin: 0.9em 0 0.4em;
  }

  .content :global(p) {
    margin: 0.6em 0;
    line-height: 1.55;
  }

  .content :global(code) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas,
      "Liberation Mono", "Courier New", monospace;
    font-size: 0.95em;
  }

  .content :global(pre) {
    background: var(--code-bg);
    padding: 12px;
    border-radius: 10px;
    overflow: auto;
  }

  .content :global(.codeblock) {
    position: relative;
    margin: 0.8em 0;
  }

  .content :global(.codeblock-toolbar) {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-bottom: 6px;
    align-items: center;
  }

  .content :global(.codeblock-copy) {
    border: 1px solid var(--pill-border);
    background: var(--btn-bg);
    color: var(--text);
    border-radius: 10px;
    padding: 6px 10px;
    font-size: 12px;
    cursor: pointer;
  }

  .content :global(.codeblock-copy:hover:not(:disabled)) {
    background: var(--btn-bg-hover);
  }

  .content :global(.codeblock-copy:disabled) {
    opacity: 0.7;
    cursor: default;
  }

  .content :global(.codeblock-lang) {
    font-size: 12px;
    color: var(--muted2);
    border: 1px solid var(--pill-border);
    background: var(--pill-bg);
    padding: 4px 8px;
    border-radius: 999px;
  }

  .content :global(.active-line) {
    outline: 2px solid var(--focus);
    outline-offset: 4px;
    border-radius: 8px;
    scroll-margin-top: 18px;
    scroll-margin-bottom: 18px;
  }

  .content :global(a) {
    color: var(--link);
  }

  .content :global(blockquote) {
    border-left: 3px solid var(--focus);
    padding-left: 12px;
    margin: 0.8em 0;
    color: var(--muted);
  }
</style>

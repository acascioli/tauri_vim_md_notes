<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { cursorLine, livePreview, previewHtml, vimMode } from "../stores.js";

  let contentEl: HTMLDivElement;
  let lastRenderedHtml = "";
  let lastLine = -1;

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

<section class="preview">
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
</section>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-left: 1px solid rgba(255, 255, 255, 0.08);
    background: #0f1218;
    color: #e6edf3;
  }

  .preview-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  .title {
    font-size: 13px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.8;
  }

  .hint {
    font-size: 12px;
    color: rgba(230, 237, 243, 0.7);
    white-space: nowrap;
  }

  .content {
    padding: 14px 16px;
    overflow: auto;
    min-height: 0;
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
    background: rgba(0, 0, 0, 0.35);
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
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.06);
    color: #e6edf3;
    border-radius: 10px;
    padding: 6px 10px;
    font-size: 12px;
    cursor: pointer;
  }

  .content :global(.codeblock-copy:hover:not(:disabled)) {
    background: rgba(255, 255, 255, 0.1);
  }

  .content :global(.codeblock-copy:disabled) {
    opacity: 0.7;
    cursor: default;
  }

  .content :global(.codeblock-lang) {
    font-size: 12px;
    color: rgba(230, 237, 243, 0.68);
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.03);
    padding: 4px 8px;
    border-radius: 999px;
  }

  .content :global(.active-line) {
    outline: 2px solid rgba(56, 139, 253, 0.35);
    outline-offset: 4px;
    border-radius: 8px;
    scroll-margin-top: 18px;
    scroll-margin-bottom: 18px;
  }

  .content :global(a) {
    color: #58a6ff;
  }

  .content :global(blockquote) {
    border-left: 3px solid rgba(56, 139, 253, 0.5);
    padding-left: 12px;
    margin: 0.8em 0;
    color: rgba(230, 237, 243, 0.82);
  }
</style>

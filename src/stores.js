import { derived, get, writable } from "svelte/store";
import { Store } from "@tauri-apps/plugin-store";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import {
  exists,
  mkdir,
  readDir,
  readTextFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { basename, dirname, join } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri as isTauriCore } from "@tauri-apps/api/core";
import MarkdownIt from "markdown-it";
import hljs from "highlight.js/lib/common";

const SETTINGS_FILE = "settings.json";
const LAST_WORKSPACE_KEY = "lastWorkspacePath";
const THEME_KEY = "theme";

/** @typedef {{ type: "dir"; name: string; path: string; relativePath: string; children: TreeNode[] }} DirNode */
/** @typedef {{ type: "file"; name: string; path: string; relativePath: string }} FileNode */
/** @typedef {DirNode | FileNode} TreeNode */

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  /**
   * @param {string} code
   * @param {string} lang
   */
  highlight: (code, lang) => {
    try {
      if (lang && hljs.getLanguage(lang)) {
        return hljs.highlight(code, { language: lang }).value;
      }
      return hljs.highlightAuto(code).value;
    } catch {
      return "";
    }
  },
});

const originalRenderToken = md.renderer.renderToken.bind(md.renderer);
/**
 * @param {any[]} tokens
 * @param {number} idx
 * @param {any} options
 */
md.renderer.renderToken = (tokens, idx, options) => {
  const token = tokens[idx];
  if (
    token?.nesting === 1 &&
    Array.isArray(token.map) &&
    typeof token.map[0] === "number"
  ) {
    token.attrSet("data-line", String(token.map[0] + 1));
  }
  return originalRenderToken(tokens, idx, options);
};

/** @type {(tokens: any[], idx: number, options: any, env: any, self: any) => string} */
const fallbackFence = (tokens, idx, options, env, self) =>
  self.renderToken(tokens, idx, options);

const originalFence = md.renderer.rules.fence ?? fallbackFence;

/**
 * Study Mode underline syntax: wrap text in `^^like this^^` to underline it in the Preview.
 * We keep `html: false` and render underline as a safe `<span>` with a CSS class.
 * This makes underline persistent because it lives in the markdown source itself.
 */
/** @type {(state: any, silent: boolean) => boolean} */
const studyUnderlineRule = (state, silent) => {
  const start = state.pos;
  const src = state.src;
  if (src.charCodeAt(start) !== 0x5e /* ^ */ || src.charCodeAt(start + 1) !== 0x5e /* ^ */) {
    return false;
  }

  const end = src.indexOf("^^", start + 2);
  if (end === -1) return false;
  if (end === start + 2) return false; // empty

  if (silent) return true;

  const content = src.slice(start + 2, end);
  /** @type {any[]} */
  const inner = [];
  md.inline.parse(content, md, state.env, inner);

  state.push("study_underline_open", "span", 1).attrSet("class", "study-underline");
  for (const token of inner) state.tokens.push(token);
  state.push("study_underline_close", "span", -1);

  state.pos = end + 2;
  return true;
};

md.inline.ruler.before("emphasis", "study_underline", studyUnderlineRule);

/**
 * @param {any[]} tokens
 * @param {number} idx
 * @param {any} options
 * @param {any} env
 * @param {any} self
 */
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const rawInfo = typeof token.info === "string" ? token.info : "";
  const info = rawInfo.trim();
  const langName = info.length ? info.split(/\s+/)[0] : "";
  const line =
    Array.isArray(token.map) && typeof token.map[0] === "number"
      ? token.map[0] + 1
      : null;

  // Keep markdown-it's escaping semantics for code content.
  const codeHtml = originalFence(tokens, idx, options, env, self);

  const attrs = line ? ` data-line="${line}"` : "";
  const langBadge = langName
    ? `<span class="codeblock-lang">${md.utils.escapeHtml(langName)}</span>`
    : "";

  return `<div class="codeblock"${attrs}>
    <div class="codeblock-toolbar">
      <button class="codeblock-copy" type="button" data-copy>Copy</button>
      ${langBadge}
    </div>
    ${codeHtml}
  </div>`;
};

/** @type {Promise<import("@tauri-apps/plugin-store").Store> | undefined} */
let settingsStorePromise;

async function getSettingsStore() {
  if (!settingsStorePromise) {
    settingsStorePromise = Store.load(SETTINGS_FILE);
  }
  return settingsStorePromise;
}

/** @param {string} path */
function normalizePath(path) {
  return path.replaceAll("\\", "/").replace(/\/+$/, "");
}

/** @param {string} path */
function dirnameSync(path) {
  const normalized = normalizePath(path);
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) return path;
  if (idx === 0) return "/";
  return normalized.slice(0, idx);
}

/**
 * @param {string} workspace
 * @param {string} fullPath
 */
function relativeToWorkspace(workspace, fullPath) {
  const root = normalizePath(workspace);
  const full = normalizePath(fullPath);
  if (full === root) return ".";
  if (full.startsWith(`${root}/`)) return full.slice(root.length + 1);
  return fullPath;
}

export const workspacePath = writable(/** @type {string | null} */ (null));
export const fileTree = writable(/** @type {DirNode | null} */ (null));
export const sidebarOpen = writable(true);
export const selectedPath = writable(/** @type {string | null} */ (null));
export const selectedDirPath = writable(/** @type {string | null} */ (null));
export const currentFilePath = writable(/** @type {string | null} */ (null));
export const editorContent = writable("");
export const savedContent = writable("");
export const previewSource = writable("");
export const livePreview = writable(true);
export const vimMode = writable("normal");
export const cursorLine = writable(1);
export const isDirty = derived(
  [editorContent, savedContent, currentFilePath],
  ([$editorContent, $savedContent, $currentFilePath]) => {
    const current = $editorContent ?? "";
    const saved = $savedContent ?? "";
    if (!$currentFilePath) return current.length > 0;
    return current !== saved;
  }
);
export const themeMode = writable(/** @type {"system" | "light" | "dark"} */ ("system"));
const systemTheme = writable(/** @type {"light" | "dark"} */ ("dark"));
export const theme = derived([themeMode, systemTheme], ([$mode, $systemTheme]) =>
  $mode === "system" ? $systemTheme : $mode
);

/** @type {import("svelte/store").Writable<{ type: "create" } | null>} */
export const sidebarCommand = writable(null);

export const previewHtml = derived(previewSource, (source) =>
  md.render(source ?? "")
);

export const currentFileLabel = derived(
  [workspacePath, currentFilePath],
  ([$workspacePath, $currentFilePath]) => {
    if (!$currentFilePath) return null;
    if (!$workspacePath) return $currentFilePath;
    return relativeToWorkspace($workspacePath, $currentFilePath);
  }
);

export const currentFileName = derived([currentFilePath], ([$currentFilePath]) => {
  if (!$currentFilePath) return null;
  const parts = $currentFilePath.split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : $currentFilePath;
});

export const statusMessage = writable("");
export const isBusy = writable(false);
export const saveFeedback = writable(
  /** @type {{ state: "idle" | "saving" | "saved" | "error"; message: string; at: number }} */ ({
    state: "idle",
    message: "",
    at: 0,
  })
);

let saveFeedbackTimer = /** @type {number | undefined} */ (undefined);
let openFileSeq = 0;

/** @param {string} action */
async function confirmDiscardUnsavedChanges(action) {
  if (!get(isDirty)) return true;
  return await confirm(`Discard unsaved changes and ${action}?`, {
    title: "Unsaved changes",
    kind: "warning",
  });
}

/**
 * @param {"idle" | "saving" | "saved" | "error"} state
 * @param {string} message
 */
function setSaveFeedback(state, message) {
  saveFeedback.set({ state, message, at: Date.now() });
  if (saveFeedbackTimer) window.clearTimeout(saveFeedbackTimer);
  if (state === "saved") {
    saveFeedbackTimer = window.setTimeout(() => {
      saveFeedback.set({ state: "idle", message: "", at: Date.now() });
    }, 1200);
  }
}

let themeInitialized = false;
let systemThemeInitialized = false;
let unlistenSystemTheme = /** @type {null | (() => void)} */ (null);

function isTauriRuntime() {
  try {
    // `isTauri()` relies on `globalThis.isTauri`; fall back for older runtimes/dev setups.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = /** @type {any} */ (window);
    return isTauriCore() || !!w?.__TAURI_INTERNALS__?.invoke;
  } catch {
    return false;
  }
}

/** @param {"light" | "dark"} nextTheme */
function applyThemeClass(nextTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("theme-dark", nextTheme === "dark");
  root.classList.toggle("theme-light", nextTheme === "light");
}

export function initTheme() {
  if (themeInitialized) return;
  themeInitialized = true;
  if (!systemThemeInitialized && typeof window !== "undefined") {
    systemThemeInitialized = true;

    // Prefer Tauri's native theme change event (more reliable than matchMedia in some webviews).
    if (isTauriRuntime()) {
      try {
        const win = getCurrentWindow();
        void win
          .theme()
          .then((t) => {
            if (t === "dark" || t === "light") systemTheme.set(t);
          })
          .catch(() => {
            // ignore; fallback below
          });

        void win
          .onThemeChanged(({ payload }) => {
            if (payload === "dark" || payload === "light") systemTheme.set(payload);
          })
          .then((unlisten) => {
            unlistenSystemTheme = unlisten;
          })
          .catch(() => {
            // ignore; fallback below
          });
      } catch {
        // ignore; fallback below
      }
    }

    // Fallback for web/non-Tauri runs.
    if (!unlistenSystemTheme) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const apply = () => systemTheme.set(mq.matches ? "dark" : "light");
      apply();
      // Some WebKit/WKWebView versions only reliably fire `addListener`.
      try {
        mq.addEventListener?.("change", apply);
      } catch {
        // ignore
      }
      // @ts-ignore - Safari fallback
      mq.addListener?.(apply);
    }
  }
  theme.subscribe((t) => applyThemeClass(t));
}

export async function restoreTheme() {
  try {
    const store = await getSettingsStore();
    const savedTheme = await store.get(THEME_KEY);
    if (savedTheme === "light" || savedTheme === "dark" || savedTheme === "system") {
      themeMode.set(savedTheme);
    } else {
      themeMode.set("system");
    }
  } catch {
    themeMode.set("system");
  }
}

/** @param {"system" | "light" | "dark"} nextMode */
export async function setThemeMode(nextMode) {
  themeMode.set(nextMode);
  try {
    const store = await getSettingsStore();
    await store.set(THEME_KEY, nextMode);
    await store.save();
  } catch {
    // ignore
  }
}

export async function toggleTheme() {
  const current = get(themeMode);
  const next = current === "system" ? "dark" : current === "dark" ? "light" : "system";
  await setThemeMode(next);
}

export async function restoreLastWorkspace() {
  try {
    isBusy.set(true);
    const store = await getSettingsStore();
    const lastWorkspacePath = await store.get(LAST_WORKSPACE_KEY);
    if (typeof lastWorkspacePath !== "string" || lastWorkspacePath.length === 0) {
      return;
    }
    await setWorkspace(lastWorkspacePath, { persist: false });
  } catch (error) {
    statusMessage.set(
      `Failed to restore last workspace: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    isBusy.set(false);
  }
}

export async function chooseWorkspace() {
  const selected = await open({
    title: "Select workspace folder",
    directory: true,
    multiple: false,
    recursive: true,
  });

  if (!selected) return;
  if (Array.isArray(selected)) return;

  await setWorkspace(selected, { persist: true });
}

/**
 * @param {string} path
 * @param {{ persist: boolean }} options
 */
export async function setWorkspace(path, options) {
  const currentWs = get(workspacePath);
  if (normalizePath(currentWs ?? "") !== normalizePath(path)) {
    const ok = await confirmDiscardUnsavedChanges("switch workspaces");
    if (!ok) return;
  }

  workspacePath.set(path);
  selectedPath.set(path);
  selectedDirPath.set(path);
  currentFilePath.set(null);
  editorContent.set("");
  savedContent.set("");
  previewSource.set("");

  if (options.persist) {
    const store = await getSettingsStore();
    await store.set(LAST_WORKSPACE_KEY, path);
    await store.save();
  }

  await refreshFileTree();
  statusMessage.set(`Opened workspace: ${path}`);
}

/**
 * @param {string} rootPath
 * @param {string} dirPath
 * @returns {Promise<TreeNode[]>}
 */
async function buildTreeChildren(rootPath, dirPath) {
  const entries = await readDir(dirPath);

  /** @type {TreeNode[]} */
  const nodes = [];

  for (const entry of entries) {
    const childPath = await join(dirPath, entry.name);
    const childRelativePath = relativeToWorkspace(rootPath, childPath);

    if (entry.isDirectory) {
      const children = await buildTreeChildren(rootPath, childPath);
      nodes.push({
        type: "dir",
        name: entry.name,
        path: childPath,
        relativePath: childRelativePath,
        children,
      });
    } else if (entry.isFile && entry.name.toLowerCase().endsWith(".md")) {
      nodes.push({
        type: "file",
        name: entry.name,
        path: childPath,
        relativePath: childRelativePath,
      });
    }
  }

  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return nodes;
}

export async function refreshFileTree() {
  const ws = get(workspacePath);
  if (!ws) return;

  try {
    isBusy.set(true);
    const name = await basename(ws);
    const children = await buildTreeChildren(ws, ws);
    fileTree.set({
      type: "dir",
      name: name || ws,
      path: ws,
      relativePath: ".",
      children,
    });
  } catch (error) {
    statusMessage.set(
      `Failed to read workspace directory: ${error instanceof Error ? error.message : String(error)}`
    );
    fileTree.set(null);
  } finally {
    isBusy.set(false);
  }
}

/** @param {string} filePath */
export async function openFile(filePath) {
  const currentPath = get(currentFilePath);
  if (normalizePath(currentPath ?? "") !== normalizePath(filePath)) {
    const ok = await confirmDiscardUnsavedChanges("open another file");
    if (!ok) return false;
  }

  const seq = ++openFileSeq;
  try {
    isBusy.set(true);
    // Central "file selection" flow:
    // Explorer -> `openFile(path)` -> update `editorContent` + `previewSource` + `currentFilePath`.
    // Editor subscribes to `currentFilePath` to fully reset CodeMirror state (forcing a re-render).
    const content = await readTextFile(filePath);
    if (seq !== openFileSeq) return;
    editorContent.set(content);
    savedContent.set(content);
    previewSource.set(content);
    currentFilePath.set(filePath);
    selectedPath.set(filePath);
    selectedDirPath.set(dirnameSync(filePath));
    statusMessage.set(`Opened: ${filePath}`);
    return true;
  } catch (error) {
    statusMessage.set(
      `Failed to open file: ${error instanceof Error ? error.message : String(error)}`
    );
    return false;
  } finally {
    isBusy.set(false);
  }
}

export async function saveCurrentFile() {
  const filePath = get(currentFilePath);
  if (!filePath) {
    await saveAsCurrentFile();
    return;
  }

  try {
    setSaveFeedback("saving", "Saving…");
    isBusy.set(true);
    const content = get(editorContent);
    await writeTextFile(filePath, content);
    savedContent.set(content);
    statusMessage.set(`Saved: ${filePath}`);
    setSaveFeedback("saved", "Saved");
  } catch (error) {
    statusMessage.set(
      `Failed to save file: ${error instanceof Error ? error.message : String(error)}`
    );
    setSaveFeedback(
      "error",
      error instanceof Error ? error.message : "Failed to save"
    );
  } finally {
    isBusy.set(false);
  }
}

export async function saveAsCurrentFile() {
  const ws = get(workspacePath);
  const currentPath = get(currentFilePath);
  const suggestedBase = currentPath ?? (ws ? await join(ws, "untitled.md") : null);

  const filePath = await save({
    title: "Save Markdown file",
    ...(suggestedBase ? { defaultPath: suggestedBase } : {}),
    filters: [{ name: "Markdown", extensions: ["md"] }],
  });

  if (!filePath) return;

  try {
    setSaveFeedback("saving", "Saving…");
    isBusy.set(true);
    const content = get(editorContent);
    await writeTextFile(filePath, content, { create: true });
    savedContent.set(content);
    currentFilePath.set(filePath);
    selectedPath.set(filePath);
    selectedDirPath.set(dirnameSync(filePath));
    statusMessage.set(`Saved: ${filePath}`);
    setSaveFeedback("saved", "Saved");
    await refreshFileTree();
  } catch (error) {
    statusMessage.set(
      `Failed to save file: ${error instanceof Error ? error.message : String(error)}`
    );
    setSaveFeedback(
      "error",
      error instanceof Error ? error.message : "Failed to save"
    );
  } finally {
    isBusy.set(false);
  }
}

export function toggleSidebar() {
  sidebarOpen.update((v) => !v);
}

export function requestCreateInSidebar() {
  sidebarCommand.set({ type: "create" });
}

/** @param {TreeNode} node */
export async function selectNode(node) {
  selectedPath.set(node.path);
  if (node.type === "dir") {
    selectedDirPath.set(node.path);
  } else {
    selectedDirPath.set(await dirname(node.path));
  }
}

/** @param {string} raw */
function sanitizeRelativeInput(raw) {
  const trimmed = raw.trim().replaceAll("\\", "/");
  if (!trimmed) return null;
  if (trimmed.startsWith("/") || /^[A-Za-z]:\//.test(trimmed)) return null;
  const parts = trimmed.split("/").filter(Boolean);
  if (parts.some((p) => p === "." || p === "..")) return null;
  return { trimmed, parts };
}

/**
 * Creates a file/folder relative to the currently selected directory (or workspace root).
 * - If the input ends with `/`, creates a folder.
 * - Otherwise creates a file (defaults to `.md` if no extension).
 *
 * @param {string} input
 */
export async function createInWorkspace(input) {
  const ws = get(workspacePath);
  if (!ws) return;

  const selectedDir = get(selectedDirPath) ?? ws;
  const sanitized = sanitizeRelativeInput(input);
  if (!sanitized) {
    statusMessage.set('Invalid name. Use a relative path like "notes/today.md" or "notes/".');
    return;
  }

  const { trimmed, parts } = sanitized;
  const isDir = trimmed.endsWith("/");

  const fileNameRaw = parts[parts.length - 1];
  let fileName = fileNameRaw;

  if (!isDir && !fileName.includes(".")) {
    fileName = `${fileName}.md`;
  }

  const parentParts = parts.slice(0, -1);
  const parentPath =
    parentParts.length > 0 ? await join(selectedDir, ...parentParts) : selectedDir;

  const targetPath = isDir ? await join(selectedDir, ...parts) : await join(parentPath, fileName);

  try {
    isBusy.set(true);
    if (isDir) {
      await mkdir(targetPath, { recursive: true });
      statusMessage.set(`Created folder: ${targetPath}`);
      selectedPath.set(targetPath);
      selectedDirPath.set(targetPath);
    } else {
      if (parentParts.length > 0) {
        await mkdir(parentPath, { recursive: true });
      }
      const alreadyExists = await exists(targetPath);
      if (alreadyExists) {
        statusMessage.set(`Already exists: ${targetPath}`);
        return;
      }
      await writeTextFile(targetPath, "", { createNew: true });
      statusMessage.set(`Created file: ${targetPath}`);
      await openFile(targetPath);
    }

    await refreshFileTree();
  } catch (error) {
    statusMessage.set(
      `Failed to create item: ${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    isBusy.set(false);
  }
}

import { derived, get, writable } from "svelte/store";
import { Store } from "@tauri-apps/plugin-store";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  exists,
  mkdir,
  readDir,
  readTextFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import { basename, dirname, join } from "@tauri-apps/api/path";
import MarkdownIt from "markdown-it";

const SETTINGS_FILE = "settings.json";
const LAST_WORKSPACE_KEY = "lastWorkspacePath";

/** @typedef {{ type: "dir"; name: string; path: string; relativePath: string; children: TreeNode[] }} DirNode */
/** @typedef {{ type: "file"; name: string; path: string; relativePath: string }} FileNode */
/** @typedef {DirNode | FileNode} TreeNode */

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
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
export const previewSource = writable("");
export const livePreview = writable(true);
export const vimMode = writable("normal");
export const cursorLine = writable(1);

/** @type {import("svelte/store").Writable<{ type: "create" } | null>} */
export const sidebarCommand = writable(null);

export const previewHtml = derived(previewSource, (source) =>
  md.render(source ?? "")
);

export const statusMessage = writable("");
export const isBusy = writable(false);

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
  workspacePath.set(path);
  selectedPath.set(path);
  selectedDirPath.set(path);
  currentFilePath.set(null);
  editorContent.set("");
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
  try {
    isBusy.set(true);
    const content = await readTextFile(filePath);
    currentFilePath.set(filePath);
    editorContent.set(content);
    previewSource.set(content);
    statusMessage.set(`Opened: ${filePath}`);
  } catch (error) {
    statusMessage.set(
      `Failed to open file: ${error instanceof Error ? error.message : String(error)}`
    );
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
    isBusy.set(true);
    await writeTextFile(filePath, get(editorContent));
    statusMessage.set(`Saved: ${filePath}`);
  } catch (error) {
    statusMessage.set(
      `Failed to save file: ${error instanceof Error ? error.message : String(error)}`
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
    isBusy.set(true);
    await writeTextFile(filePath, get(editorContent), { create: true });
    currentFilePath.set(filePath);
    statusMessage.set(`Saved: ${filePath}`);
    await refreshFileTree();
  } catch (error) {
    statusMessage.set(
      `Failed to save file: ${error instanceof Error ? error.message : String(error)}`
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

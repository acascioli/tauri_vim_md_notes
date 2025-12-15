<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import "../styles/app.css";

  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { register, unregister } from "@tauri-apps/plugin-global-shortcut";

  import { chooseWorkspace, initTheme, restoreTheme, statusMessage, toggleSidebar } from "../stores.js";

  onMount(() => {
    initTheme();
    void restoreTheme();

    void listen("menu://open-workspace", () => {
      void chooseWorkspace();
    });

    void listen("menu://toggle-explorer", () => {
      toggleSidebar();
    });

    void listen("menu://center-window", () => {
      statusMessage.set("Window: center (menu)");
    });

    void listen("menu://toggle-fullscreen", () => {
      statusMessage.set("Window: toggle fullscreen (menu)");
    });

    // ---- Window shortcuts (macOS) ----
    // We implement shortcuts at 2 levels:
    // 1) Global shortcuts (system-wide) via `@tauri-apps/plugin-global-shortcut`.
    // 2) A webview keydown fallback in case the plugin is unavailable or a shortcut can't be registered.
    //
    // This ensures window commands work even if the default menu bar accelerators are disabled.
    const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

    const toggleFullscreen = async () => {
      let win;
      try {
        win = getCurrentWindow();
      } catch {
        return;
      }
      statusMessage.set("Window: toggle fullscreen");
      try {
        const isFull = await win.isFullscreen();
        await win.setFullscreen(!isFull);
      } catch (error) {
        // Some macOS setups can deny fullscreen programmatically; fall back to maximize.
        statusMessage.set(
          `Window: fullscreen failed, fallback maximize (${error instanceof Error ? error.message : String(error)})`
        );
        await win.toggleMaximize();
      }
    };

    const centerWindow = async () => {
      let win;
      try {
        win = getCurrentWindow();
      } catch {
        return;
      }
      statusMessage.set("Window: center");
      await win.center();
    };

    const registered: string[] = [];
    const registerGlobal = async (accelerator: string, handler: () => void | Promise<void>) => {
      await register(accelerator, (event) => {
        // The plugin fires both `Pressed` and `Released`. Only act on press.
        if (event.state !== "Pressed") return;
        void handler();
      });
      registered.push(accelerator);
    };

    // Register macOS-native-ish shortcuts even if the menu is disabled.
    const initShortcuts = () => {
      if (!isMac) return;
      statusMessage.update((m) => m || "Shortcuts ready");

      void registerGlobal("CmdOrCtrl+Ctrl+F", toggleFullscreen).catch((error) => {
        statusMessage.set(
          `Global shortcut failed (Ctrl+Cmd+F): ${error instanceof Error ? error.message : String(error)}`
        );
      });
      void registerGlobal("CmdOrCtrl+Shift+C", centerWindow).catch((error) => {
        statusMessage.set(
          `Global shortcut failed (Cmd+Shift+C): ${error instanceof Error ? error.message : String(error)}`
        );
      });

      // Fallback shortcuts in case Ctrl+Cmd+F is reserved by macOS / another app.
      void registerGlobal("CmdOrCtrl+Alt+F", toggleFullscreen).catch(() => {});
      void registerGlobal("CmdOrCtrl+Alt+C", centerWindow).catch(() => {});
    };

    // Defer one tick so Tauri's JS bridge is ready.
    setTimeout(initShortcuts, 0);

    onDestroy(() => {
      for (const accelerator of registered) {
        void unregister(accelerator).catch(() => {});
      }
    });

    // Webview fallback: intercept shortcuts while the app window is focused.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const key = typeof event.key === "string" ? event.key.toLowerCase() : "";

      // Native-ish fullscreen: Ctrl+Cmd+F
      if (event.metaKey && event.ctrlKey && !event.altKey && key === "f") {
        event.preventDefault();
        event.stopImmediatePropagation();
        statusMessage.set("Window shortcut: Ctrl+Cmd+F (webview)");
        void toggleFullscreen().catch(() => {});
        return;
      }

      // Fallback fullscreen: Alt+Cmd+F
      if (event.metaKey && event.altKey && !event.ctrlKey && key === "f") {
        event.preventDefault();
        event.stopImmediatePropagation();
        statusMessage.set("Window shortcut: Alt+Cmd+F (webview)");
        void toggleFullscreen().catch(() => {});
        return;
      }

      // Custom: Cmd+Shift+C centers the window.
      if (event.metaKey && event.shiftKey && !event.ctrlKey && !event.altKey && key === "c") {
        event.preventDefault();
        event.stopImmediatePropagation();
        statusMessage.set("Window shortcut: Cmd+Shift+C (webview)");
        void centerWindow().catch(() => {});
        return;
      }

      // Fallback center: Alt+Cmd+C
      if (event.metaKey && event.altKey && !event.ctrlKey && key === "c") {
        event.preventDefault();
        event.stopImmediatePropagation();
        statusMessage.set("Window shortcut: Alt+Cmd+C (webview)");
        void centerWindow().catch(() => {});
        return;
      }
    };

    // Use `window` capture so we run before CodeMirror installs its handlers.
    window.addEventListener("keydown", onKeyDown, true);
    onDestroy(() => window.removeEventListener("keydown", onKeyDown, true));
  });
</script>

<slot />

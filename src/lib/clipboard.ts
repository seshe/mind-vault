// Mind Vault — clipboard access with automatic removal of copied secrets.
//
// Browsers let a page write to the clipboard only while it has focus. After
// copying a password the user normally switches to another window, so a plain
// timeout fails exactly when it is needed. The clearing therefore waits until
// the user returns to the page.

export const CLEAR_DELAY_MS = 30_000;

/** Browser functions used here; replaced in tests. */
export interface ClipboardEnv {
  write(text: string): Promise<void>;
  /** Clipboard text, or null when reading is not already permitted. */
  read(): Promise<string | null>;
  hasFocus(): boolean;
  /** Both return a function that cancels the callback. */
  after(ms: number, run: () => void): () => void;
  onFocus(run: () => void): () => void;
  /** Fires when the user copies something else on the page. */
  onUserCopy(run: () => void): () => void;
}

export function createClipboard(env: ClipboardEnv) {
  let cancelPending: (() => void) | null = null;

  function cancel() {
    cancelPending?.();
    cancelPending = null;
  }

  async function copy(text: string): Promise<void> {
    await env.write(text);
    // The new text replaced the secret, so there is nothing left to clear.
    cancel();
  }

  /** @param onCleared called after the secret has been removed. */
  async function copySecret(text: string, onCleared?: () => void): Promise<void> {
    await copy(text);

    const stops: Array<() => void> = [];
    let active = true;
    cancelPending = () => {
      active = false;
      stops.forEach((stop) => stop());
    };

    const clear = async () => {
      if (!active || !env.hasFocus()) return;
      try {
        // Keep what the user copied elsewhere in the meantime, if we may look.
        const current = await env.read();
        if (!active) return;
        if (current === null || current === text) {
          await env.write("");
          if (active) onCleared?.();
        }
        if (active) cancel();
      } catch {
        // Focus was lost again; the focus listener will retry.
      }
    };

    stops.push(env.onUserCopy(cancel));
    stops.push(
      env.after(CLEAR_DELAY_MS, () => {
        stops.push(env.onFocus(() => void clear()));
        void clear();
      })
    );
  }

  return { copy, copySecret };
}

function listen(target: EventTarget, event: string, run: () => void): () => void {
  target.addEventListener(event, run);
  return () => target.removeEventListener(event, run);
}

const browserClipboard = createClipboard({
  async write(text) {
    if (!navigator.clipboard) throw new Error("clipboard unavailable");
    await navigator.clipboard.writeText(text);
  },
  async read() {
    try {
      // Only when already granted: asking here would show an unexpected prompt.
      const permission = await navigator.permissions.query({
        name: "clipboard-read" as PermissionName,
      });
      if (permission.state !== "granted") return null;
      return await navigator.clipboard.readText();
    } catch {
      return null;
    }
  },
  hasFocus: () => document.hasFocus(),
  after(ms, run) {
    const id = window.setTimeout(run, ms);
    return () => window.clearTimeout(id);
  },
  onFocus: (run) => listen(window, "focus", run),
  onUserCopy(run) {
    const stops = [listen(document, "copy", run), listen(document, "cut", run)];
    return () => stops.forEach((stop) => stop());
  },
});

export const copyText = browserClipboard.copy;
export const copySecret = browserClipboard.copySecret;

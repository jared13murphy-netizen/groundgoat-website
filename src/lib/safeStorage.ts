// localStorage that never throws (12/28). A browser can refuse writes (full
// storage, some private modes) or every access (storage / cookies blocked);
// the bare call then takes the whole page down. Here a refused read is "not
// there" and a refused write is skipped. Working storage is unchanged.
// Import-free so node can test it.

function store(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

export const safeStorage = {
  get(key: string): string | null {
    try { return store()?.getItem(key) ?? null } catch { return null }
  },
  set(key: string, value: string): void {
    try { store()?.setItem(key, value) } catch { /* full or blocked */ }
  },
  remove(key: string): void {
    try { store()?.removeItem(key) } catch { /* blocked */ }
  },
}

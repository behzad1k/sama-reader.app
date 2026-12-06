/**
 * Holds the access token the API client attaches as `Authorization: Bearer`.
 *
 * Kept in memory and mirrored to localStorage so a page reload stays signed
 * in. Storage can be unavailable (private mode, blocked site data), so every
 * access is guarded and the in-memory copy is the source of truth.
 */
const KEY = 'sama.reader.accessToken';

type Listener = (token: string | null) => void;

function storage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}

let current: string | null = (() => {
  try {
    return storage()?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
})();

const listeners = new Set<Listener>();

export const tokenStore = {
  get(): string | null {
    return current;
  },

  set(token: string | null) {
    current = token;
    try {
      if (token) storage()?.setItem(KEY, token);
      else storage()?.removeItem(KEY);
    } catch {
      // storage unavailable — memory copy still works for this session
    }
    listeners.forEach(l => l(token));
  },

  clear() {
    tokenStore.set(null);
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

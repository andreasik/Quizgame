// Small persisted values (nickname, room session). On web this survives a page refresh;
// on native it lives in memory, which covers locking/unlocking the phone.
const memory = new Map<string, string>();

function webStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function load<T>(key: string): T | null {
  try {
    const raw = webStorage()?.getItem(key) ?? memory.get(key) ?? null;
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

export function save(key: string, value: unknown): void {
  const raw = JSON.stringify(value);
  memory.set(key, raw);
  try {
    webStorage()?.setItem(key, raw);
  } catch {
    // Storage blocked (private mode); memory copy is enough.
  }
}

export function remove(key: string): void {
  memory.delete(key);
  try {
    webStorage()?.removeItem(key);
  } catch {
    // ignore
  }
}

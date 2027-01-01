type Listener = (changedKey: string) => void;

const listeners = new Map<string, Set<Listener>>();

function storageKey(id: string, key: string) { return `artha:mmkv:${id}:${key}`; }

export class MMKV {
  private readonly id: string;
  constructor(options: { id?: string } = {}) { this.id = options.id || 'default'; }
  getString(key: string): string | undefined { return localStorage.getItem(storageKey(this.id, key)) ?? undefined; }
  getNumber(key: string): number | undefined { const value = this.getString(key); return value == null ? undefined : Number(value); }
  getBoolean(key: string): boolean | undefined { const value = this.getString(key); return value == null ? undefined : value === 'true'; }
  set(key: string, value: string | number | boolean): void {
    localStorage.setItem(storageKey(this.id, key), String(value));
    listeners.get(this.id)?.forEach((listener) => listener(key));
  }
  delete(key: string): void { this.remove(key); }
  remove(key: string): void {
    localStorage.removeItem(storageKey(this.id, key));
    listeners.get(this.id)?.forEach((listener) => listener(key));
  }
  contains(key: string): boolean { return localStorage.getItem(storageKey(this.id, key)) !== null; }
  clearAll(): void {
    const prefix = `artha:mmkv:${this.id}:`;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
  }
  addOnValueChangedListener(listener: Listener): { remove: () => void } {
    if (!listeners.has(this.id)) listeners.set(this.id, new Set());
    listeners.get(this.id)!.add(listener);
    return { remove: () => listeners.get(this.id)?.delete(listener) };
  }
}

export function createMMKV(options: { id?: string } = {}): MMKV { return new MMKV(options); }
export default MMKV;

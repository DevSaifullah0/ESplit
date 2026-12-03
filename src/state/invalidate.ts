// Tiny invalidation bus: screens refresh resources whose key starts with a prefix.
type Listener = (prefix: string) => void;
const listeners = new Set<Listener>();

export function invalidate(prefix = ''): void {
  listeners.forEach(l => l(prefix));
}

export function onInvalidate(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

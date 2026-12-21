/**
 * Generates a prefixed unique ID using `crypto.randomUUID()` when available,
 * with a timestamp + random fallback for non-secure local network contexts.
 */
export function generateId(prefix: 'm' | 'rel' | 'mem'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${randomPart}`;
}

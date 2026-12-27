// Compatibility with the existing session-scoped bootstrap cache. This is
// only a storage key. Server access checks still authorize every selection.
export function sessionCacheId(token: string) {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
export const selectionPrefix = "pcm-bootstrap-cache-latest:v1:";

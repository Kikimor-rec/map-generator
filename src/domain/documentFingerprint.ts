import type { MapDocumentV2 } from './mapDocumentV2'

function recursivelyOrderKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(recursivelyOrderKeys)
  if (value === null || typeof value !== 'object') return value

  const ordered: Record<string, unknown> = {}
  for (const key of Object.keys(value).sort()) {
    ordered[key] = recursivelyOrderKeys((value as Record<string, unknown>)[key])
  }
  return ordered
}

/** Canonical JSON is the authoritative document fingerprint used for equality. */
export function normalizedDocumentJson(document: MapDocumentV2): string {
  return JSON.stringify(recursivelyOrderKeys(document))
}

/** FNV-1a is a compact diagnostic only; compare normalized JSON for equality. */
export function normalizedDocumentHash(document: MapDocumentV2): string {
  const json = normalizedDocumentJson(document)
  let hash = 0x811c9dc5
  for (let index = 0; index < json.length; index++) {
    hash ^= json.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

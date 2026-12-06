export const GENERATED_VERTICAL_FEATURE = 'maptool:vertical:1'

export type GeneratedVerticalKind = 'lift' | 'stairs' | 'service'
export type GeneratedVerticalAccess = 'public' | 'restricted'
export type GeneratedVerticalVisibility = 'player' | 'gm'

export interface GeneratedVerticalTag {
  shaftId: string
  kind: GeneratedVerticalKind
  access: GeneratedVerticalAccess
  visibility: GeneratedVerticalVisibility
}

const SHAFT_ID = /^[A-Za-z0-9_-]{1,80}$/

export function formatGeneratedVerticalTag(tag: GeneratedVerticalTag): string {
  validateGeneratedVerticalTag(tag)
  return `${GENERATED_VERTICAL_FEATURE}:${tag.kind}:${tag.access}:${tag.visibility}:${tag.shaftId}`
}

/** Parses only the current generated vertical room-tag version. */
export function parseGeneratedVerticalTag(value: string): GeneratedVerticalTag | undefined {
  if (!value.startsWith('maptool:vertical:')) return undefined
  const parts = value.split(':')
  if (parts.length !== 7 || parts.slice(0, 3).join(':') !== GENERATED_VERTICAL_FEATURE) {
    throw new TypeError('Unsupported generated vertical tag version or format')
  }
  const tag: GeneratedVerticalTag = {
    kind: parts[3] as GeneratedVerticalKind,
    access: parts[4] as GeneratedVerticalAccess,
    visibility: parts[5] as GeneratedVerticalVisibility,
    shaftId: parts[6],
  }
  validateGeneratedVerticalTag(tag)
  return tag
}

function validateGeneratedVerticalTag(tag: GeneratedVerticalTag): void {
  if (!SHAFT_ID.test(tag.shaftId)
    || !(['lift', 'stairs', 'service'] as const).includes(tag.kind)
    || !(['public', 'restricted'] as const).includes(tag.access)
    || !(['player', 'gm'] as const).includes(tag.visibility)) {
    throw new TypeError('Invalid generated vertical tag')
  }
}

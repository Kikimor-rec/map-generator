/** Conservative font-independent widths shared by the canvas and SVG export. */
export function measureLabelWidth(value: string, fontSize: number): number {
  return [...value].reduce((width, character) => {
    const weight = /\s/u.test(character) ? 0.34
      : (character.codePointAt(0) ?? 0) >= 0x80 ? 1
        : /[MW@%]/.test(character) ? 1
          : /[A-Z]/.test(character) ? 0.72 : 0.62
    return width + weight * fontSize
  }, 0)
}

export function wrapLabelWords(
  name: string, width: number, fontSize: number, breakLongWords = false,
): string[] | null {
  const lines: string[] = []
  let line = ''
  for (const word of name.trim().split(/\s+/u).filter(Boolean)) {
    if (measureLabelWidth(word, fontSize) > width) {
      if (!breakLongWords) return null
      if (line) lines.push(line)
      line = ''
      for (const character of word) {
        if (line && measureLabelWidth(line + character, fontSize) > width) {
          lines.push(line)
          line = ''
        }
        line += character
      }
      continue
    }
    const next = line ? `${line} ${word}` : word
    if (line && measureLabelWidth(next, fontSize) > width) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

export function layoutRoomLabel(
  name: string, number: string, width: number, height: number, fontSize: number,
  numberOnly = false,
): { lines: string[]; fontSize: number } {
  const nameLines = numberOnly ? null : wrapLabelWords(name, width, fontSize)
  if (nameLines?.length && (nameLines.length + 1) * fontSize * 1.2 <= height) {
    return { lines: [number, ...nameLines], fontSize }
  }
  // Only the short key number may shrink for an unusually small authored room.
  // Full names remain readable in the inspector/list and the exported key.
  return {
    lines: [number],
    fontSize: Math.min(fontSize, width / measureLabelWidth(number, 1), height / 1.2),
  }
}

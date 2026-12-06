import type { EditorDocument } from '../../domain/editorDocument'
import { MAX_MAP_DOCUMENT_JSON_CHARACTERS } from '../../persistence/mapDocumentV2Persistence'
import { parseEditorProjectJson } from '../../persistence/editorProjectPersistence'
import { projectCanonicalDocumentForCanvas } from '../canvas/canonicalCanvasProjection'
import { canonicalDeckFitBounds, type SceneBounds } from '../export/canonicalScene'

export const MAX_MAP_FILE_BYTES = MAX_MAP_DOCUMENT_JSON_CHARACTERS

export interface PreparedMapImport {
  readonly ok: true
  readonly document: EditorDocument
  readonly mapBounds: SceneBounds
  readonly summary: { readonly name: string; readonly decks: number; readonly rooms: number; readonly routes: number; readonly annotations: number; readonly props: number; readonly groups: number; readonly roomNotes: number; readonly notebook: boolean }
}

export function prepareMapFileImport(text: string): PreparedMapImport | { readonly ok: false; readonly message: string } {
  const parsed = parseEditorProjectJson(text)
  if (!parsed.ok) return { ok: false, message: parsed.diagnostics.slice(0, 8).map(item => item.message).join('; ') }
  try {
    // Schema validity alone does not imply support by the current editor canvas.
    projectCanonicalDocumentForCanvas(parsed.document)
    const mapBounds = canonicalDeckFitBounds(parsed.document)
    return {
      ok: true, document: parsed.document, mapBounds,
      summary: {
        name: parsed.document.provenance.subtype ?? parsed.document.id,
        decks: parsed.document.decks.length,
        rooms: parsed.document.decks.reduce((count, deck) => count + deck.rooms.length, 0),
        routes: parsed.document.decks.reduce((count, deck) => count + deck.routes.length, 0),
        annotations: parsed.document.annotations?.length ?? 0,
        props: parsed.document.props?.length ?? 0,
        groups: parsed.document.groups?.length ?? 0,
        roomNotes: parsed.document.roomNotes?.length ?? 0,
        notebook: Boolean(parsed.document.notebook),
      },
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'This map cannot be opened in the editor.' }
  }
}

export async function readMapFile(file: Pick<File, 'size' | 'text'>): Promise<string> {
  if (file.size > MAX_MAP_FILE_BYTES) throw new Error('Map file is too large. The limit is 16 MiB.')
  try {
    return await file.text()
  } catch {
    throw new Error('Could not read this file. Choose it again or paste its JSON.')
  }
}

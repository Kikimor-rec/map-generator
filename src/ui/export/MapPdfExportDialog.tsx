import { useEffect, useMemo, useRef, useState } from 'react'
import type { EditorDocument } from '../../domain/editorDocument'
import { buildCanonicalScene } from './canonicalScene'
import { DEFAULT_MAP_PDF_OPTIONS, MM_TO_PT, planMapPrint, type MapPdfOptions } from './mapPrintLayout'
import './mapPdfExport.css'

export interface MapPdfExportDialogProps {
  readonly document: EditorDocument
  readonly deckId?: string
  readonly audience: 'player' | 'gm'
  readonly onClose: () => void
  readonly onExport: (options: MapPdfOptions) => Promise<void>
}

type NumericField = 'marginMm' | 'cellSizeMm' | 'overlapMm'

function numberText(value: number) { return Number.isInteger(value) ? String(value) : value.toFixed(1) }
function message(error: unknown) { return error instanceof Error ? error.message : 'The PDF could not be exported.' }

/** Options are held locally so opening the exporter never mutates the map. */
export function MapPdfExportDialog({ document, deckId, audience, onClose, onExport }: MapPdfExportDialogProps) {
  const deck = document.decks.find(value => value.id === deckId) ?? (deckId === undefined ? document.decks[0] : undefined)
  const initialLayerIds = useMemo(() => deck?.layers.filter(layer => layer.visible && layer.opacity > 0).map(layer => layer.id) ?? [], [deck])
  const [mode, setMode] = useState<MapPdfOptions['mode']>(DEFAULT_MAP_PDF_OPTIONS.mode)
  const [paper, setPaper] = useState<MapPdfOptions['paper']>(DEFAULT_MAP_PDF_OPTIONS.paper)
  const [orientation, setOrientation] = useState<MapPdfOptions['orientation']>(DEFAULT_MAP_PDF_OPTIONS.orientation)
  const [theme, setTheme] = useState<NonNullable<MapPdfOptions['theme']>>(DEFAULT_MAP_PDF_OPTIONS.theme ?? 'print')
  const [exportAudience, setExportAudience] = useState<'player' | 'gm'>(audience)
  const [includeGrid, setIncludeGrid] = useState(DEFAULT_MAP_PDF_OPTIONS.includeGrid)
  const [includeRoomKey, setIncludeRoomKey] = useState(DEFAULT_MAP_PDF_OPTIONS.includeRoomKey)
  const [layerIds, setLayerIds] = useState<readonly string[]>(initialLayerIds)
  const [numbers, setNumbers] = useState<Record<NumericField, string>>({
    marginMm: String(DEFAULT_MAP_PDF_OPTIONS.marginMm), cellSizeMm: String(DEFAULT_MAP_PDF_OPTIONS.cellSizeMm), overlapMm: String(DEFAULT_MAP_PDF_OPTIONS.overlapMm),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialog = useRef<HTMLFormElement>(null)
  const previousFocus = useRef<Element | null>(null)

  useEffect(() => {
    previousFocus.current = globalThis.document.activeElement
    dialog.current?.querySelector<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled])')?.focus()
    return () => { if (previousFocus.current instanceof HTMLElement) previousFocus.current.focus() }
  }, [])

  const options = useMemo<MapPdfOptions>(() => ({
    mode, paper, orientation, theme, audience: exportAudience, layerIds,
    includeGrid, includeRoomKey,
    marginMm: numbers.marginMm.trim() ? Number(numbers.marginMm) : NaN, cellSizeMm: numbers.cellSizeMm.trim() ? Number(numbers.cellSizeMm) : NaN, overlapMm: numbers.overlapMm.trim() ? Number(numbers.overlapMm) : NaN,
  }), [exportAudience, includeGrid, includeRoomKey, layerIds, mode, numbers, orientation, paper, theme])
  const preview = useMemo(() => {
    if (!deck) return { error: 'The selected deck is no longer available.' }
    try {
      const scene = buildCanonicalScene(document, deck.id, options)
      const layout = planMapPrint(scene.bounds, options)
      const mapWidthMm = scene.bounds.width * layout.scale / MM_TO_PT
      const mapHeightMm = scene.bounds.height * layout.scale / MM_TO_PT
      return { scene, layout, mapWidthMm, mapHeightMm }
    } catch (cause) { return { error: message(cause) } }
  }, [deck, document, options])
  const disabled = busy || 'error' in preview

  const toggleLayer = (id: string) => setLayerIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])
  const close = () => { if (!busy) onClose() }
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (disabled) return
    setBusy(true); setError(null)
    try { await onExport(options); onClose() } catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }
  const trapFocus = (event: React.KeyboardEvent<HTMLFormElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    if (event.key !== 'Tab') return
    const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button, input, select') ?? []).filter(control => !control.matches(':disabled'))
    const first = controls[0], last = controls[controls.length - 1]
    if (event.shiftKey && globalThis.document.activeElement === first) { event.preventDefault(); last?.focus() }
    if (!event.shiftKey && globalThis.document.activeElement === last) { event.preventDefault(); first?.focus() }
  }
  const format = (value: number) => `${numberText(value)} mm`

  return <div className="map-pdf-export__backdrop">
    <form ref={dialog} className="map-pdf-export" role="dialog" aria-modal="true" aria-labelledby="map-pdf-export-title" onSubmit={submit} onKeyDown={trapFocus}>
      <header className="map-pdf-export__header">
        <div><h2 id="map-pdf-export-title">Export map PDF</h2><p>Choose a print layout for {deck?.name ?? 'this deck'}.</p></div>
        <button className="map-pdf-export__icon" type="button" onClick={close} disabled={busy} aria-label="Close PDF export dialog">×</button>
      </header>
      <div className="map-pdf-export__body">
        <section className="map-pdf-export__settings" aria-label="PDF export settings">
          <fieldset disabled={busy}><legend>Layout</legend>
            <div className="map-pdf-export__choices">
              <label><input type="radio" name="mode" checked={mode === 'overview'} onChange={() => setMode('overview')} /> Overview</label>
              <label><input type="radio" name="mode" checked={mode === 'tiles'} onChange={() => setMode('tiles')} /> Tiled print</label>
            </div>
            <div className="map-pdf-export__fields">
              <label>Paper<select value={paper} onChange={event => setPaper(event.target.value as MapPdfOptions['paper'])}><option value="a4">A4</option><option value="a3">A3</option><option value="letter">Letter</option></select></label>
              <label>Orientation<select value={orientation} onChange={event => setOrientation(event.target.value as MapPdfOptions['orientation'])}><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></label>
              <label>Margin (mm)<input inputMode="decimal" value={numbers.marginMm} onChange={event => setNumbers(value => ({ ...value, marginMm: event.target.value }))} /></label>
            </div>
            {mode === 'tiles' && <div className="map-pdf-export__fields">
              <label>Cell size (mm)<input inputMode="decimal" value={numbers.cellSizeMm} onChange={event => setNumbers(value => ({ ...value, cellSizeMm: event.target.value }))} /></label>
              <label>Overlap (mm)<input inputMode="decimal" value={numbers.overlapMm} onChange={event => setNumbers(value => ({ ...value, overlapMm: event.target.value }))} /></label>
            </div>}
          </fieldset>
          <fieldset disabled={busy}><legend>Content</legend>
            <div className="map-pdf-export__choices">
              <label><input type="checkbox" checked={includeGrid} onChange={event => setIncludeGrid(event.target.checked)} /> Grid</label>
              <label><input type="checkbox" checked={includeRoomKey} onChange={event => setIncludeRoomKey(event.target.checked)} /> Room key</label>
            </div>
            <div className="map-pdf-export__fields">
              <label>Theme<select value={theme} onChange={event => setTheme(event.target.value as NonNullable<MapPdfOptions['theme']>)}><option value="print">Print</option><option value="blueprint">Blueprint</option></select></label>
              <label>Audience<select value={exportAudience} onChange={event => setExportAudience(event.target.value as 'player' | 'gm')}><option value="player">Player</option><option value="gm">GM</option></select></label>
            </div>
          </fieldset>
          <fieldset disabled={busy}><legend>Layers</legend>
            <p className="map-pdf-export__hint">Visible layers are preselected. Select hidden layers to include them.</p>
            <div className="map-pdf-export__layers">{deck?.layers.map(layer => <label key={layer.id} title={layer.visible && layer.opacity > 0 ? 'Visible in the editor' : 'Hidden in the editor'}>
              <input type="checkbox" checked={layerIds.includes(layer.id)} onChange={() => toggleLayer(layer.id)} /> {layer.name}
            </label>)}</div>
          </fieldset>
        </section>
        <aside className="map-pdf-export__summary" aria-live="polite">
          <h3>Print summary</h3>
          {'error' in preview ? <p className="map-pdf-export__invalid" role="alert">{preview.error}</p> : <>
            <dl>
              <div><dt>Map pages</dt><dd>{preview.layout.rows} × {preview.layout.columns} = {preview.layout.tiles.length}</dd></div>
              <div><dt>Page content</dt><dd>{format(preview.layout.content.width / MM_TO_PT)} × {format(preview.layout.content.height / MM_TO_PT)}</dd></div>
              <div><dt>{mode === 'overview' ? 'Map on page' : 'Printed map area'}</dt><dd>{format(preview.mapWidthMm)} × {format(preview.mapHeightMm)}</dd></div>
              {mode === 'tiles' && <div><dt>Tile overlap</dt><dd>{format(options.overlapMm)}</dd></div>}
            </dl>
            {includeRoomKey && <p className="map-pdf-export__hint">The room key uses separate legend pages and is not included in map page count.</p>}
          </>}
          {error && <p className="map-pdf-export__invalid" role="alert">{error}</p>}
        </aside>
      </div>
      <footer className="map-pdf-export__footer"><button type="button" className="map-pdf-export__secondary" onClick={close} disabled={busy}>Cancel</button><button type="submit" className="map-pdf-export__primary" disabled={disabled}>{busy ? 'Exporting…' : 'Export PDF'}</button></footer>
    </form>
  </div>
}

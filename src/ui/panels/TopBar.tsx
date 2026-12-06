import { lazy, Suspense, useState, useEffect } from 'react'
import { useEditor, actions } from '@store/EditorContext'
import { MapThemeId, MAP_THEMES, EditorTool } from '@core/types'
import { createBlankCanonicalDocument, saveCanonicalDocument, useEditorStore } from '@store/index'
import { exportCanonicalDeckSvg, fitCanonicalSceneBounds, rasterizeSvgExport, type SceneBounds } from '../export/canonicalSceneExport'
import { OpenMapDialog } from './OpenMapDialog'
import { GenerationPanel } from './GenerationPanel'
import { SnapshotsPanel } from './SnapshotsPanel'
import { CommandPalette } from './CommandPalette'
import { canonicalDeckFitBounds } from '../export/canonicalScene'
import type { MapPdfOptions } from '../export/mapPrintLayout'
const MapPdfExportDialog = lazy(() => import('../export/MapPdfExportDialog').then(module => ({ default: module.MapPdfExportDialog })))

export function TopBar({ onOpenNotes }: { readonly onOpenNotes?: () => void }) {
  const [showGenerationPanel, setShowGenerationPanel] = useState(false)
  const [showSnapshotsPanel, setShowSnapshotsPanel] = useState(false)
  const [showCommandPalette, setShowCommandPalette] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [showPdfExport, setShowPdfExport] = useState(false)
  const [exportAudience, setExportAudience] = useState<'player' | 'gm'>('player')
  const [download, setDownload] = useState<{ url: string; filename: string; text?: string } | null>(null)

  useEffect(() => () => { if (download) URL.revokeObjectURL(download.url) }, [download])
  const [fileAction, setFileAction] = useState<'new' | 'open' | null>(null)
  const [newMapName, setNewMapName] = useState('New map')
  const [fileError, setFileError] = useState<string | null>(null)

  // Global Ctrl+K shortcut for command palette
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('[role=dialog]')) return
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        setShowCommandPalette(prev => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const { state, dispatch, canUndo, canRedo } = useEditor()
  const { project, isDirty, viewport, activeTheme } = state
  const canonicalDocument = useEditorStore(value => value.document)
  const canonicalDirty = useEditorStore(value => value.isDirty)
  const activeDeckId = useEditorStore(value => value.activeDeckId)

  const handleNewProject = () => setFileAction('new')

  const downloadBlob = (blob: Blob, filename: string, text?: string) => {
    const url = URL.createObjectURL(blob)
    setDownload({ url, filename, text })
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    // Keep the same bytes available for a retry until dismissed or superseded.
  }

  const handleSave = () => {
    if (!project) return
    try {
      const json = canonicalDocument
        ? saveCanonicalDocument(useEditorStore)
        : JSON.stringify({ ...project, updatedAt: new Date().toISOString() }, null, 2)
      downloadBlob(new Blob([json], { type: 'application/json' }), `${project.name.replace(/\s+/g, '_')}${canonicalDocument ? (canonicalDocument.annotations?.length || canonicalDocument.roomNotes?.length || canonicalDocument.notebook || canonicalDocument.facilityCompositions?.length) ? '.map' : '.map-v2' : ''}.json`, json)
      if (canonicalDocument) useEditorStore.getState().markSaved()
    } catch (error) {
      setFileError(error instanceof Error ? `Save failed: ${error.message}` : 'Save failed')
    }
  }

  const handleLoad = () => { setFileError(null); setFileAction('open') }

  const canonicalViewportFor = (bounds: SceneBounds) => {
    const rect = document.querySelector('.canvas-container')?.getBoundingClientRect()
    if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
      throw new Error('Fit failed: map canvas is not ready')
    }
    return fitCanonicalSceneBounds(bounds, { width: rect.width, height: rect.height })
  }

  const fitCanonicalBounds = (bounds: SceneBounds) => {
    try { useEditorStore.getState().setViewport(canonicalViewportFor(bounds)) }
    catch (error) { setFileError(error instanceof Error ? error.message : 'Fit failed') }
  }

  const canonicalExport = () => {
    if (!canonicalDocument) throw new Error('Export requires a canonical map document')
    return exportCanonicalDeckSvg(canonicalDocument, activeDeckId ?? undefined, { audience: exportAudience })
  }

  const handleExportSvg = () => {
    try {
      const exported = canonicalExport()
      downloadBlob(new Blob([exported.svg], { type: 'image/svg+xml;charset=utf-8' }), `${exported.deckName.replace(/\s+/g, '_')}_${exportAudience}.svg`)
    } catch (error) {
      setFileError(error instanceof Error ? `Export failed: ${error.message}` : 'Export failed')
    }
  }

  const handleExportPNG = async () => {
    setIsExporting(true)
    try {
      const exported = canonicalExport()
      const png = await rasterizeSvgExport(exported.svg, exported.bounds.width, exported.bounds.height)
      downloadBlob(png, `${exported.deckName.replace(/\s+/g, '_')}_${exportAudience}.png`)
    } catch (error) {
      setFileError(error instanceof Error ? `Export failed: ${error.message}` : 'Export failed')
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportPdf = async (options: MapPdfOptions) => {
    if (!canonicalDocument) throw new Error('Export requires a canonical map document')
    const snapshot = canonicalDocument
    const deckId = activeDeckId ?? undefined
    const deck = snapshot.decks.find(value => value.id === deckId) ?? snapshot.decks[0]
    const { createMapPdf } = await import('../export/mapPdf')
    const blob = await createMapPdf(snapshot, deckId, options)
    downloadBlob(blob, `${deck.name.replace(/\s+/g, '_')}_${options.audience}_${options.mode}.pdf`)
  }

  const handleFit = () => {
    try {
      if (!canonicalDocument) throw new Error('Fit requires a map')
      fitCanonicalBounds(canonicalDeckFitBounds(canonicalDocument, activeDeckId ?? undefined))
    } catch (error) {
      setFileError(error instanceof Error ? `Fit failed: ${error.message}` : 'Fit failed')
    }
  }

  return (
    <>
    <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2 bg-space-900 border-b border-space-700">
      {/* Left section - Logo and File menu */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="shrink-0 whitespace-nowrap font-display text-lg text-cyber-blue font-bold tracking-wider">
          SCI-FI MAP
        </h1>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleNewProject}
            className="btn btn-secondary text-sm"
            title="Create a new map"
          >
            📄 New
          </button>
          <button onClick={handleLoad} className="btn btn-secondary text-sm">
            📂 Open
          </button>
          <button onClick={handleSave} className="btn btn-secondary text-sm" disabled={!project}>
            💾 Save
          </button>
          <button onClick={onOpenNotes} className="btn btn-secondary text-sm" disabled={!canonicalDocument || !onOpenNotes}>Notes</button>
          <select aria-label="Export audience" value={exportAudience} onChange={event => setExportAudience(event.target.value as 'player' | 'gm')}
            className="input w-28 text-sm" disabled={canonicalDocument === null}>
            <option value="player">Players</option><option value="gm">GM notes</option>
          </select>
          <button
            onClick={handleExportSvg}
            className="btn btn-secondary text-sm"
            disabled={canonicalDocument === null}
            title={canonicalDocument === null ? 'Open or generate a canonical map first' : undefined}
          >
            ◫ Export SVG
          </button>
          <button
            onClick={handleExportPNG}
            className="btn btn-secondary text-sm"
            disabled={canonicalDocument === null || isExporting}
            title={canonicalDocument === null ? 'Open or generate a canonical map first' : undefined}
          >
            {isExporting ? '⏳ Exporting...' : '🖼️ Export PNG'}
          </button>
          <button onClick={() => setShowPdfExport(true)} className="btn btn-secondary text-sm" disabled={!canonicalDocument || isExporting}>Export PDF</button>
          <button
            onClick={() => setShowGenerationPanel(true)}
            className="btn btn-cyber text-sm"
            disabled={!project || canonicalDocument === null}
            title={canonicalDocument === null
              ? 'Legacy projects must be exported before canonical generation can replace them'
              : undefined}
          >
            🚀 Generate
          </button>
          {canonicalDocument === null && <button
            onClick={() => setShowSnapshotsPanel(true)}
            className="btn btn-secondary text-sm"
            disabled={!project || canonicalDocument !== null}
            title="Save/Load map variants"
          >
            📸 Snapshots
          </button>}
        </div>

        <div className="h-6 border-l border-space-600 mx-2" />

        {/* Undo/Redo */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => canonicalDocument
              ? useEditorStore.getState().undo()
              : dispatch(actions.undo())}
            disabled={!canUndo}
            className="btn-icon disabled:opacity-30"
            title="Undo (Ctrl+Z)"
          >
            ↩️
          </button>
          <button
            onClick={() => canonicalDocument
              ? useEditorStore.getState().redo()
              : dispatch(actions.redo())}
            disabled={!canRedo}
            className="btn-icon disabled:opacity-30"
            title="Redo (Ctrl+Y)"
          >
            ↪️
          </button>
        </div>
      </div>

      {/* Center - Project name */}
      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
        <span className="text-space-300 text-sm">
          {project?.name || 'No project'}
        </span>
        {isDirty && (
          <span className="text-cyber-orange text-xs">●</span>
        )}
      </div>

      {/* Right section - Zoom and Theme */}
      <div className="flex shrink-0 items-center gap-4">
        {/* Zoom controls */}
        <div className="flex items-center gap-2">
          <button onClick={() => dispatch(actions.zoomOut())} className="btn-icon" title="Zoom Out">
            ➖
          </button>
          <span className="text-space-300 text-sm w-16 text-center">
            {Math.round(viewport.zoom * 100)}%
          </span>
          <button onClick={() => dispatch(actions.zoomIn())} className="btn-icon" title="Zoom In">
            ➕
          </button>
          <button onClick={handleFit} className="btn-icon" title="Fit whole map" disabled={canonicalDocument === null}>
            ⛶
          </button>
          <button onClick={() => dispatch(actions.resetViewport())} className="btn-icon" title="Reset View">
            🔄
          </button>
        </div>

        <div className="h-6 border-l border-space-600 mx-2" />

        {/* Theme selector */}
        <select
          value={activeTheme.id}
          onChange={(e) => dispatch(actions.setTheme(e.target.value as MapThemeId))}
          className="input w-40 text-sm"
        >
          {Object.values(MAP_THEMES).map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.name}
            </option>
          ))}
        </select>
      </div>

      {/* Generation Panel Modal */}
      <GenerationPanel
        isOpen={showGenerationPanel}
        onClose={() => setShowGenerationPanel(false)}
      />

      {/* Snapshots Panel Modal */}
      <SnapshotsPanel
        isOpen={showSnapshotsPanel}
        onClose={() => setShowSnapshotsPanel(false)}
      />

      {/* Command Palette Modal */}
      <CommandPalette
        isOpen={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        onOpenGenerate={() => setShowGenerationPanel(true)}
        onOpenSnapshots={() => setShowSnapshotsPanel(true)}
      />
    </div>
    {showPdfExport && canonicalDocument && <Suspense fallback={<div role="status" className="fixed bottom-10 right-8 z-50 bg-space-900 p-3">Loading PDF settings…</div>}>
      <MapPdfExportDialog document={canonicalDocument} deckId={activeDeckId ?? undefined} audience={exportAudience}
        onClose={() => setShowPdfExport(false)} onExport={handleExportPdf} />
    </Suspense>}
    {download && <aside role="status" aria-label="Download ready" className="fixed bottom-10 right-8 z-40 max-w-md rounded border border-space-500 bg-space-900 p-3 text-sm space-y-2">
      <p className="text-space-200">If the download did not start, use this link:</p>
      <a className="block text-cyber-blue underline break-all" href={download.url} download={download.filename}>{download.filename}</a>
      {download.text !== undefined && <details>
        <summary className="cursor-pointer text-space-200">Copy map JSON</summary>
        <label className="label mt-2" htmlFor="saved-map-json">Saved map JSON</label>
        <textarea id="saved-map-json" readOnly className="input w-full h-28 font-mono text-xs" value={download.text}
          onFocus={event => event.currentTarget.select()} />
        <p className="text-xs text-space-400">Copy this text to keep a backup or use Open → Paste JSON.</p>
      </details>}
      <button type="button" className="btn btn-secondary text-xs" onClick={() => setDownload(null)}>Dismiss download</button>
    </aside>}
    {fileError && <div role="alert" className="fixed bottom-10 left-20 right-8 z-50 flex items-center justify-between gap-3 rounded border border-amber-400 bg-space-900 p-3 text-sm text-amber-100">
      <span>{fileError}</span><button className="btn btn-secondary text-xs" onClick={() => setFileError(null)}>Dismiss</button>
    </div>}
    {fileAction === 'open' && <OpenMapDialog dirty={canonicalDirty} onCancel={() => setFileAction(null)} onOpen={prepared => {
      const viewport = canonicalViewportFor(prepared.mapBounds)
      useEditorStore.getState().loadDocumentBaseline(prepared.document)
      useEditorStore.getState().setViewport(viewport)
      dispatch(actions.setActiveTool(EditorTool.Select))
      setFileAction(null)
    }} />}
    {fileAction === 'new' && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') setFileAction(null)
    }}>
      <form role="dialog" aria-modal="true" aria-labelledby="file-action-title" className="w-full max-w-md rounded border border-space-600 bg-space-900 p-6 space-y-4" onSubmit={event => {
        event.preventDefault()
        setFileError(null)
        const name = newMapName.trim()
        if (!name) return
        if (canonicalDocument) {
          const document = createBlankCanonicalDocument(crypto.randomUUID(), name)
          useEditorStore.getState().loadDocumentBaseline(document)
          fitCanonicalBounds(exportCanonicalDeckSvg(document).mapBounds)
        } else dispatch(actions.newProject(name))
        dispatch(actions.setActiveTool(EditorTool.Select))
        setFileAction(null)
      }}>
        <h2 id="file-action-title" className="text-lg text-cyber-blue">New map</h2>
        {canonicalDirty && <p className="text-sm text-amber-300">This will replace your current map and its undo history. Download it with Save first if you want to keep it.</p>}
        <div>
          <label className="label" htmlFor="new-map-name">Map name</label>
          <input id="new-map-name" className="input" value={newMapName} autoFocus required onChange={event => setNewMapName(event.target.value)} />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => setFileAction(null)}>Cancel</button>
          <button type="submit" className="btn btn-cyber">Create map</button>
        </div>
      </form>
    </div>}
    </>
  )
}

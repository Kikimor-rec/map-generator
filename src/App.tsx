import { useEffect, useState } from 'react'
import { preserveRejectedCanonicalAutosave, serializeCanonicalAutosaveRecovery } from './store/editorDocumentController'
import { EditorProvider, useEditor } from '@store/EditorContext'
import {
  CANONICAL_AUTOSAVE_KEY,
  createBlankCanonicalDocument,
  restoreCanonicalAutosave,
  useEditorStore,
} from '@store/index'
import { EditorLayout } from '@ui/layout/EditorLayout'
import { ErrorBoundary } from '@ui/ErrorBoundary'
import { parseEditorProjectJson } from './persistence/editorProjectPersistence'
import { projectCanonicalDocumentForCanvas } from './ui/canvas/canonicalCanvasProjection'

function AppContent() {
  const { state } = useEditor()
  const [recovery, setRecovery] = useState<{ source: string; blocked: boolean } | null>(null)

  useEffect(() => {
    if (useEditorStore.getState().document !== null) return
    const autosave = localStorage.getItem(CANONICAL_AUTOSAVE_KEY)
    if (autosave) {
      const parsed = parseEditorProjectJson(autosave)
      if (parsed.ok) {
        try {
          projectCanonicalDocumentForCanvas(parsed.document)
          const restored = restoreCanonicalAutosave(useEditorStore, autosave)
          if (restored === true) return
        } catch (error) {
          console.warn('Canonical autosave cannot be rendered by this editor:', error)
        }
      }
      try {
        preserveRejectedCanonicalAutosave(localStorage, autosave)
        setRecovery({ source: autosave, blocked: false })
      } catch {
        setRecovery({ source: autosave, blocked: true })
        return
      }
    }
    const legacyAutosave = localStorage.getItem('scifi-map-autosave')
    if (legacyAutosave) {
      try {
        const parsed = JSON.parse(legacyAutosave)
        if (parsed?.project && Array.isArray(parsed.project.decks)) return
      } catch {
        // Invalid legacy data must not prevent a valid canonical bootstrap.
      }
    }
    useEditorStore.getState().bootstrapDocument(createBlankCanonicalDocument())
  }, [])

  if (recovery?.blocked) return <main className="min-h-screen bg-space-900 text-space-100 p-8 space-y-4">
    <h1 className="text-xl">Your previous map could not be opened</h1>
    <p>The original autosave is unchanged. Browser storage could not hold a recovery copy, so a new map has not replaced it.</p>
    <p>Copy the original data below before freeing browser storage, then reload the page.</p>
    <textarea aria-label="Original autosave" readOnly value={recovery.source} className="input w-full h-64 font-mono" />
  </main>

  if (!state.project) {
    return (
      <div className="flex items-center justify-center h-screen bg-space-900 text-cyber-400">
        <div className="text-xl">Loading...</div>
      </div>
    )
  }

  return <>
    {recovery && <aside role="alert" className="fixed bottom-12 left-16 z-40 max-w-lg rounded border border-amber-500 bg-space-900 p-3 text-sm text-amber-200">
      The previous autosave could not be opened. Its original data is retained in a separate recovery copy.
      <a className="underline mx-2" download="map-autosave-recovery.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(serializeCanonicalAutosaveRecovery(recovery.source))}`}>Download recovery copy</a>
      <button className="underline" onClick={() => setRecovery(null)}>Dismiss</button>
    </aside>}
    <EditorLayout />
  </>
}

function App() {
  return (
    <ErrorBoundary>
      <EditorProvider>
        <AppContent />
      </EditorProvider>
    </ErrorBoundary>
  )
}

export default App

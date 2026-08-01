import { useEffect } from 'react'
import { EditorProvider, useEditor } from '@store/EditorContext'
import {
  CANONICAL_AUTOSAVE_KEY,
  createBlankCanonicalDocument,
  restoreCanonicalAutosave,
  useEditorStore,
} from '@store/index'
import { EditorLayout } from '@ui/layout/EditorLayout'
import { ErrorBoundary } from '@ui/ErrorBoundary'
import { parseMapDocumentV2Json } from './persistence'
import { projectCanonicalDocumentForCanvas } from './ui/canvas/canonicalCanvasProjection'

function AppContent() {
  const { state } = useEditor()

  useEffect(() => {
    if (useEditorStore.getState().document !== null) return
    const autosave = localStorage.getItem(CANONICAL_AUTOSAVE_KEY)
    if (autosave) {
      const parsed = parseMapDocumentV2Json(autosave)
      if (parsed.ok) {
        try {
          projectCanonicalDocumentForCanvas(parsed.document)
          const restored = restoreCanonicalAutosave(useEditorStore, autosave)
          if (restored === true) return
        } catch (error) {
          console.warn('Canonical autosave cannot be rendered by this editor:', error)
        }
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

  if (!state.project) {
    return (
      <div className="flex items-center justify-center h-screen bg-space-900 text-cyber-400">
        <div className="text-xl">Loading...</div>
      </div>
    )
  }

  return <EditorLayout />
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

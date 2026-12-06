import { useEffect, useRef, useState } from 'react'
import type { EditorPreset } from '../../domain/editorPresets'
import { useEditorStore } from '../../store/editorStore'
import { captureCanonicalClipboard, commitCanonicalCut, readCanonicalClipboard, writeCanonicalClipboard } from '../canvas/canonicalClipboard'

function editingText(target: EventTarget | null) {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')
}

export function CanonicalClipboardControls({ onPaste, enabled }: { readonly onPaste: (preset: EditorPreset) => void; readonly enabled: boolean }) {
  const selection = useEditorStore(state => state.selection), preview = useEditorStore(state => state.preview)
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  const busyRef = useRef(false)
  const report = (error: unknown) => {
    setMessage('')
    useEditorStore.setState({ diagnostics: [{ code: 'invalid-target', message: error instanceof Error ? error.message : 'Clipboard operation failed' }] })
  }

  useEffect(() => {
    const handle = (event: ClipboardEvent) => {
      if (!enabled || event.defaultPrevented || editingText(event.target)) return
      if (event.type !== 'paste' && window.getSelection()?.toString()) return
      if (busyRef.current) { event.preventDefault(); return }
      try {
        if (!event.clipboardData) throw new Error('Browser clipboard is unavailable')
        if (event.type === 'paste') {
          event.preventDefault()
          onPaste(readCanonicalClipboard(event.clipboardData.getData('text/plain')))
          setMessage('Click the map to paste')
        } else {
          const capture = captureCanonicalClipboard(event.type === 'cut')
          event.clipboardData.setData('text/plain', capture.text)
          event.preventDefault()
          if (event.type === 'cut') commitCanonicalCut(capture)
          setMessage(event.type === 'cut' ? 'Cut. Undo restores the source.' : 'Copied')
        }
      } catch (error) { report(error) }
    }
    window.addEventListener('copy', handle)
    window.addEventListener('cut', handle)
    window.addEventListener('paste', handle)
    return () => {
      window.removeEventListener('copy', handle)
      window.removeEventListener('cut', handle)
      window.removeEventListener('paste', handle)
    }
  }, [enabled, onPaste])

  const run = async (mode: 'copy' | 'cut' | 'paste') => {
    if (busyRef.current) return
    busyRef.current = true; setBusy(true)
    try {
      if (!navigator.clipboard) throw new Error('Browser clipboard is unavailable. Use Ctrl/Cmd+C, X or V on the canvas.')
      if (mode === 'paste') {
        const { document, activeDeckId, preview } = useEditorStore.getState()
        if (!document || !activeDeckId || preview) throw new Error('Open a map and finish the current edit before pasting')
        const text = await navigator.clipboard.readText()
        const current = useEditorStore.getState()
        if (current.document !== document || current.activeDeckId !== activeDeckId || current.preview) throw new Error('The map changed while reading the clipboard. Paste again.')
        onPaste(readCanonicalClipboard(text))
        setMessage('Click the map to paste')
      } else {
        await writeCanonicalClipboard(mode === 'cut', text => navigator.clipboard.writeText(text))
        setMessage(mode === 'cut' ? 'Cut. Undo restores the source.' : 'Copied')
      }
    } catch (error) {
      report(error instanceof DOMException && error.name === 'NotAllowedError'
        ? new Error('Clipboard access was denied. The map was not changed. Use Ctrl/Cmd+C, X or V on the canvas.') : error)
    } finally { busyRef.current = false; setBusy(false) }
  }
  return <div className="flex items-center gap-1 shrink-0" aria-label="Map clipboard">
    {(['copy', 'cut', 'paste'] as const).map(mode => <button key={mode} type="button" className="btn btn-secondary text-xs"
      disabled={!enabled || busy || !!preview || mode !== 'paste' && !selection?.ids.length}
      title={`${mode === 'copy' ? 'Copy' : mode === 'cut' ? 'Cut' : 'Paste'} map objects (Ctrl/Cmd+${mode === 'copy' ? 'C' : mode === 'cut' ? 'X' : 'V'})`}
      onClick={() => void run(mode)}>{mode === 'copy' ? 'Copy' : mode === 'cut' ? 'Cut' : 'Paste'}</button>)}
    <span role="status" className="sr-only">{message}</span>
  </div>
}

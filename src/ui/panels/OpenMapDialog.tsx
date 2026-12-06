import { useEffect, useRef, useState } from 'react'
import { prepareMapFileImport, readMapFile, type PreparedMapImport } from './mapFileImport'

interface Props {
  dirty: boolean
  onCancel(): void
  onOpen(prepared: PreparedMapImport): void
}

export function OpenMapDialog({ dirty, onCancel, onOpen }: Props) {
  const [mode, setMode] = useState<'file' | 'paste'>('file')
  const [text, setText] = useState('')
  const [sourceName, setSourceName] = useState('')
  const [prepared, setPrepared] = useState<PreparedMapImport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const request = useRef({ version: 0 })
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previousFocus = document.activeElement
    const pendingRequests = request.current
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus()
    return () => {
      pendingRequests.version++
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])

  const reset = () => {
    request.current.version++
    setPrepared(null)
    setError(null)
    setReading(false)
  }
  const preview = (source: string) => {
    const result = prepareMapFileImport(source)
    setPrepared(result.ok ? result : null)
    setError(result.ok ? null : result.message)
  }

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="open-map-title"
      className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded border border-space-600 bg-space-900 p-6 space-y-4"
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') { event.preventDefault(); onCancel() }
        if (event.key !== 'Tab') return
        const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled])',
        ) ?? [])
        const first = controls[0], last = controls[controls.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }}>
      <h2 id="open-map-title" className="text-lg text-cyber-blue">Open map</h2>
      <p className="text-sm text-space-300">Choose a saved map or paste its JSON. Review it before replacing the current map.</p>
      <div className="flex gap-2">
        <button type="button" className={mode === 'file' ? 'btn btn-cyber' : 'btn btn-secondary'}
          aria-pressed={mode === 'file'} onClick={() => { reset(); setMode('file') }}>Map file</button>
        <button type="button" className={mode === 'paste' ? 'btn btn-cyber' : 'btn btn-secondary'}
          aria-pressed={mode === 'paste'} onClick={() => { reset(); setMode('paste') }}>Paste JSON</button>
      </div>
      {mode === 'file' ? <div>
        <label className="label" htmlFor="open-map-file">Saved map (.json, up to 16 MiB)</label>
        <input id="open-map-file" className="input w-full" type="file" accept=".json,application/json"
          onChange={async event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            reset()
            if (!file) return
            const currentRequest = request.current.version
            setSourceName(file.name)
            setReading(true)
            try {
              const source = await readMapFile(file)
              if (request.current.version === currentRequest) preview(source)
            } catch (error) {
              if (request.current.version === currentRequest) setError(error instanceof Error ? error.message : 'Could not read this file.')
            } finally {
              if (request.current.version === currentRequest) setReading(false)
            }
          }} />
        {reading && <p role="status" className="mt-2 text-sm text-space-300">Reading map…</p>}
      </div> : <div className="space-y-2">
        <label className="label" htmlFor="open-map-json">Map JSON</label>
        <textarea id="open-map-json" className="input w-full h-40 font-mono text-xs" value={text} spellCheck={false}
          onChange={event => { reset(); setText(event.target.value) }} />
        <button type="button" className="btn btn-secondary" disabled={!text.trim()}
          onClick={() => { setSourceName('Pasted map'); preview(text) }}>Preview map</button>
      </div>}
      {error && <p role="alert" className="rounded border border-amber-500 p-3 text-sm text-amber-200">
        {error}<span className="block mt-1">Your current map is unchanged.</span>
      </p>}
      {prepared && <div role="status" className="rounded border border-space-600 bg-space-800 p-3 space-y-1 text-sm">
        <p className="text-space-100">{prepared.summary.name}</p>
        <p className="text-space-300">{prepared.summary.decks} decks · {prepared.summary.rooms} rooms · {prepared.summary.routes} corridors</p>
        {prepared.summary.annotations > 0 && <p className="text-space-300">{prepared.summary.annotations} annotations (including GM notes)</p>}
        {prepared.summary.groups > 0 && <p className="text-space-300">{prepared.summary.groups} saved groups</p>}
        {prepared.summary.props > 0 && <p className="text-space-300">{prepared.summary.props} furniture / equipment objects</p>}
        {(prepared.summary.roomNotes > 0 || prepared.summary.notebook) && <p className="text-space-300">{prepared.summary.roomNotes} room notes{prepared.summary.notebook ? ' · GM/player notebook' : ''}</p>}
        <p className="text-xs text-space-400 break-all">{sourceName}</p>
      </div>}
      {dirty && <p className="text-sm text-amber-300">Opening a map will replace your unsaved edits and undo history. Use Save first to keep them.</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn btn-cyber" disabled={!prepared || reading} onClick={() => {
          if (!prepared || reading) return
          try { onOpen(prepared) }
          catch (error) { setError(error instanceof Error ? error.message : 'Could not open this map.') }
        }}>Open map</button>
      </div>
    </div>
  </div>
}

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

import { stableId } from '../../../domain'
import type { EditorDiagnostic } from '../../../store'
import { EditorDiagnosticBannerContent } from '../EditorDiagnosticBanner'
import {
  editorDiagnosticBannerModel,
  selectEditorDiagnosticBannerDiagnostic,
} from '../editorDiagnosticBannerModel'

function routeNoPathDiagnostic(
  repairHints: readonly ('cancel' | 'move-room')[]
): EditorDiagnostic {
  return {
    code: 'route-no-path',
    message: 'No canonical path for route corridor-edge-12: obstacle',
    commandIndex: 0,
    context: {
      deckId: stableId('deck'),
      routeId: stableId('corridor-edge-12'),
      span: { start: { x: 0, y: 0 }, end: { x: 512, y: 0 } },
      reason: 'obstacle',
      blockerEntityIds: [],
      repairHints,
    },
  }
}

describe('editor diagnostic banner model', () => {
  it('ignores unrelated editor diagnostics', () => {
    expect(editorDiagnosticBannerModel([{
      code: 'document-not-loaded',
      message: 'A document must be loaded',
    }])).toBeNull()
  })

  it.each([
    ['cancel', 'Cancel the room change.'],
    ['move-room', 'Move the room to another position.'],
  ] as const)('maps the first route repair hint %s to actionable copy', (repairHint, hint) => {
    expect(editorDiagnosticBannerModel([
      { code: 'stale-preview', message: 'Stale preview' },
      routeNoPathDiagnostic([repairHint, repairHint === 'cancel' ? 'move-room' : 'cancel']),
    ])).toEqual({
      routeId: 'corridor-edge-12',
      reason: 'obstacle',
      hint,
    })
  })

  it.each([
    ['empty', []],
    ['unsupported', ['retry' as 'cancel']],
  ] as const)('uses generic actionable copy for %s repair hints', (_, repairHints) => {
    expect(editorDiagnosticBannerModel([routeNoPathDiagnostic(repairHints)])).toEqual({
      routeId: 'corridor-edge-12',
      reason: 'obstacle',
      hint: 'Adjust the room position or cancel the change.',
    })
  })
})

describe('editor diagnostic banner selector', () => {
  it('returns the same absent value for unrelated and fresh empty diagnostics', () => {
    const unrelated = selectEditorDiagnosticBannerDiagnostic({
      diagnostics: [{ code: 'stale-preview', message: 'Stale preview' }],
    })
    const firstEmpty = selectEditorDiagnosticBannerDiagnostic({ diagnostics: [] })
    const secondEmpty = selectEditorDiagnosticBannerDiagnostic({ diagnostics: [] })

    expect(unrelated).toBeUndefined()
    expect(firstEmpty).toBe(secondEmpty)
  })

  it('returns the first applicable diagnostic reference', () => {
    const diagnostic = routeNoPathDiagnostic(['cancel'])

    expect(selectEditorDiagnosticBannerDiagnostic({
      diagnostics: [{ code: 'stale-preview', message: 'Stale preview' }, diagnostic],
    })).toBe(diagnostic)
  })
})

describe('EditorDiagnosticBanner', () => {
  it('renders the first no-path diagnostic as an assertive alert', () => {
    const diagnostics = [routeNoPathDiagnostic(['cancel', 'move-room'])]
    const model = editorDiagnosticBannerModel(diagnostics)!

    const markup = renderToStaticMarkup(<EditorDiagnosticBannerContent model={model} />)

    expect(markup).toContain('role="alert"')
    expect(markup).toContain('aria-live="assertive"')
    expect(markup).toContain('translate="no"')
    expect(markup).toContain('pointer-events-none')
    expect(markup).toContain('break-all')
    expect(markup).toContain('break-words')
    expect(markup).toContain('corridor-edge-12')
    expect(markup).toContain('obstacle')
    expect(markup).toContain('Cancel the room change.')
  })
})

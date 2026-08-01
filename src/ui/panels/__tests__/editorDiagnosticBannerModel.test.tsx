import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

import { stableId } from '../../../domain'
import type { EditorDiagnostic } from '../../../store'
import { EditorDiagnosticBanner } from '../EditorDiagnosticBanner'
import { editorDiagnosticBannerModel } from '../editorDiagnosticBannerModel'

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
})

describe('EditorDiagnosticBanner', () => {
  it('renders the first no-path diagnostic as an assertive alert', () => {
    const diagnostics = [routeNoPathDiagnostic(['cancel', 'move-room'])]

    const markup = renderToStaticMarkup(<EditorDiagnosticBanner diagnostics={diagnostics} />)

    expect(markup).toContain('role="alert"')
    expect(markup).toContain('aria-live="assertive"')
    expect(markup).toContain('corridor-edge-12')
    expect(markup).toContain('obstacle')
    expect(markup).toContain('Cancel the room change.')
  })
})

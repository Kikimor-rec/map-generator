import { z } from 'zod'

import type { MapDocumentV3 } from '../domain/mapDocumentV3'
import { migrateMapDocumentV2ToV3 } from '../domain/mapDocumentMigration'
import type { GeneratedMapImportDiagnostic } from './generatedMapImportDiagnostic'
import { importGeneratedMap } from './generatedMapImporter'
import { acceptGeneratedMapV2 } from './generatedMapV2Acceptance'

export type GeneratedMapV3Input =
  | { readonly format: 'map-json-v2'; readonly map: unknown }
  | { readonly format: 'map-json-v1'; readonly map: unknown }
  | { readonly format: 'legacy-map-json-v1'; readonly map: unknown }

export type GeneratedMapV3ImportResult =
  | { readonly success: true; readonly document: MapDocumentV3 }
  | { readonly success: false; readonly diagnostics: readonly GeneratedMapImportDiagnostic[] }

const dispatchSchema = z.strictObject({
  format: z.enum(['map-json-v2', 'map-json-v1', 'legacy-map-json-v1']),
  map: z.unknown(),
})

/** Dispatches V2 to its dedicated boundary while retaining V1 compatibility migration. */
export function importGeneratedMapToV3(input: unknown): GeneratedMapV3ImportResult {
  try {
    const tagged = dispatchSchema.safeParse(input)
    if (!tagged.success) return zodFailure(tagged.error)

    if (tagged.data.format === 'map-json-v2') {
      const result = acceptGeneratedMapV2(tagged.data.map)
      if (!result.success) {
        return {
          success: false,
          diagnostics: result.diagnostics.map(diagnostic => ({
            path: diagnostic.path === '$' ? '$' : `$.map${diagnostic.path.slice(1)}`,
            message: diagnostic.message,
          })),
        }
      }
      return { success: true, document: result.accepted.document }
    }

    const imported = importGeneratedMap(tagged.data)
    if (!imported.success) return imported
    try {
      return { success: true, document: migrateMapDocumentV2ToV3(imported.document) }
    } catch (error) {
      return {
        success: false,
        diagnostics: [{ path: '$', message: safeErrorMessage(error) }],
      }
    }
  } catch (error) {
    return {
      success: false,
      diagnostics: [{ path: '$', message: `boundary_error: ${safeErrorMessage(error)}` }],
    }
  }
}

function safeErrorMessage(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error)
  } catch {
    return 'Unknown generated map boundary error'
  }
}

function zodFailure(error: z.ZodError): GeneratedMapV3ImportResult {
  const diagnostics = error.issues.flatMap(issue => {
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map(key => ({
        path: formatPath([...issue.path, key]),
        message: issue.message,
      }))
    }
    return [{ path: formatPath(issue.path), message: issue.message }]
  })
  return { success: false, diagnostics }
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((result, part) =>
    typeof part === 'number'
      ? `${result}[${part}]`
      : `${result}.${String(part)}`,
  '$')
}

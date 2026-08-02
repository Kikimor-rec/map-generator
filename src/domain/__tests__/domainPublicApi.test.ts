import { describe, expect, it } from 'vitest'
import {
  FACILITY_COMPILER_V1,
  FACILITY_VALIDATOR_V1,
  compileFacilityEnvelopeV1,
  validateFacilityCompilerInputV1,
} from '..'
import * as domainApi from '..'

describe('domain public API', () => {
  it('does not export V3 snapshot internals', () => {
    expect(domainApi).not.toHaveProperty('createMapDocumentV3FromSnapshot')
    expect(domainApi).not.toHaveProperty('snapshotMapDocumentV3')
    expect(domainApi).not.toHaveProperty('MapDocumentV3BoundaryAccessError')
  })

  it('exports the facility compiler v1 boundary', () => {
    const input = {
      sections: [{
        id: 'section-a',
        geometry: {
          polygons: [{
            outer: [
              { x: 0, y: 0 },
              { x: 256, y: 0 },
              { x: 256, y: 256 },
              { x: 0, y: 256 },
            ],
            holes: [],
          }],
        },
      }],
      connections: [],
    }

    expect(FACILITY_COMPILER_V1.version).toBe(1)
    expect(FACILITY_VALIDATOR_V1.maxRoutePoints).toBe(8_192)
    expect(validateFacilityCompilerInputV1(input)).toEqual({
      origin: { x: 0, y: 0 },
      width: 1,
      height: 1,
    })
    expect(compileFacilityEnvelopeV1(input).polygons).toHaveLength(1)
  })
})

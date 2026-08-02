import { describe, expect, it } from 'vitest'
import {
  compileFacilityEnvelopeV1,
  FACILITY_COMPILER_V1,
  FacilityCompilerError,
  validateFacilityCompilerInputV1,
  type FacilityCompilerInput,
} from '../facilityEnvelopeCompiler'
import type { MultiPolygon, Ring } from '../../geometry/types'

const U = 256

const rectangle = (
  x: number,
  y: number,
  width: number,
  height: number,
): MultiPolygon => ({
  polygons: [{
    outer: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ],
    holes: [],
  }],
})

const inputFor = (geometry: MultiPolygon): FacilityCompilerInput => ({
  sections: [{ id: 'section-a', geometry }],
  connections: [],
})

function expectCompilerCode(input: FacilityCompilerInput, code: string): void {
  try {
    validateFacilityCompilerInputV1(input)
  } catch (error) {
    expect(error).toBeInstanceOf(FacilityCompilerError)
    expect((error as FacilityCompilerError).code).toBe(code)
    return
  }

  throw new Error(`Expected ${code}`)
}

describe('facility compiler v1 input contract', () => {
  it('accepts one aligned orthogonal section', () => {
    expect(validateFacilityCompilerInputV1({
      sections: [{ id: 'section-a', geometry: rectangle(0, 0, 1024, 512) }],
      connections: [],
    })).toEqual({ origin: { x: 0, y: 0 }, width: 4, height: 2 })
  })

  it('derives checked bounds with a negative origin', () => {
    expect(validateFacilityCompilerInputV1(inputFor(
      rectangle(-2 * U, -U, 3 * U, 2 * U),
    ))).toEqual({ origin: { x: -2 * U, y: -U }, width: 3, height: 2 })
  })

  it('rejects off-lattice geometry before allocation', () => {
    expect(() => validateFacilityCompilerInputV1(inputFor(
      rectangle(1, 0, 1024, 512),
    ))).toThrow('facility-compiler-off-lattice')
  })

  it('rejects diagonal edges with a stable code', () => {
    expectCompilerCode(inputFor({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 2 * U, y: U },
          { x: 2 * U, y: 2 * U },
          { x: 0, y: 2 * U },
        ],
      }],
    }), 'facility-compiler-diagonal-edge')
  })

  it('rejects self-intersecting rings with a stable code', () => {
    const selfIntersecting: Ring = [
      { x: 0, y: 0 },
      { x: 3 * U, y: 0 },
      { x: 3 * U, y: 3 * U },
      { x: U, y: 3 * U },
      { x: U, y: -U },
      { x: 2 * U, y: -U },
      { x: 2 * U, y: 2 * U },
      { x: 0, y: 2 * U },
    ]

    expectCompilerCode(inputFor({
      polygons: [{ outer: selfIntersecting }],
    }), 'facility-compiler-self-intersection')
  })

  it('rejects axis bounds over budget before allocation', () => {
    expectCompilerCode(
      inputFor(rectangle(0, 0, 4097 * U, U)),
      'facility-compiler-axis-budget',
    )
  })

  it('rejects mask area over budget before allocation', () => {
    expectCompilerCode(
      inputFor(rectangle(0, 0, 4096 * U, 1025 * U)),
      'facility-compiler-area-budget',
    )
  })

  it('rejects excessive ring bookkeeping before allocating segments', () => {
    const left = { x: 0, y: 0 }
    const right = { x: U, y: 0 }
    const excessiveRing: Ring = Array.from(
      { length: 600_000 },
      (_, index) => index % 2 === 0 ? left : right,
    )

    expectCompilerCode(inputFor({
      polygons: [{ outer: excessiveRing }],
    }), 'facility-compiler-live-storage-budget')
  })

  it('rejects source parts connected only at a corner', () => {
    expectCompilerCode(inputFor({
      polygons: [
        rectangle(0, 0, U, U).polygons[0],
        rectangle(U, U, U, U).polygons[0],
      ],
    }), 'facility-compiler-disconnected-source')
  })

  it('publishes the versioned allocation contract', () => {
    expect(FACILITY_COMPILER_V1).toEqual({
      version: 1,
      latticeUnits: 256,
      maxAxisCells: 4096,
      maxAreaCells: 4_194_304,
      maxLiveBytes: 32 * 1024 * 1024,
    })
  })
})

describe('facility compiler v1 mask-to-vector output', () => {
  it('merges edge-touching sections into one exact canonical ring', () => {
    expect(compileFacilityEnvelopeV1({
      sections: [
        { id: 'left', geometry: rectangle(0, 0, 2 * U, 2 * U) },
        { id: 'right', geometry: rectangle(2 * U, 0, 2 * U, 2 * U) },
      ],
      connections: [],
    })).toEqual({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 4 * U, y: 0 },
          { x: 4 * U, y: 2 * U },
          { x: 0, y: 2 * U },
        ],
        holes: [],
      }],
    })
  })

  it('emits exact canonical coordinates from a negative origin', () => {
    expect(compileFacilityEnvelopeV1(inputFor(
      rectangle(-2 * U, -U, 3 * U, 2 * U),
    ))).toEqual({
      polygons: [{
        outer: [
          { x: -2 * U, y: -U },
          { x: U, y: -U },
          { x: U, y: U },
          { x: -2 * U, y: U },
        ],
        holes: [],
      }],
    })
  })

  it('preserves a lattice-aligned hole with canonical winding', () => {
    const ring: MultiPolygon = {
      polygons: [{
        outer: [
          { x: 0, y: 0 }, { x: 4 * U, y: 0 },
          { x: 4 * U, y: 4 * U }, { x: 0, y: 4 * U },
        ],
        holes: [[
          { x: U, y: U }, { x: U, y: 3 * U },
          { x: 3 * U, y: 3 * U }, { x: 3 * U, y: U },
        ]],
      }],
    }

    expect(compileFacilityEnvelopeV1({
      sections: [{ id: 'ring', geometry: ring }],
      connections: [],
    })).toEqual(ring)
  })

  it('is byte-identical under source permutation', () => {
    const left = { id: 'left', geometry: rectangle(-2 * U, 0, 2 * U, 2 * U) }
    const right = { id: 'right', geometry: rectangle(0, 0, 2 * U, 2 * U) }
    const first = compileFacilityEnvelopeV1({ sections: [left, right], connections: [] })
    const second = compileFacilityEnvelopeV1({ sections: [right, left], connections: [] })

    expect(JSON.stringify(first)).toBe(JSON.stringify(second))
  })

  it('is byte-identical across repeated runs', () => {
    const input = {
      sections: [
        { id: 'lower', geometry: rectangle(0, 2 * U, 2 * U, U) },
        { id: 'upper', geometry: rectangle(0, 0, U, 2 * U) },
      ],
      connections: [],
    }

    expect(JSON.stringify(compileFacilityEnvelopeV1(input))).toBe(
      JSON.stringify(compileFacilityEnvelopeV1(input)),
    )
  })

  it('compiles a coincident shared-boundary connection without adding a seam', () => {
    expect(compileFacilityEnvelopeV1({
      sections: [
        { id: 'left', geometry: rectangle(0, 0, 2 * U, 2 * U) },
        { id: 'right', geometry: rectangle(2 * U, 0, 2 * U, 2 * U) },
      ],
      connections: [{
        id: 'shared-boundary',
        geometry: rectangle(U, 0, 2 * U, 2 * U),
      }],
    })).toEqual({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 4 * U, y: 0 },
          { x: 4 * U, y: 2 * U },
          { x: 0, y: 2 * U },
        ],
        holes: [],
      }],
    })
  })

  it('keeps corner-touching sources as deterministically ordered polygons', () => {
    expect(compileFacilityEnvelopeV1({
      sections: [
        { id: 'lower-right', geometry: rectangle(U, U, U, U) },
        { id: 'upper-left', geometry: rectangle(0, 0, U, U) },
      ],
      connections: [],
    })).toEqual({
      polygons: [
        {
          outer: [
            { x: 0, y: 0 }, { x: U, y: 0 },
            { x: U, y: U }, { x: 0, y: U },
          ],
          holes: [],
        },
        {
          outer: [
            { x: U, y: U }, { x: 2 * U, y: U },
            { x: 2 * U, y: 2 * U }, { x: U, y: 2 * U },
          ],
          holes: [],
        },
      ],
    })
  })
})

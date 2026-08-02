import type { MultiPolygon } from '../../geometry/types'
import type { FacilityCompilerInput } from '../facilityEnvelopeCompiler'

const U = 256

function rectangle(x: number, y: number, width: number, height: number): MultiPolygon {
  return {
    polygons: [{
      outer: [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ],
      holes: [],
    }],
  }
}

interface CompilerGold {
  readonly input: FacilityCompilerInput
  readonly expectedGeometry: MultiPolygon
  readonly expectedComponents: number
  readonly expectedHoles: number
  readonly expectedLinkSourceIds: readonly string[]
}

const stationLinkSourceIds = [
  'station-sealed-neck-west',
  'station-covered-link-east',
  'station-exposed-link-north',
  'station-buried-link-south',
] as const

export const stationRingSpokeCompilerGold: CompilerGold = {
  input: {
    sections: [
      {
        id: 'station-ring',
        geometry: {
          polygons: [{
            outer: rectangle(0, 0, 12 * U, 12 * U).polygons[0].outer,
            holes: [rectangle(3 * U, 3 * U, 6 * U, 6 * U).polygons[0].outer],
          }],
        },
      },
      { id: 'station-hub', geometry: rectangle(5 * U, 5 * U, 2 * U, 2 * U) },
    ],
    connections: [
      { id: stationLinkSourceIds[0], geometry: rectangle(2 * U, 5 * U, 3 * U, 2 * U) },
      { id: stationLinkSourceIds[1], geometry: rectangle(7 * U, 5 * U, 3 * U, 2 * U) },
      { id: stationLinkSourceIds[2], geometry: rectangle(5 * U, 2 * U, 2 * U, 3 * U) },
      { id: stationLinkSourceIds[3], geometry: rectangle(5 * U, 7 * U, 2 * U, 3 * U) },
    ],
  },
  expectedGeometry: {
    polygons: [{
      outer: [
        { x: 0, y: 0 }, { x: 12 * U, y: 0 },
        { x: 12 * U, y: 12 * U }, { x: 0, y: 12 * U },
      ],
      holes: [
        [{ x: 3 * U, y: 3 * U }, { x: 3 * U, y: 5 * U }, { x: 5 * U, y: 5 * U }, { x: 5 * U, y: 3 * U }],
        [{ x: 3 * U, y: 7 * U }, { x: 3 * U, y: 9 * U }, { x: 5 * U, y: 9 * U }, { x: 5 * U, y: 7 * U }],
        [{ x: 7 * U, y: 3 * U }, { x: 7 * U, y: 5 * U }, { x: 9 * U, y: 5 * U }, { x: 9 * U, y: 3 * U }],
        [{ x: 7 * U, y: 7 * U }, { x: 7 * U, y: 9 * U }, { x: 9 * U, y: 9 * U }, { x: 9 * U, y: 7 * U }],
      ],
    }],
  },
  expectedComponents: 1,
  expectedHoles: 4,
  expectedLinkSourceIds: stationLinkSourceIds,
}

const outpostLinkSourceIds = [
  'outpost-sealed-neck-landing',
  'outpost-covered-link-habitat',
  'outpost-exposed-link-yard',
  'outpost-buried-link-power',
] as const

export const outpostModuleCompilerGold: CompilerGold = {
  input: {
    sections: Array.from({ length: 5 }, (_, index) => ({
      id: `outpost-module-${index}`,
      geometry: rectangle(index * 5 * U, 0, 3 * U, 4 * U),
    })),
    connections: outpostLinkSourceIds.map((id, index) => ({
      id,
      geometry: rectangle((index * 5 + 3) * U, U, 2 * U, 2 * U),
    })),
  },
  expectedGeometry: {
    polygons: [{
      outer: [
        { x: 0, y: 0 },
        { x: 3 * U, y: 0 }, { x: 3 * U, y: U }, { x: 5 * U, y: U },
        { x: 5 * U, y: 0 }, { x: 8 * U, y: 0 }, { x: 8 * U, y: U }, { x: 10 * U, y: U },
        { x: 10 * U, y: 0 }, { x: 13 * U, y: 0 }, { x: 13 * U, y: U }, { x: 15 * U, y: U },
        { x: 15 * U, y: 0 }, { x: 18 * U, y: 0 }, { x: 18 * U, y: U }, { x: 20 * U, y: U },
        { x: 20 * U, y: 0 }, { x: 23 * U, y: 0 }, { x: 23 * U, y: 4 * U },
        { x: 20 * U, y: 4 * U }, { x: 20 * U, y: 3 * U }, { x: 18 * U, y: 3 * U },
        { x: 18 * U, y: 4 * U }, { x: 15 * U, y: 4 * U }, { x: 15 * U, y: 3 * U }, { x: 13 * U, y: 3 * U },
        { x: 13 * U, y: 4 * U }, { x: 10 * U, y: 4 * U }, { x: 10 * U, y: 3 * U }, { x: 8 * U, y: 3 * U },
        { x: 8 * U, y: 4 * U }, { x: 5 * U, y: 4 * U }, { x: 5 * U, y: 3 * U }, { x: 3 * U, y: 3 * U },
        { x: 3 * U, y: 4 * U }, { x: 0, y: 4 * U },
      ],
      holes: [],
    }],
  },
  expectedComponents: 1,
  expectedHoles: 0,
  expectedLinkSourceIds: outpostLinkSourceIds,
}

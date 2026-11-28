import type { CloudPreset } from '../types'

const p = (
  linearTerm: number,
  constantTerm: number,
  expTerm = 0,
  exponent = 0
) => ({ expTerm, exponent, linearTerm, constantTerm })

export const PRESETS: readonly CloudPreset[] = [
  {
    id: 'cumulus',
    name: 'Cumulus',
    latin: 'Cumulus humilis',
    family: 'low',
    familyLabel: 'Low cloud',
    baseM: 600,
    topM: 2400,
    startM: 430,
    coverage: 0.4,
    hazard: 0,
    windMps: 7,
    accent: '#ffcf87',
    blurb: 'Fair-weather puffs with flat bases.',
    detail:
      'Rising thermals condense at the lifting condensation level, so every cumulus in a field shares the same flat base. Tops rarely pass 3 km. If they keep growing after noon, the sky is loading a cumulonimbus.',
    weatherRepeat: 140,
    weatherVelocity: [0.00016, 0.00003],
    layers: [
      {
        channel: 'r',
        altitude: 900,
        height: 950,
        densityScale: 0.24,
        shapeAmount: 0.95,
        shapeDetailAmount: 1,
        weatherExponent: 1.15,
        shapeAlteringBias: 0.35,
        coverageFilterWidth: 0.6,
        densityProfile: p(0.75, 0.25),
        shadow: true
      }
    ]
  },
  {
    id: 'stratocumulus',
    name: 'Stratocumulus',
    latin: 'Stratocumulus cumulogenitus',
    family: 'low',
    familyLabel: 'Low cloud',
    baseM: 500,
    topM: 2000,
    startM: 760,
    coverage: 0.66,
    hazard: 0,
    windMps: 12,
    accent: '#d8c3a5',
    blurb: 'A lumpy sheet of low cloud. Sunset\u2019s favourite.',
    detail:
      'Broken enough to let sun through, dense enough to grey the day. Bases sit at 0.5\u20132 km; the layer is often only a few hundred metres deep. Light turbulence, no lightning.',
    weatherRepeat: 190,
    weatherVelocity: [0.0002, 0.00004],
    layers: [
      {
        channel: 'r',
        altitude: 700,
        height: 650,
        densityScale: 0.36,
        shapeAmount: 0.55,
        shapeDetailAmount: 0.9,
        weatherExponent: 0.8,
        shapeAlteringBias: 0.2,
        coverageFilterWidth: 0.78,
        densityProfile: p(0.7, 0.3),
        shadow: true
      }
    ]
  },
  {
    id: 'stratus',
    name: 'Stratus',
    latin: 'Stratus nebulosus',
    family: 'low',
    familyLabel: 'Low cloud',
    baseM: 0,
    topM: 700,
    startM: 260,
    coverage: 0.95,
    hazard: 1,
    windMps: 15,
    accent: '#a8b2ba',
    blurb: 'Featureless grey. Fog that lifted.',
    detail:
      'A single, flat, shadowless layer. Bases can touch the ground as fog; drizzle falls from the thicker patches. Expect poor visibility, not electricity.',
    weatherRepeat: 120,
    weatherVelocity: [0.00024, 0.00005],
    layers: [
      {
        channel: 'r',
        altitude: 220,
        height: 380,
        densityScale: 0.52,
        shapeAmount: 0.16,
        shapeDetailAmount: 0.22,
        weatherExponent: 0.6,
        shapeAlteringBias: 0,
        coverageFilterWidth: 1,
        densityProfile: p(0.15, 0.85),
        shadow: false
      }
    ]
  },
  {
    id: 'altocumulus',
    name: 'Altocumulus',
    latin: 'Altocumulus stratiformis',
    family: 'mid',
    familyLabel: 'Mid cloud',
    baseM: 2400,
    topM: 6000,
    startM: 2950,
    coverage: 0.48,
    hazard: 0,
    windMps: 21,
    accent: '#9fe3d3',
    blurb: 'A mackerel sky: rippled patches of mid-level cloud.',
    detail:
      'Rounded patches or rolls at 2\u20136 km, made of water droplets. The mackerel pattern means moisture and instability aloft; it often precedes a front by a day.',
    weatherRepeat: 320,
    weatherVelocity: [0.00026, 0.00007],
    layers: [
      {
        channel: 'r',
        altitude: 3300,
        height: 780,
        densityScale: 0.13,
        shapeAmount: 0.8,
        shapeDetailAmount: 0.7,
        weatherExponent: 1.55,
        shapeAlteringBias: 0.5,
        coverageFilterWidth: 0.42,
        densityProfile: p(0.6, 0.4),
        shadow: false
      }
    ]
  },
  {
    id: 'cirrus',
    name: 'Cirrus',
    latin: 'Cirrus uncinus',
    family: 'high',
    familyLabel: 'High cloud',
    baseM: 7000,
    topM: 12000,
    startM: 7600,
    coverage: 0.56,
    hazard: 0,
    windMps: 34,
    accent: '#b9c8ff',
    blurb: 'Ice-crystal wisps, combed by the jet stream.',
    detail:
      'At 7\u201312 km it is cold enough for ice, not droplets. Winds shear the crystals into hooks and streaks. Fair weather now, but thickening cirrus is often the first sign of an approaching front.',
    weatherRepeat: 260,
    weatherVelocity: [0.00032, 0.0001],
    layers: [
      {
        channel: 'r',
        altitude: 8600,
        height: 950,
        densityScale: 0.022,
        shapeAmount: 0.36,
        shapeDetailAmount: 0,
        weatherExponent: 0.95,
        shapeAlteringBias: 0.5,
        coverageFilterWidth: 0.9,
        densityProfile: p(0.8, 0.2),
        shadow: false
      }
    ]
  },
  {
    id: 'cumulonimbus',
    name: 'Cumulonimbus',
    latin: 'Cumulonimbus capillatus',
    family: 'multi',
    familyLabel: 'Low to high \u2014 dangerous',
    baseM: 600,
    topM: 12000,
    startM: 1500,
    coverage: 0.86,
    hazard: 2,
    windMps: 29,
    accent: '#ff7a6b',
    blurb: 'A thunderstorm engine. Do not fly into it.',
    detail:
      'Base near 1 km, summit past 12 km, and an anvil spreading at the tropopause \u2014 60,000\u201370,000 ft in the tropics. Updrafts, hail, icing, lightning and violent turbulence. Airliners route around the core.',
    weatherRepeat: 165,
    weatherVelocity: [0.00028, 0.00008],
    layers: [
      {
        channel: 'r',
        altitude: 800,
        height: 8200,
        densityScale: 0.5,
        shapeAmount: 0.8,
        shapeDetailAmount: 1,
        weatherExponent: 1.25,
        shapeAlteringBias: 0.55,
        coverageFilterWidth: 0.45,
        densityProfile: p(0.75, 0.25),
        shadow: true
      },
      {
        channel: 'r',
        altitude: 9000,
        height: 2600,
        densityScale: 0.05,
        shapeAmount: 0.45,
        shapeDetailAmount: 0.35,
        weatherExponent: 0.7,
        shapeAlteringBias: 0.5,
        coverageFilterWidth: 0.8,
        densityProfile: p(0.5, 0.5),
        shadow: false
      }
    ]
  },
  {
    id: 'mixed',
    name: 'Mixed sky',
    latin: 'Cumulus, altocumulus, cirrus',
    family: 'multi',
    familyLabel: 'All three floors',
    baseM: 500,
    topM: 12000,
    startM: 900,
    coverage: 0.5,
    hazard: 1,
    windMps: 14,
    accent: '#d6c6ff',
    blurb: 'All three floors in one sky.',
    detail:
      'Cumulus below, altocumulus between, cirrus above. A real sky is a stack like this: each layer sits where its own temperature and humidity allow condensation.',
    weatherRepeat: 180,
    weatherVelocity: [0.0002, 0.00005],
    layers: [
      {
        channel: 'r',
        altitude: 820,
        height: 900,
        densityScale: 0.18,
        shapeAmount: 1,
        shapeDetailAmount: 1,
        weatherExponent: 1.1,
        shapeAlteringBias: 0.35,
        coverageFilterWidth: 0.6,
        densityProfile: p(0.75, 0.25),
        shadow: true
      },
      {
        channel: 'g',
        altitude: 3300,
        height: 620,
        densityScale: 0.08,
        shapeAmount: 0.75,
        shapeDetailAmount: 0.8,
        weatherExponent: 1.5,
        shapeAlteringBias: 0.5,
        coverageFilterWidth: 0.45,
        densityProfile: p(0.6, 0.4),
        shadow: false
      },
      {
        channel: 'b',
        altitude: 8200,
        height: 780,
        densityScale: 0.014,
        shapeAmount: 0.35,
        shapeDetailAmount: 0,
        weatherExponent: 1,
        shapeAlteringBias: 0.5,
        coverageFilterWidth: 0.85,
        densityProfile: p(0.8, 0.2),
        shadow: false
      }
    ]
  }
] as const

export const DEFAULT_PRESET_ID = 'cumulus'

export function getPreset(id: string): CloudPreset {
  return PRESETS.find(preset => preset.id === id) ?? PRESETS[0]
}

export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'] as const

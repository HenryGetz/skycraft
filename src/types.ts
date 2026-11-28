export type Quality = 'low' | 'medium' | 'high' | 'ultra'

export type CloudFamily = 'low' | 'mid' | 'high' | 'multi'

export type CloudTypeId =
  | 'cumulus'
  | 'stratocumulus'
  | 'stratus'
  | 'altocumulus'
  | 'cirrus'
  | 'cumulonimbus'
  | 'mixed'

export type CameraMode = 'chase' | 'basket'

export interface DensityProfileSpec {
  expTerm: number
  exponent: number
  linearTerm: number
  constantTerm: number
}

export interface CloudLayerSpec {
  channel: 'r' | 'g' | 'b' | 'a'
  altitude: number
  height: number
  densityScale: number
  shapeAmount: number
  shapeDetailAmount: number
  weatherExponent: number
  shapeAlteringBias: number
  coverageFilterWidth: number
  densityProfile: DensityProfileSpec
  shadow: boolean
}

export interface CloudPreset {
  id: CloudTypeId
  name: string
  latin: string
  family: CloudFamily
  familyLabel: string
  baseM: number
  topM: number
  startM: number
  coverage: number
  hazard: 0 | 1 | 2
  windMps: number
  accent: string
  blurb: string
  detail: string
  layers: CloudLayerSpec[]
  weatherRepeat: number
  weatherVelocity: [number, number]
}

export interface FlightSnapshot {
  altitudeM: number
  altitudeFt: number
  speedMps: number
  headingDeg: number
  inCloud: number
  storm: number
  windMps: number
  fps: number
  flashKey: number
  lightning: number
}

export interface FlightRuntime extends FlightSnapshot {
  east: number
  north: number
  heading: number
  bank: number
  pitch: number
  targetAltitude: number | null
  strikeTimer: number
  still: boolean
}

export interface HudProps {
  preset: CloudPreset
  presets: readonly CloudPreset[]
  snapshot: FlightSnapshot
  quality: Quality
  cameraMode: CameraMode
  onSelectPreset: (id: CloudTypeId) => void
  onQualityChange: (quality: Quality) => void
}

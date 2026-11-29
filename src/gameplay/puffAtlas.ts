import {
  CanvasTexture,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter
} from 'three'

export const PUFF_TILES = 4

const ATLAS_SIZE = 512
const TILE_SIZE = ATLAS_SIZE / 2
// Bilinear sampling of neighbouring tiles must never pick up a stray texel.
const BORDER = 6
const OCTAVES = 5
const LACUNARITY = 2
const GAIN = 0.5

type PuffSpec = {
  /** Half extent of the puff envelope along local x, in tile half-widths. */
  halfW: number
  halfH: number
  angle: number
  freqX: number
  freqY: number
  warp: number
  /** Radial stiffness of the silhouette; higher cuts a firmer rim. */
  thickness: number
  rough: number
  feather: number
  minLite: number
  /** Local y of the flat underside, 2 disables it. */
  baseCut: number
  seed: number
}

const SPECS: readonly PuffSpec[] = [
  // 0: round billowing cumulus, lumpy cauliflower silhouette, several inner lobes.
  { halfW: 0.72, halfH: 0.7, angle: 0, freqX: 4.2, freqY: 4.2, warp: 1.1,
    thickness: 1.5, rough: 0.62, feather: 0.2, minLite: 0.5, baseCut: 2, seed: 17 },
  // 1: soft shelf puff: broad, slightly flat underside, feathery crown.
  { halfW: 0.76, halfH: 0.66, angle: 0, freqX: 4.6, freqY: 5.6, warp: 1,
    thickness: 1.6, rough: 0.5, feather: 0.2, minLite: 0.5, baseCut: 0.8, seed: 71 },
  // 2: tall dome for a rising storm tower.
  { halfW: 0.66, halfH: 0.72, angle: 0, freqX: 4, freqY: 4.2, warp: 1.1,
    thickness: 1.5, rough: 0.6, feather: 0.2, minLite: 0.5, baseCut: 2, seed: 131 },
  // 3: airy wisp, a couple of soft tendrils instead of a stone rim.
  { halfW: 0.74, halfH: 0.68, angle: 0.4, freqX: 3.2, freqY: 3.6, warp: 1.4,
    thickness: 1.3, rough: 0.45, feather: 0.18, minLite: 0.42, baseCut: 2, seed: 211 }
]

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const a = hash2(xi, yi, seed)
  const b = hash2(xi + 1, yi, seed)
  const c = hash2(xi, yi + 1, seed)
  const d = hash2(xi + 1, yi + 1, seed)
  const top = a + (b - a) * u
  const bottom = c + (d - c) * u
  return top + (bottom - top) * v
}

function fbm(x: number, y: number, seed: number): number {
  let amp = 1
  let freq = 1
  let sum = 0
  let norm = 0
  for (let i = 0; i < OCTAVES; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 131)
    norm += amp
    amp *= GAIN
    freq *= LACUNARITY
  }
  return sum / norm
}

function tileAlpha(spec: PuffSpec, lx: number, ly: number): number {
  if (lx < BORDER || ly < BORDER || lx >= TILE_SIZE - BORDER || ly >= TILE_SIZE - BORDER) return 0

  const px = ((lx + 0.5) / TILE_SIZE) * 2 - 1
  const py = ((ly + 0.5) / TILE_SIZE) * 2 - 1
  const cos = Math.cos(spec.angle)
  const sin = Math.sin(spec.angle)
  const rx = (px * cos + py * sin) / spec.halfW
  const ry = (-px * sin + py * cos) / spec.halfH
  const radius = Math.sqrt(rx * rx + ry * ry)

  const nx = rx * spec.freqX
  const ny = ry * spec.freqY
  // One cheap domain warp: two low-frequency value-noise pulls.
  const wx = valueNoise(nx * 0.5 + 3.7, ny * 0.5 + 1.9, spec.seed + 101)
  const wy = valueNoise(nx * 0.5 + 8.1, ny * 0.5 + 5.3, spec.seed + 211)
  const coarse = fbm(nx + (wx - 0.5) * spec.warp, ny + (wy - 0.5) * spec.warp, spec.seed)
  const fine = fbm(nx * 2.2 + (wx - 0.5) * 2.4 + 17.1, ny * 2.2 + (wy - 0.5) * 2.4 + 9.4, spec.seed + 977)
  const lobe = fbm(nx * 0.6 + 31.3, ny * 0.6 + 12.9, spec.seed + 613)

  // Signed field: positive inside the puff, noise-perturbed so the rim breaks
  // into lumps and tendrils instead of following the ellipse.
  let field = (1 - radius) * spec.thickness
  field += (coarse - 0.5) * spec.rough + (fine - 0.5) * spec.feather
  field -= smoothstep(spec.baseCut - 0.06, spec.baseCut + 0.06, ry) * 2
  // Feather the silhouette: a narrow hard band is what made close puffs read
  // as cut paper. The window is wide (0.3 in field units) and the radial mask
  // below takes the alpha to exactly zero before the quad border.
  const edge = smoothstep(-0.12, 0.22, field)
  if (edge <= 0) return 0

  const density = spec.minLite + (1 - spec.minLite) * smoothstep(0.3, 0.78, lobe)
  // Guarantees the sprite never touches its quad edge, in any direction.
  const rim = 1 - smoothstep(0.70, 0.98, radius)
  const a = edge * density * rim
  return a <= 0.004 ? 0 : Math.round(a * 255)
}

export function createPuffAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_SIZE
  canvas.height = ATLAS_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas context unavailable')

  const image = ctx.createImageData(ATLAS_SIZE, ATLAS_SIZE)
  const data = image.data
  for (let tile = 0; tile < PUFF_TILES; tile++) {
    const ox = (tile % 2) * TILE_SIZE
    const oy = Math.floor(tile / 2) * TILE_SIZE
    const spec = SPECS[tile]
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const i = ((oy + y) * ATLAS_SIZE + ox + x) * 4
        data[i] = 255
        data[i + 1] = 255
        data[i + 2] = 255
        data[i + 3] = tileAlpha(spec, x, y)
      }
    }
  }
  ctx.putImageData(image, 0, 0)

  const texture = new CanvasTexture(canvas)
  texture.generateMipmaps = true
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.wrapS = ClampToEdgeWrapping
  texture.wrapT = ClampToEdgeWrapping
  texture.needsUpdate = true
  return texture
}

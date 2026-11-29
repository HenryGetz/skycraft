import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three'

/**
 * Pre-baked noise atlases. Everything that used to run FBM per pixel (sky
 * backdrop clouds, water ripples) samples one of these textures instead: the
 * cost is one to two taps, no procedural maths, and the mip chain lets the
 * hardware average distant detail instead of stippling.
 */

const SIZE = 512

/** Seamless cyclic lattice hash: indices wrap at `period`. */
function cyclic(x: number, z: number, period: number, seed: number): number {
  const ix = ((x % period) + period) % period
  const iz = ((z % period) + period) % period
  let h = Math.imul(ix, 1597334677) ^ Math.imul(iz, 3812015801) ^ Math.imul(seed, 2246822519)
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h ^= h >>> 13
  h = Math.imul(h, 3266489917)
  h ^= h >>> 16
  return (h >>> 8) / 16777215
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/** One octave of seamless value noise; `x`/`z` in lattice units. */
function octave(x: number, z: number, period: number, seed: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = fade(x - ix)
  const fz = fade(z - iz)
  const a = cyclic(ix, iz, period, seed)
  const b = cyclic(ix + 1, iz, period, seed)
  const c = cyclic(ix, iz + 1, period, seed)
  const d = cyclic(ix + 1, iz + 1, period, seed)
  const top = a + (b - a) * fx
  const bottom = c + (d - c) * fx
  return top + (bottom - top) * fz
}

function writeTexture(data: Uint8Array, size: number, sample: (x: number, z: number) => [number, number, number]): void {
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = sample(x, z)
      const index = (z * size + x) * 3
      data[index] = Math.max(0, Math.min(255, Math.round(r * 255)))
      data[index + 1] = Math.max(0, Math.min(255, Math.round(g * 255)))
      data[index + 2] = Math.max(0, Math.min(255, Math.round(b * 255)))
    }
  }
}

function toTexture(data: Uint8Array, size: number): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (context == null) throw new Error('missing 2d context')
  const image = context.createImageData(size, size)
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    image.data[pixel * 4] = data[pixel * 3]
    image.data[pixel * 4 + 1] = data[pixel * 3 + 1]
    image.data[pixel * 4 + 2] = data[pixel * 3 + 2]
    image.data[pixel * 4 + 3] = 255
  }
  context.putImageData(image, 0, 0)

  const texture = new CanvasTexture(canvas)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

/**
 * Sky backdrop clouds: R = broad cumulus field, G = finer breakup, B = thin
 * high wisps. Sampling R and G at two scales gives a soft layered look without
 * any per-pixel noise.
 */
export function createCloudTexture(): Texture {
  const data = new Uint8Array(SIZE * SIZE * 3)
  writeTexture(data, SIZE, (x, z) => {
    const u = (x / SIZE) * 4
    const v = (z / SIZE) * 4
    const broad = octave(u, v, 4, 7) * 0.6 + octave(u * 2, v * 2, 8, 11) * 0.3
    const fine = octave(u * 4, v * 4, 16, 13) * 0.5 + octave(u * 8, v * 8, 32, 17) * 0.3
    // Periods must equal the lattice cells across the sheet (4 * multiplier),
    // otherwise the channel wraps at a different rate and paints a seam.
    const wisp = octave(u * 1.5, v * 3, 6, 19) * 0.7 + octave(u * 6, v * 12, 24, 23) * 0.3
    const broadN = Math.min(1, Math.max(0, (broad - 0.42) / 0.42))
    const fineN = Math.min(1, Math.max(0, (fine - 0.46) / 0.4))
    const wispN = Math.min(1, Math.max(0, (wisp - 0.52) / 0.36))
    return [broadN, fineN, wispN]
  })
  return toTexture(data, SIZE)
}

/**
 * Water ripple gradients: R/G hold the surface slope in x/z around 0.5, B the
 * foam mask. Mipmaps keep the far plane from turning into a moire grid.
 */
export function createRippleTexture(): Texture {
  const data = new Uint8Array(SIZE * SIZE * 3)
  const epsilon = 1 / SIZE
  writeTexture(data, SIZE, (x, z) => {
    const u = (x / SIZE) * 8
    const v = (z / SIZE) * 8
    const height = (a: number, b: number) =>
      octave(a, b, 8, 31) * 0.55 + octave(a * 2, b * 2, 16, 37) * 0.3 + octave(a * 4, b * 4, 32, 41) * 0.15
    const dx = (height(u + epsilon * 8, v) - height(u - epsilon * 8, v)) * 3.2
    const dz = (height(u, v + epsilon * 8) - height(u, v - epsilon * 8)) * 3.2
    const foam = Math.max(0, Math.min(1, height(u * 0.5, v * 0.5) * 1.4 - 0.5))
    return [0.5 + dx, 0.5 + dz, foam]
  })
  return toTexture(data, SIZE)
}

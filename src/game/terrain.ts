/**
 * CPU twin of src/scene/Terrain.tsx. The visual surface and the collision
 * surface must be the same field, so the noise, the scroll and the height
 * mapping are copied literally from the shader.
 */

const PLANE_CENTRE_Y = 6000

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

function noise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy)
  const b = hash(ix + 1, iy)
  const c = hash(ix, iy + 1)
  const d = hash(ix + 1, iy + 1)
  return (
    a * (1 - ux) * (1 - uy) +
    b * ux * (1 - uy) +
    c * (1 - ux) * uy +
    d * ux * uy
  )
}

function fbm(x: number, y: number): number {
  let total = 0
  let amplitude = 0.55
  let px = x
  let py = y
  for (let i = 0; i < 5; i += 1) {
    total += noise(px, py) * amplitude
    px *= 2.03
    py *= 2.03
    amplitude *= 0.52
  }
  return total
}

/** Surface height in metres at world position (x, y) for a given run distance. */
export function groundHeight(x: number, y: number, distance: number): number {
  const px = x * 0.00045
  const py = (y - PLANE_CENTRE_Y) * 0.00045 + distance * 0.00045
  const ridge = fbm(px * 1.7, py * 1.7)
  const detail = fbm(px * 5.3 + 11, py * 5.3 + 11)
  const macro = Math.pow(ridge * 0.75 + detail * 0.25, 1.3) * 980
  const spur = (fbm(px * 22 + 31, py * 22 + 31) - 0.5) * 300
  return macro + spur
}

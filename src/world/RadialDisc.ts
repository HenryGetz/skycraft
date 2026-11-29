import { BufferAttribute, BufferGeometry } from 'three'

/**
 * A camera-centred disc whose vertex spacing grows with radius.
 *
 * The old world was a square patch: 4.1 km across, so its rim sat 2 km away and
 * the land visibly ended inside the fog. A disc reaches 7 km for a third of the
 * triangles because cells stay square-ish — each ring keeps the same angular
 * segment count while its radius grows by the same ratio, so arc length and
 * radial step scale together.
 *
 * @param inner       radius of the first ring, metres
 * @param outer       outer radius, metres
 * @param segments    angular segments per ring
 * @param ratio       radius growth per ring; `1 + 2 * PI / segments` makes square cells
 * @param linearUntil rings inside this radius step by `inner` metres, keeping the
 *                    near field at the old world's resolution; outside it the
 *                    radius grows by `ratio` so distance costs no triangles
 */
export function createRadialDisc(
  inner: number,
  outer: number,
  segments: number,
  ratio: number,
  linearUntil: number
): BufferGeometry {
  const radii: number[] = []
  let radius = inner
  while (radius < Math.min(outer, linearUntil)) {
    radii.push(radius)
    radius += inner
  }
  for (; radius < outer; radius *= ratio) radii.push(radius)
  radii.push(outer)

  const vertexCount = 1 + radii.length * segments
  const positions = new Float32Array(vertexCount * 3)
  // Vertex 0 is the centre; ring r, segment s is 1 + r * segments + s.
  let cursor = 1
  for (const radius of radii) {
    for (let segment = 0; segment < segments; segment += 1) {
      const angle = (segment / segments) * Math.PI * 2
      positions[cursor * 3] = Math.cos(angle) * radius
      positions[cursor * 3 + 2] = Math.sin(angle) * radius
      cursor += 1
    }
  }

  const indices: number[] = []
  // Counter-clockwise seen from +Y, i.e. front-facing for a camera above the
  // disc. Getting this backwards culls every flat cell and leaves only the
  // steep far slopes, which reads as the ground vanishing under the balloon.
  for (let segment = 0; segment < segments; segment += 1) {
    indices.push(0, 1 + ((segment + 1) % segments), 1 + segment)
  }
  for (let ring = 0; ring < radii.length - 1; ring += 1) {
    const near = 1 + ring * segments
    const far = near + segments
    for (let segment = 0; segment < segments; segment += 1) {
      const next = (segment + 1) % segments
      const a = near + segment
      const b = near + next
      const c = far + segment
      const d = far + next
      indices.push(a, b, c, c, b, d)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.boundingSphere = null
  return geometry
}

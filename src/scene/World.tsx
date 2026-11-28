export function World() {
  return (
    <mesh position={[0, 0, -6_371_000]}>
      <sphereGeometry args={[6_371_000, 128, 96]} />
      <meshBasicMaterial color='#4a5340' />
    </mesh>
  )
}

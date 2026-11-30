/**
 * Pure layout for the 3D learning world: where each island and portal goes. It only arranges what the server returned (sections and
 * units in their order with their status); it never creates, unlocks or reorders anything. Kept free of three.js so it is unit-testable.
 */
export type Vec3 = [number, number, number]
export type PortalStatus = 'locked' | 'available' | 'in_progress' | 'completed'
export type IslandKind = 'woods' | 'library' | 'village' | 'portal'

export interface WorldUnitInput { id: string; title: string; status: PortalStatus }
export interface WorldSectionInput { id: string; slug: string; title: string; units: WorldUnitInput[] }

export interface IslandSpec { index: number; sectionId: string; slug: string; title: string; kind: IslandKind; center: Vec3; radius: number }
export interface PortalSpec { unitId: string; title: string; status: PortalStatus; position: Vec3; ground: Vec3; islandIndex: number; index: number }
export interface WorldLayout {
  islands: IslandSpec[]
  portals: PortalSpec[]
  /** Points of the luminous path: portals in course order with a lifted point over every gap between islands (the bridge). */
  path: Vec3[]
  camera: { position: Vec3; target: Vec3 }
  castle: { center: Vec3; radius: number }
  width: number
}

export const ISLAND_RADIUS = 4.2
const HEIGHTS = [0, 1.3, -0.4, 1.0]
const DEPTHS = [0, -1.4, 0.8, -1.0]
const SPACING = 9.4
export const TOP = 0.35 // grass surface above an island centre

export function kindForSlug(slug: string): IslandKind {
  if (slug === 'foundation') return 'woods'
  if (slug === 'everyday-life') return 'library'
  if (slug === 'out-and-about') return 'village'
  return 'portal'
}

export function layoutWorld(sections: WorldSectionInput[]): WorldLayout {
  const n = sections.length
  const islands: IslandSpec[] = []
  const portals: PortalSpec[] = []
  sections.forEach((section, i) => {
    const center: Vec3 = [(i - (n - 1) / 2) * SPACING, HEIGHTS[i % HEIGHTS.length], DEPTHS[i % DEPTHS.length]]
    islands.push({ index: i, sectionId: section.id, slug: section.slug, title: section.title, kind: kindForSlug(section.slug), center, radius: ISLAND_RADIUS })
    const k = section.units.length
    section.units.forEach((u, j) => {
      const lx = k <= 1 ? 0 : -ISLAND_RADIUS * 0.62 + (ISLAND_RADIUS * 1.24 * j) / (k - 1)
      const lz = (j % 2 ? 1 : -1) * ISLAND_RADIUS * 0.2 + 0.7
      const ground: Vec3 = [center[0] + lx, center[1] + TOP, center[2] + lz]
      portals.push({ unitId: u.id, title: u.title, status: u.status, ground, position: [ground[0], ground[1] + 1.0, ground[2]], islandIndex: i, index: portals.length })
    })
  })
  const path: Vec3[] = []
  portals.forEach((p, i) => {
    const prev = portals[i - 1]
    if (prev && prev.islandIndex !== p.islandIndex) {
      path.push([(prev.ground[0] + p.ground[0]) / 2, Math.max(prev.ground[1], p.ground[1]) + 0.9, (prev.ground[2] + p.ground[2]) / 2])
    }
    path.push([p.ground[0], p.ground[1] + 0.12, p.ground[2]])
  })
  const width = Math.max(1, n) * SPACING
  const dist = 9 + Math.max(1, n) * 4.5
  return {
    islands,
    portals,
    path,
    camera: { position: [0, 5.5 + n * 0.7, dist], target: [0, 1.2, -1.5] },
    castle: { center: [0, 3.4, -10.5], radius: 3.2 },
    width,
  }
}

export const STATUS_COLOR: Record<PortalStatus, string> = {
  completed: '#4fd18b', // green
  in_progress: '#8a6cf2', // purple
  available: '#ffc83d', // golden
  locked: '#8fb6d9', // faded blue
}

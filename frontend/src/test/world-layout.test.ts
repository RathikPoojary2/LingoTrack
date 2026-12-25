import { describe, expect, it } from 'vitest'
import { ISLAND_RADIUS, kindForSlug, layoutWorld, STATUS_COLOR, TOP } from '../ui/three/world/layout'

describe('3D world layout', () => {
  it('maps known section slugs to scenery kinds and falls back to portal', () => {
    expect(kindForSlug('foundation')).toBe('woods')
    expect(kindForSlug('everyday-life')).toBe('library')
    expect(kindForSlug('out-and-about')).toBe('village')
    expect(kindForSlug('future-custom')).toBe('portal')
  })

  it('lays out islands, portals, bridges, and status colors cleanly in order', () => {
    const world = layoutWorld([
      {
        id: 's1',
        slug: 'foundation',
        title: 'Basics',
        units: [
          { id: 'u1', title: 'Hello', status: 'completed' },
          { id: 'u2', title: 'Café', status: 'in_progress' },
        ],
      },
      {
        id: 's2',
        slug: 'everyday-life',
        title: 'Library',
        units: [{ id: 'u3', title: 'Home', status: 'locked' }],
      },
    ])

    expect(world.islands).toHaveLength(2)
    expect(world.islands[0].radius).toBe(ISLAND_RADIUS)
    expect(world.portals.map((p) => p.unitId)).toEqual(['u1', 'u2', 'u3'])
    // Portal 3 sits centered (x = island center) above island height + TOP
    expect(world.portals[2].ground[0]).toBeCloseTo(world.islands[1].center[0])
    expect(world.portals[2].ground[1]).toBeCloseTo(world.islands[1].center[1] + TOP)
    // Bridge adds 1 extra elevated waypoint between island 0 and island 1 -> 3 portals + 1 bridge = 4 path points
    expect(world.path).toHaveLength(4)
    expect(STATUS_COLOR.completed).toBe('#4fd18b')
    expect(STATUS_COLOR.locked).toBe('#8fb6d9')
  })
})

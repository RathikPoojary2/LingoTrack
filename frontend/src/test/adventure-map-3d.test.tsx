import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AdventureMap } from '../features/speaking/Adventure'
import { ADVENTURE } from './adventure-fixture'
import { renderApp } from './utils'

/* WebGL does not exist in jsdom, so here the device "has" it and the lazy 3D scene is a stub that records what the map hands it. This proves the lazy loading,
   the props, the selection round trip, the narrow-screen rule and the fallbacks; it does not prove how the scene looks (that needs a real browser). */
const seen: { selected: string | null; names: string[]; animate: boolean | null } = { selected: null, names: [], animate: null }
let crash = false
vi.mock('../ui/three/graphics', () => ({ useRenderer: () => 'webgl' }))
vi.mock('../features/speaking/IslandWorld3D', () => ({
  default: (p: { spots: { id: string; name: string }[]; selected: string; animate: boolean; onSelect: (id: string) => void; onFail: () => void }) => {
    seen.selected = p.selected; seen.names = p.spots.map((s) => s.name); seen.animate = p.animate
    if (crash) throw new Error('webgl exploded')
    return <div data-testid="scene3d"><button type="button" onClick={() => p.onSelect('harbour')}>pick-harbour</button><button type="button" onClick={p.onFail}>lose-context</button></div>
  },
}))

const width = (wide: boolean) => { window.matchMedia = ((q: string) => ({ matches: q.includes('min-width') ? wide : q.includes('reduce') ? false : false, media: q, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia }
const mount = () => renderApp(<AdventureMap adventure={ADVENTURE} onOpen={vi.fn()} onFree={vi.fn()} />)
afterEach(() => { crash = false; vi.restoreAllMocks() })

describe('The 3D adventure map', () => {
  it('lazy-loads the scene on a wide screen with WebGL, hands it the five lands, and a pick in the scene selects that land', async () => {
    width(true)
    const user = userEvent.setup()
    mount()
    expect(await screen.findByTestId('scene3d')).toBeInTheDocument()
    expect(document.querySelector('.sk-world')).toHaveAttribute('data-renderer', 'webgl')
    expect(seen.names).toEqual(['Whispering Village', "Traveller's Harbour", 'Royal Academy', 'Enchanted Forest', "Dragon's Citadel"])
    expect(seen.selected).toBe('village')
    await user.click(screen.getByRole('button', { name: 'pick-harbour' }))
    expect(seen.selected).toBe('harbour')
    expect(screen.getByRole('region', { name: "Traveller's Harbour: details" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Traveller's Harbour/ })).toHaveAttribute('aria-pressed', 'true') // the keyboard buttons stay in the page
  })

  it('keeps the flat map on a narrow screen', async () => {
    width(false)
    mount()
    await screen.findByRole('heading', { name: 'Your Adventure Map' })
    expect(screen.queryByTestId('scene3d')).toBeNull()
    expect(document.querySelector('.sk-world')).toHaveAttribute('data-renderer', 'svg')
  })

  it('falls back to the flat map when the scene loses its WebGL context', async () => {
    width(true)
    const user = userEvent.setup()
    mount()
    await user.click(await screen.findByRole('button', { name: 'lose-context' }))
    await waitFor(() => expect(document.querySelector('.sk-world')).toHaveAttribute('data-renderer', 'svg'))
    expect(screen.queryByTestId('scene3d')).toBeNull()
    expect(document.querySelector('.sk-world-path')).not.toBeNull()
  })

  it('falls back to the flat map when the scene throws while rendering', async () => {
    width(true)
    crash = true
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mount()
    await waitFor(() => expect(document.querySelector('.sk-world')).toHaveAttribute('data-renderer', 'svg'))
    expect(document.querySelectorAll('.sk-island')).toHaveLength(5)
  })
})

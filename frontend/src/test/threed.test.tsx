import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Showcase3D } from '../ui/three/Showcase3D'
import { chooseRenderer, limitedDevice, webglAvailable } from '../ui/three/graphics'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('real-time 3D showcases and their fallback', () => {
  it('without WebGL (as in this test browser) the labelled SVG fallback is shown and says so honestly', () => {
    expect(webglAvailable()).toBe(false)
    render(<Showcase3D kind="gem" label="A spinning 3D crystal" />)
    const box = screen.getByRole('img', { name: 'A spinning 3D crystal' })
    expect(box).toHaveAttribute('data-renderer', 'svg') // never claims to be 3D when it is flat
    expect(box.querySelector('canvas')).toBeNull()
    expect(box.querySelector('svg')).not.toBeNull()
  })

  it('the Lumo showcase falls back to the 2D Lumo character', () => {
    const { container } = render(<Showcase3D kind="lumo" label="3D Lumo" />)
    expect(container.querySelector('.mascot')).not.toBeNull()
  })

  it('chooses WebGL only when a context can be created on a capable device', () => {
    vi.stubGlobal('WebGLRenderingContext', function () {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    expect(webglAvailable()).toBe(true)
    expect(chooseRenderer()).toBe(webglAvailable() && !limitedDevice() ? 'webgl' : 'svg')
    vi.stubGlobal('navigator', { ...navigator, deviceMemory: 1 })
    expect(limitedDevice()).toBe(true)
    expect(chooseRenderer()).toBe('svg') // low-memory device keeps the light art
  })

  it('treats a throwing or missing context as no WebGL', () => {
    vi.stubGlobal('WebGLRenderingContext', function () {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw new Error('blocked') })
    expect(webglAvailable()).toBe(false)
  })
})

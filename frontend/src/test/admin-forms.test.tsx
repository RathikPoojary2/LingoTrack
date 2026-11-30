import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AddSectionForm, AddUnitForm, UnitWords } from '../features/admin/AdminForms'
import { mockApi, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())

describe('admin content forms', () => {
  it('creates a section as a draft with a slug derived from the title', async () => {
    const user = userEvent.setup()
    const onCreated = vi.fn()
    const { calls } = mockApi({ 'POST /admin/courses/c1/sections': () => ({ status: 201, json: { id: 's9' } }) })
    renderApp(<AddSectionForm courseId="c1" onCreated={onCreated} />)
    await user.type(screen.getByLabelText('Title'), 'Sky Castle Trials')
    await user.click(screen.getByRole('button', { name: /Create section/ }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(calls[0].body).toEqual({ title: 'Sky Castle Trials', slug: 'sky-castle-trials', goal: null }) // no is_published: the server default is draft
  })

  it('blocks an invalid slug before calling the server and shows server errors in an alert', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi({ 'POST /admin/sections/s1/units': () => ({ status: 409, json: { detail: 'Slug already used' } }) })
    renderApp(<AddUnitForm sectionId="s1" onCreated={() => {}} />)
    await user.type(screen.getByLabelText('Title'), 'Numbers')
    await user.type(screen.getByLabelText('Slug'), 'Bad Slug!')
    expect(screen.getByRole('button', { name: /Create unit/ })).toBeDisabled()
    expect(calls).toHaveLength(0)
    await user.clear(screen.getByLabelText('Slug'))
    await user.type(screen.getByLabelText('Slug'), 'numbers')
    await user.click(screen.getByRole('button', { name: /Create unit/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Slug already used')
    expect(calls[0].body).toMatchObject({ slug: 'numbers', pass_threshold_percent: 70 })
  })

  it('adds a word with the required English meaning and an optional Hindi one, then refreshes the list', async () => {
    const user = userEvent.setup()
    let list: { id: string; unit_id: string; word: string; pronunciation: null; image_ref: null; audio_ref: null; sort_order: number; meanings: Record<string, string> }[] = [{ id: 'w1', unit_id: 'u1', word: 'Hallo', pronunciation: null, image_ref: null, audio_ref: null, sort_order: 1, meanings: { en: 'Hello' } }]
    const { calls } = mockApi({
      'GET /admin/units/u1/vocabulary': () => ({ json: list }),
      'POST /admin/units/u1/vocabulary': ({ body }) => { list = [...list, { id: 'w2', unit_id: 'u1', word: 'Tschüss', pronunciation: null, image_ref: null, audio_ref: null, sort_order: 2, meanings: (body as { meanings: Record<string, string> }).meanings }]; return { status: 201, json: list[1] } },
    })
    renderApp(<UnitWords unitId="u1" title="Greetings" />)
    expect(await screen.findByText('Hallo')).toBeInTheDocument()
    const add = screen.getByRole('button', { name: 'Add word' })
    expect(add).toBeDisabled()
    await user.type(screen.getByLabelText('Word'), 'Tschüss')
    await user.type(screen.getByLabelText('English meaning'), 'Bye')
    await user.type(screen.getByLabelText('Hindi meaning (optional)'), 'अलविदा')
    await user.click(add)
    expect(await screen.findByText('Tschüss')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ word: 'Tschüss', pronunciation: null, meanings: { en: 'Bye', hi: 'अलविदा' } })
  })
})

import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { TurnStepInput, TurnStepResult } from 'claude-code'

import { keepsLastRoute, familyOf, parseRouteArgs, parseVerdict, settle, shape, turnCostUsd } from '../hooks/router'
import type { Route } from '../hooks/router'

const HOUR = 60 * 60_000
const judged = (family: Route['family'], effort: Route['effort']): Route => ({ family, effort, why: 'test', by: 'judge' })
const near = (x: number, y: number) => Math.abs(x - y) < 1e-9
const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const
const USAGE = { input_tokens: 500, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

describe('the judge reply', () => {
  test('a JSON verdict is read, with text around it', () => {
    expect(parseVerdict('{"model":"sonnet","effort":"high","why":"fix one function"}')).toEqual({ family: 'sonnet', effort: 'high', why: 'fix one function', by: 'judge' })
    expect(parseVerdict('Sure: {"model":"haiku","effort":"low","why":"typo"} done')?.family).toBe('haiku')
  })

  test('anything else is no verdict', () => {
    expect(parseVerdict('use opus')).toBeNull()
    expect(parseVerdict('{"model":"fable","effort":"high","why":"x"}')).toBeNull()
    expect(parseVerdict('{"model":"opus","effort":"max","why":"x"}')).toBeNull()
  })
})

describe('the rules on top of the judge', () => {
  test('Opus work runs at high', () => {
    expect(shape(judged('opus', 'medium'), 'design the cache layer').effort).toBe('high')
  })

  test('risky text gets at least Sonnet at high', () => {
    const r = shape(judged('haiku', 'low'), 'rename the variable in the auth middleware')
    expect(r.family).toBe('sonnet')
    expect(r.effort).toBe('high')
    expect(r.why).toContain('security')
  })

  test('ordinary text keeps the verdict', () => {
    expect(shape(judged('haiku', 'low'), 'fix the typo in the README')).toEqual(judged('haiku', 'low'))
  })

  test('a pinned route is left alone', () => {
    const pinned: Route = { family: 'haiku', effort: 'low', why: 'pinned', by: 'pinned' }
    expect(shape(pinned, 'rotate the API keys')).toEqual(pinned)
  })
})

describe('the cache rule', () => {
  const now = 1_000_000
  const warmFor = (tokens: number) => ({ tokens, until: now + HOUR })

  test('moving up always happens', () => {
    const r = settle(judged('opus', 'high'), { family: 'sonnet', tokens: 400_000 }, { sonnet: warmFor(400_000) }, now, HOUR)
    expect(r.route.family).toBe('opus')
    expect(r.kept).toBeUndefined()
  })

  test('moving down a large warm context stays on the current model, at the lower effort', () => {
    const r = settle(judged('sonnet', 'medium'), { family: 'opus', tokens: 150_000 }, { opus: warmFor(150_000) }, now, HOUR)
    expect(r.route.family).toBe('opus')
    expect(r.route.effort).toBe('medium')
    expect(r.kept).toContain('150k')
  })

  test('moving down pays when the context is small, the cache is cold, or the target is Haiku', () => {
    expect(settle(judged('sonnet', 'high'), { family: 'opus', tokens: 10_000 }, { opus: warmFor(10_000) }, now, HOUR).route.family).toBe('sonnet')
    expect(settle(judged('sonnet', 'medium'), { family: 'opus', tokens: 150_000 }, { opus: { tokens: 150_000, until: now - 1 } }, now, HOUR).route.family).toBe('sonnet')
    expect(settle(judged('haiku', 'low'), { family: 'opus', tokens: 300_000 }, { opus: warmFor(300_000) }, now, HOUR).route.family).toBe('haiku')
  })

  test('a model whose cache is still warm is cheap to move back to', () => {
    const r = settle(judged('sonnet', 'medium'), { family: 'opus', tokens: 150_000 }, { opus: warmFor(150_000), sonnet: warmFor(145_000) }, now, HOUR)
    expect(r.route.family).toBe('sonnet')
  })

  test('a turn costs the write of what is not cached, the reads, and the output', () => {
    // 100k context, none cached, one-hour cache: write 100k x $4 x 2 = $0.80, then 1 read of 100k x $0.40
    // = $0.04, and 1,000 output tokens x $20 = $0.02.
    expect(near(turnCostUsd('opus', 'low', 100_000, 0, HOUR), 0.86)).toBe(true)
    expect(near(turnCostUsd('opus', 'low', 100_000, 100_000, HOUR), 0.1)).toBe(true)
  })
})

describe('which prompts are judged', () => {
  test('follow-ups and notifications keep the last route', () => {
    expect(keepsLastRoute('go ahead', false, 'route')).toBe(true)
    expect(keepsLastRoute('Background task done', true, 'route')).toBe(true)
    expect(keepsLastRoute('now refactor the parser', false, 'route')).toBe(false)
  })

  test('a short reply to a command stays with the command, a long new request is judged', () => {
    expect(keepsLastRoute('Approved, publish G1 and G2', false, 'skip')).toBe(true)
    expect(keepsLastRoute('x'.repeat(400), false, 'skip')).toBe(false)
  })

  test('the first prompt is always judged', () => {
    expect(keepsLastRoute('ok', false, 'none')).toBe(false)
  })
})

test('model names map to families', () => {
  expect(familyOf('claude-opus-5-5[1m]')).toBe('opus')
  expect(familyOf('claude-haiku-5-5')).toBe('haiku')
  expect(familyOf('claude-fable-5-2')).toBe('other')
})

test('/route arguments', () => {
  expect(parseRouteArgs('')).toEqual({ kind: 'status' })
  expect(parseRouteArgs('auto')).toEqual({ kind: 'on' })
  expect(parseRouteArgs('off')).toEqual({ kind: 'off' })
  expect(parseRouteArgs('opus')).toEqual({ kind: 'pin', family: 'opus', effort: 'high' })
  expect(parseRouteArgs('Sonnet XHIGH')).toEqual({ kind: 'pin', family: 'sonnet', effort: 'xhigh' })
  expect(parseRouteArgs('fable').kind).toBe('error')
})

test('/route off is remembered, and /route on turns routing back on', async ($, on) => {
  mock.store(on)
  on('command.register', () => ({ value: { command: 'route' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect((await $.command.run({ ...RUN, command: 'route', args: 'off' })).text).toContain('off')
  expect((await $.command.run({ ...RUN, command: 'route', args: 'status' })).text).toContain('Chat routing: off')
  await $.command.run({ ...RUN, command: 'route', args: 'on' })
  expect((await $.command.run({ ...RUN, command: 'route', args: '' })).text).toContain('Chat routing: on')
})

async function step($: Engine, e: TurnStepInput): Promise<TurnStepResult> {
  const stream = $.turn.step(e)
  for await (const _chunk of stream) {
    // drain the stream; the result is what matters
  }
  return stream.result
}

test('a prompt runs on the judge\'s model, a slash command and subagents keep their own', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: 1_000 })
  on('command.register', () => ({ value: { command: 'route' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('model.complete', () => ({ value: { isAnswered: true, text: '{"model":"haiku","effort":"low","why":"a short answer"}', usage: USAGE } }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  const sent: { model: string; effort: unknown; agentId: string | undefined }[] = []
  on('turn.step', async function* (_, e) {
    sent.push({ model: e.model, effort: e.effort, agentId: e.agentId })
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn', usage: { ...USAGE, model: e.model } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  await $.prompt.submit({ text: 'what does git stash do?', wait: false, origin: { kind: 'composer' } })
  await step($, { turnId: 't1', index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 1 })
  await step($, { turnId: 't1', index: 1, model: 'claude-opus-5-5', effort: 'high', messageCount: 3, agentId: 'a1' })
  expect(sent[0]).toEqual({ model: 'claude-haiku-5-5', effort: 'low', agentId: undefined })
  expect(sent[1]).toEqual({ model: 'claude-opus-5-5', effort: 'high', agentId: 'a1' })

  await $.prompt.submit({ text: '/coordinator:coordinate AB#12', wait: false, origin: { kind: 'composer' }, command: { name: 'coordinator:coordinate', args: 'AB#12' } })
  await step($, { turnId: 't2', index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 5 })
  expect(sent[2]).toEqual({ model: 'claude-opus-5-5', effort: 'high', agentId: undefined })
})

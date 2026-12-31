// The Orca worker against a stand-in for Orca: what it calls, and what it never calls.
const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const ALLOWED = [
  'settings.get', 'workspace.list', 'workspace.readContext', 'agents.list', 'terminal.list',
  'agent.listSessions', 'terminal.focus', 'workspace.open', 'statusBar.update', 'notifications.show',
]

function fakeOrca(state) {
  const calls = []
  const handlers = {}
  const commands = {}
  const events = {}
  const orca = {
    host: {
      call: async (method, params) => {
        calls.push([method, params])
        if (method === 'settings.get') return { settings: state.settings }
        if (method === 'workspace.list') return { workspaces: [{ id: 'w1', name: 'main', project: 'Project A' }] }
        if (method === 'workspace.readContext') return { workspaceId: 'w1', displayName: 'main' }
        if (method === 'agents.list') return { agents: state.agents }
        if (method === 'terminal.list') return { terminals: [{ id: 't1', title: 'Draft the plan' }] }
        if (method === 'agent.listSessions') return { sessions: [{ sessionId: 's2', title: 'Run the tests', messageCount: 4, totalTokens: 10 }] }
        if (method === 'terminal.focus') return { focused: true }
        return { ok: true, delivered: true }
      },
    },
    panels: { handle: (name, fn) => (handlers[name] = fn) },
    commands: { register: (id, fn) => (commands[id] = fn) },
    events: { on: (name, fn) => (events[name] = fn) },
  }
  return { orca, calls, handlers, commands, events }
}
const of = (calls, method) => calls.filter((c) => c[0] === method).map((c) => c[1])

test('worker: counter, notification, next agent, and only the allowed Orca calls', async () => {
  const { default: activate } = await import(pathToFileURL(path.join(__dirname, '..', 'worker.mjs')).href)
  const state = {
    settings: { notify: true },
    agents: [
      { terminalId: 't1', agent: 'claude', state: 'working', stateStartedAt: 100 },
      { sessionId: 's2', agent: 'trae', state: 'working', stateStartedAt: 200 },
    ],
  }
  const f = fakeOrca(state)
  activate(f.orca)
  assert.ok(f.events['agent.status.changed'], 'listens for status changes')

  await f.handlers['office.tick']()
  assert.strictEqual(of(f.calls, 'statusBar.update').pop().text, '2 working')
  assert.strictEqual(await f.commands['office.next'](), 'No agent needs you right now.')

  state.agents[1].state = 'waiting'
  state.agents[0].state = 'blocked'
  await f.handlers['office.tick']()
  const bar = of(f.calls, 'statusBar.update').pop()
  assert.strictEqual(bar.text, '2 need you')
  assert.strictEqual(bar.tone, 'warning')
  const notes = of(f.calls, 'notifications.show')
  assert.strictEqual(notes.length, 1)
  assert.strictEqual(notes[0].body, 'Draft the plan, Run the tests', 'names come from the terminal, then the history')

  await f.handlers['office.tick']()
  assert.strictEqual(of(f.calls, 'notifications.show').length, 1, 'no repeat while it keeps waiting')

  assert.strictEqual(await f.commands['office.next'](), 'Went to: Draft the plan', 'the longest wait goes first')
  assert.deepStrictEqual(of(f.calls, 'terminal.focus').pop(), { terminalId: 't1' })

  const snap = await f.handlers['office.snapshot']()
  assert.strictEqual(snap.settings.longWaitMinutes, 5, 'defaults fill in')
  assert.strictEqual(snap.focus.project, 'Project A')

  for (const c of f.calls) assert.ok(ALLOWED.includes(c[0]), 'unexpected Orca call: ' + c[0])
})

test('worker: no notification unless the setting is on', async () => {
  const { default: activate } = await import(pathToFileURL(path.join(__dirname, '..', 'worker.mjs')).href)
  const state = { settings: {}, agents: [{ terminalId: 't1', state: 'working', stateStartedAt: 1 }] }
  const f = fakeOrca(state)
  activate(f.orca)
  await f.handlers['office.tick']()
  state.agents[0].state = 'waiting'
  await f.handlers['office.tick']()
  assert.strictEqual(of(f.calls, 'notifications.show').length, 0)
  assert.strictEqual(of(f.calls, 'statusBar.update').pop().text, '1 needs you')
})

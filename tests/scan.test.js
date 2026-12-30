// The VS Code reader, run against made-up session files written to a temp folder.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { scan, summary, newlyNeeding } = require('../vscode/scan.js')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-office-'))
const claudeDir = path.join(root, 'claude')
const traeDir = path.join(root, 'trae')
const PROJECT = '/home/dev/shop'
const projectDir = path.join(claudeDir, PROJECT.replace(/[^a-zA-Z0-9]/g, '-'))
const traeDay = path.join(traeDir, '2030', '01', '02')
const codexDir = path.join(root, 'codex')
const codexDay = path.join(codexDir, '2030', '01', '02')
fs.mkdirSync(codexDay, { recursive: true })
fs.mkdirSync(projectDir, { recursive: true })
fs.mkdirSync(traeDay, { recursive: true })

const now = Date.now()
const iso = (agoMs) => new Date(now - agoMs).toISOString()
function write(file, lines, quietMs) {
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  const t = new Date(now - (quietMs || 0))
  fs.utimesSync(file, t, t)
}
function claude(id, lines, quietMs) {
  write(path.join(projectDir, id + '.jsonl'), lines, quietMs)
}
const user = (agoMs, cwd) => ({ type: 'user', isSidechain: false, cwd: cwd || PROJECT, timestamp: iso(agoMs), message: { role: 'user', content: 'do the thing' } })
const said = (agoMs, stop, content, cwd) => ({ type: 'assistant', isSidechain: false, cwd: cwd || PROJECT, timestamp: iso(agoMs), message: { role: 'assistant', stop_reason: stop, content } })
const tool = (name, input) => [{ type: 'tool_use', name, input: input || {} }]
const titled = (t) => ({ type: 'ai-title', aiTitle: t })

claude('s-done', [titled('Finished turn'), user(60000), said(50000, 'end_turn', [{ type: 'text', text: 'ok' }])], 50000)
claude('s-question', [titled('Asked a question'), user(60000), said(40000, 'tool_use', tool('AskUserQuestion'))], 40000)
claude('s-quick-fresh', [titled('Quick tool, just now'), user(9000), said(2000, 'tool_use', tool('Read'))], 2000)
claude('s-quick-stuck', [titled('Quick tool, pending'), user(90000), said(60000, 'tool_use', tool('Edit'))], 60000)
claude('s-bash', [titled('Long command'), user(400000), said(300000, 'tool_use', tool('Bash', { command: 'npm test' }))], 300000)
claude('s-trae', [titled('Coordinator'), user(100000), said(90000, 'tool_use', tool('Bash', { command: "traecli exec -C . 'brief'" }))], 90000)
claude('s-prompted', [titled('Thinking'), said(30000, 'end_turn', [{ type: 'text', text: 'ok' }]), user(3000)], 3000)
claude('s-subdir', [titled('In a sub-folder'), user(5000, PROJECT + '/packages/api')], 5000)
claude('s-untitled', [user(5000)], 5000)
claude('s-sidechain', [titled('Sidechain last'), user(9000), said(8000, 'end_turn', [{ type: 'text', text: 'ok' }]), Object.assign(user(1000), { isSidechain: true })], 1000)
claude('s-old', [titled('Yesterday'), user(30 * 3600000), said(30 * 3600000, 'end_turn', [])], 30 * 3600000)
fs.writeFileSync(path.join(projectDir, 's-broken.jsonl'), '{"type":"user","mess\nnot json at all\n')

const meta = (id, cwd, agoMs) => ({ type: 'session_meta', timestamp: iso(agoMs), payload: { id, cwd, timestamp: iso(agoMs) } })
const traeUser = (text) => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
const ev = (kind, agoMs) => ({ type: 'event_msg', timestamp: iso(agoMs), payload: { type: kind } })
write(path.join(traeDay, 'rollout-a.jsonl'), [meta('t-working', PROJECT, 80000), traeUser('<environment_context>x</environment_context>'), traeUser('Run the row checks\nsecond line'), ev('task_started', 80000)], 1000)
write(path.join(traeDay, 'rollout-b.jsonl'), [meta('t-done', PROJECT, 600000), traeUser('Old job'), ev('task_started', 600000), ev('task_complete', 300000)], 300000)
write(path.join(traeDay, 'rollout-c.jsonl'), [meta('t-long-done', PROJECT, 3600000), traeUser('Older job'), ev('task_started', 3600000), ev('task_complete', 3000000)], 3000000)
write(path.join(traeDay, 'rollout-d.jsonl'), [meta('t-elsewhere', '/home/dev/other', 70000), traeUser('Another folder'), ev('task_started', 70000)], 1000)

write(path.join(codexDay, 'rollout-e.jsonl'), [meta('c-working', PROJECT, 40000), traeUser('Review the diff'), ev('task_started', 40000)], 1000)
claude('s-codex', [titled('Asked Codex'), user(50000), said(45000, 'tool_use', tool('Bash', { command: 'codex exec "review this"' }))], 45000)

// sub-agents of the session that is running a long command
const subDir = path.join(projectDir, 's-bash', 'subagents')
fs.mkdirSync(subDir, { recursive: true })
function helper(id, meta, quietMs) {
  fs.writeFileSync(path.join(subDir, `agent-${id}.meta.json`), JSON.stringify(meta))
  write(path.join(subDir, `agent-${id}.jsonl`), [user(1000)], quietMs)
}
helper('run', { agentType: 'Explore', description: 'Find the config loader' }, 2000)
helper('fin', { agentType: 'Explore', description: 'Finished one', finished: true }, 2000)
helper('old', { agentType: 'Explore', description: 'Abandoned one' }, 20 * 60000)
fs.writeFileSync(path.join(subDir, 'agent-bad.meta.json'), '{not json')

const snap = scan({ hours: 2, claudeDir, traeDir, codexDir, focusFolder: PROJECT, settings: { chime: true } })
const by = Object.fromEntries(snap.rows.map((r) => [r.sessionId, r]))

test('focus project is the folder name', () => assert.strictEqual(snap.focusProject, 'shop'))

test('Claude states from the last entry', () => {
  assert.strictEqual(by['s-done'].state, 'done')
  assert.strictEqual(by['s-question'].state, 'waiting', 'a pending question needs you')
  assert.strictEqual(by['s-quick-fresh'].state, 'working')
  assert.strictEqual(by['s-quick-stuck'].state, 'blocked', 'a quick tool pending for a minute is a likely permission prompt')
  assert.strictEqual(by['s-bash'].state, 'working', 'a long command is not a permission prompt')
  assert.strictEqual(by['s-prompted'].state, 'working', 'a new prompt after a finished turn')
  assert.strictEqual(by['s-sidechain'].state, 'done', 'sub-agent lines do not count')
})

test('titles, projects and fallbacks', () => {
  assert.strictEqual(by['s-done'].title, 'Finished turn')
  assert.strictEqual(by['s-done'].agent, 'claude')
  assert.strictEqual(by['s-done'].project, 'shop')
  assert.strictEqual(by['s-subdir'].project, 'shop', 'a session in a sub-folder belongs to its project')
  assert.strictEqual(by['s-untitled'].title, 'Claude session s-untitl')
  assert.strictEqual(by['t-working'].title, 'Run the row checks', 'skips injected context, first line only')
  assert.strictEqual(by['t-elsewhere'].project, 'other')
})

test('old, broken and long-finished sessions are left out', () => {
  assert.ok(!by['s-old'])
  assert.ok(!by['s-broken'])
  assert.ok(by['t-done'], 'a TRAE run that finished 5 minutes ago still shows')
  assert.ok(!by['t-long-done'], 'one that finished 50 minutes ago does not')
})

test('a Claude session waiting on traecli is paired with the TRAE run in the same folder', () => {
  assert.strictEqual(by['s-trae'].state, 'working')
  assert.strictEqual(by['t-working'].bossKey, 't:claude:s-trae')
  assert.deepStrictEqual(by['t-working'].task, { title: 'Run the row checks' })
  assert.strictEqual(by['t-elsewhere'].bossKey, null, 'not one in another folder')
  assert.strictEqual(by['t-done'].bossKey, null, 'not a finished one')
})

test('every row has what the panel needs', () => {
  for (const r of snap.rows) {
    assert.ok(r.terminalId && r.title && r.project && typeof r.stateStartedAt === 'number', JSON.stringify(r))
    assert.ok(['working', 'blocked', 'waiting', 'done'].includes(r.state))
  }
})

test('Codex sessions are read like TRAE ones and paired on `codex exec`', () => {
  assert.strictEqual(by['c-working'].agent, 'codex')
  assert.strictEqual(by['c-working'].title, 'Review the diff')
  assert.strictEqual(by['c-working'].bossKey, 't:claude:s-codex')
  assert.strictEqual(by['t-working'].bossKey, 't:claude:s-trae', 'the TRAE run still belongs to the TRAE coordinator')
})

test('only the chosen agents are read', () => {
  const only = scan({ hours: 2, claudeDir, traeDir, codexDir, agents: ['claude'] })
  assert.ok(only.rows.length > 0 && only.rows.every((r) => r.agent === 'claude'))
})

test('running sub-agents show as helpers of a working Claude session', () => {
  assert.deepStrictEqual(by['s-bash'].helpers, [{ title: 'Find the config loader', type: 'Explore' }])
  assert.deepStrictEqual(by['s-done'].helpers, [])
  assert.deepStrictEqual(by['t-working'].helpers, [])
})

test('nothing private leaves the reader: no file paths in rows, settings passed through', () => {
  for (const r of snap.rows) assert.ok(!('file' in r))
  assert.deepStrictEqual(snap.settings, { chime: true })
})

test('status bar summary and new-alert detection', () => {
  const rows = [
    { terminalId: 'a', state: 'waiting' },
    { terminalId: 'b', state: 'blocked' },
    { terminalId: 'c', state: 'working' },
    { terminalId: 'd', state: 'done' },
  ]
  const sum = summary(rows)
  assert.deepStrictEqual([sum.needs, sum.working, sum.idle], [2, 1, 1])
  const seen = new Set()
  assert.deepStrictEqual(newlyNeeding(seen, rows).map((r) => r.terminalId), ['a', 'b'])
  assert.deepStrictEqual(newlyNeeding(seen, rows), [], 'no repeat alert while it keeps waiting')
  rows[0].state = 'working'
  rows[2].state = 'blocked'
  assert.deepStrictEqual(newlyNeeding(seen, rows).map((r) => r.terminalId), ['c'])
  rows[0].state = 'waiting'
  assert.deepStrictEqual(newlyNeeding(seen, rows).map((r) => r.terminalId), ['a'], 'alerts again after it worked in between')
})

test.after(() => fs.rmSync(root, { recursive: true }))

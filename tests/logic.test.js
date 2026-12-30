const test = require('node:test')
const assert = require('node:assert')
const L = require('../panel/logic.js')

const NOW = 1_800_000_000_000
function agent(key, over) {
  return Object.assign({ key, title: key, kind: 'claude', state: 'working', since: NOW - 60000, task: null, ws: 'w1', project: 'A', spot: -1 }, over)
}

test('hash picks are always inside the list', () => {
  const list = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  for (const s of ['s:0a1b2c3d-aaaa', 't:claude:ffffffff', 'zzzzzzzzzzzzzzzzzzzzzzzz', '', '办公室', 's:' + 'f'.repeat(40)]) {
    const h = L.hash(s)
    assert.ok(h >= 0)
    for (const shift of [0, 2, 5, 13]) assert.ok(list.includes(L.pick(list, h, shift)), s + ' >> ' + shift)
  }
})

test('kind falls back to the title, model name is capitalised', () => {
  assert.strictEqual(L.kindOf({ kind: 'Trae', title: 'x' }), 'trae')
  assert.strictEqual(L.kindOf({ kind: null, title: 'Codex: review' }), 'codex')
  assert.strictEqual(L.modelName({ kind: null, title: 'something' }), 'Unknown model')
  assert.strictEqual(L.modelName({ kind: 'claude', title: '' }), 'Claude')
})

test('a worker is paired with a coordinator of its own workspace only', () => {
  const boss1 = agent('b1', { ws: 'w1', project: 'A', state: 'done' })
  const boss2 = agent('b2', { ws: 'w2', project: 'B', state: 'working' })
  const worker = agent('w', { ws: 'w1', project: 'A', kind: 'trae', task: 'do it' })
  const { links } = L.layout([boss2, boss1, worker], 'A', 2, NOW)
  assert.strictEqual(links.length, 1)
  assert.strictEqual(links[0].boss, boss1)
  assert.deepStrictEqual(links[0].workers, [worker])
})

test('a different model is preferred as coordinator, and bossKey wins over the guess', () => {
  const sameKind = agent('t0', { kind: 'trae', since: NOW - 1000 })
  const other = agent('c0', { kind: 'claude', since: NOW - 500000 })
  const worker = agent('w', { kind: 'trae', task: 'x', since: NOW - 1000 })
  assert.strictEqual(L.layout([sameKind, other, worker], 'A', 2, NOW).links[0].boss, other)
  const told = agent('w2', { kind: 'trae', task: 'x', bossKey: 't0' })
  assert.strictEqual(L.layout([sameKind, other, told], 'A', 2, NOW).links[0].boss, sameKind)
})

test('a worker with nobody to work for is not in a team', () => {
  const worker = agent('w', { kind: 'trae', task: 'x' })
  assert.deepStrictEqual(L.layout([worker], 'A', 2, NOW).links, [])
})

test('a coordinator stays at its desk while its worker is busy', () => {
  const boss = agent('b', { state: 'done' })
  const worker = agent('w', { kind: 'trae', task: 'x', state: 'working' })
  const { links } = L.layout([boss, worker], 'A', 2, NOW)
  assert.strictEqual(L.onBreak(links, boss), false)
  assert.strictEqual(L.rank(links, boss), 2)
  worker.state = 'done'
  assert.strictEqual(L.onBreak(links, boss), true)
  assert.strictEqual(L.onBreak(links, worker), true)
})

test('desks: the focused project first, a team keeps its own row, no desk is shared', () => {
  const a = [
    agent('solo-b', { project: 'B', ws: 'w2' }),
    agent('boss', { project: 'A' }),
    agent('solo-a', { project: 'A' }),
    agent('worker', { project: 'A', kind: 'trae', task: 'x' }),
    agent('solo-a2', { project: 'A' }),
  ]
  const { groups, links } = L.layout(a, 'A', 2, NOW)
  assert.deepStrictEqual(groups.map((g) => g.name), ['A', 'B'])
  const desk = Object.fromEntries(a.map((x) => [x.key, x.desk]))
  assert.deepStrictEqual([desk.boss, desk.worker], [0, 1])
  assert.deepStrictEqual([links[0].row0, links[0].rowsN], [0, 1])
  assert.deepStrictEqual([desk['solo-a'], desk['solo-a2']], [2, 3])
  assert.strictEqual(desk['solo-b'], 4) // project B starts on a new row
  assert.strictEqual(groups[1].row0, 2)
  assert.strictEqual(new Set(Object.values(desk)).size, a.length)
})

test('a team of three with two desks per row takes two full rows', () => {
  const a = [agent('boss'), agent('w1', { kind: 'trae', task: 'x' }), agent('w2', { kind: 'trae', task: 'y' }), agent('solo')]
  const { links } = L.layout(a, 'A', 2, NOW)
  assert.strictEqual(links[0].rowsN, 2)
  assert.strictEqual(a[3].desk, 4)
})

test('three desks per row', () => {
  const a = [agent('boss'), agent('w1', { kind: 'trae', task: 'x' }), agent('solo')]
  const { links } = L.layout(a, 'A', 3, NOW)
  assert.strictEqual(links[0].rowsN, 1)
  assert.strictEqual(a[2].desk, 3)
})

test('ranking and counts', () => {
  const needs = agent('n', { state: 'waiting' })
  const blocked = agent('k', { state: 'blocked' })
  const working = agent('w')
  const idle = agent('i', { state: 'done' })
  assert.deepStrictEqual([needs, blocked, working, idle].map((x) => L.rank([], x)), [0, 0, 1, 3])
  assert.deepStrictEqual(L.counts([], [needs, blocked, working, idle]), { needs: 2, working: 1, idle: 1 })
})

test('break-room places: the lowest free one', () => {
  assert.strictEqual(L.freeSpot([{ spot: 0 }, { spot: 2 }, { spot: -1 }]), 1)
  assert.strictEqual(L.freeSpot([]), 0)
})

test('paths go through the aisle and the right doorway', () => {
  const geom = { y0: 200, aisleX: 80, splitX: 84, doorLeft: 35, doorRight: 123 }
  const toLounge = L.planPath({ x: 40, y: 50 }, { x: 147, y: 232 }, geom)
  assert.deepStrictEqual(toLounge[0], { x: 80, y: 50 })
  assert.ok(toLounge.some((p) => p.x === 123 && p.y === 174), 'uses the right-hand door')
  assert.deepStrictEqual(toLounge[toLounge.length - 1], { x: 147, y: 232 })
  const back = L.planPath({ x: 10, y: 238 }, { x: 40, y: 50 }, geom)
  assert.ok(back.some((p) => p.x === 35), 'uses the left-hand door')
  const desks = L.planPath({ x: 40, y: 50 }, { x: 120, y: 106 }, geom)
  assert.deepStrictEqual(desks, [{ x: 80, y: 50 }, { x: 80, y: 106 }, { x: 120, y: 106 }])
  for (const path of [toLounge, back, desks]) {
    // every step is straight: no diagonal moves through furniture
    for (let i = 1; i < path.length; i++) assert.ok(path[i].x === path[i - 1].x || path[i].y === path[i - 1].y)
  }
})

test('time and number text', () => {
  assert.strictEqual(L.ago(NOW - 5000, NOW), '5s')
  assert.strictEqual(L.ago(NOW - 125000, NOW), '2m')
  assert.strictEqual(L.ago(NOW - 3 * 3600000 - 240000, NOW), '3h 4m')
  assert.strictEqual(L.compact(950), '950')
  assert.strictEqual(L.compact(22400), '22k')
  assert.strictEqual(L.compact(3400000), '3.4M')
})

test('every agent type has a look, and the same type always looks the same', () => {
  const kinds = ['claude', 'codebuddy', 'codex', 'qoder', 'qwen-code', 'gemini', 'antigravity', 'opencode', 'pi', 'droid', 'grok', 'devin', 'copilot', 'cursor', 'kimi', 'kiro', 'hermes', 'trae', 'some-new-agent']
  for (const kind of kinds) {
    const one = L.styleOf({ key: 'a', kind, title: '' })
    const two = L.styleOf({ key: 'completely-different', kind, title: '' })
    assert.match(one.shirt, /^#[0-9a-f]{6}$/, kind)
    assert.deepStrictEqual(one, two, kind + ' looks the same for two agents')
    assert.ok(one.mark && one.mark.length === 5, kind + ' has a 5-row mark')
    const width = one.mark[0].length
    assert.ok(width >= 3 && width <= 6 && one.mark.every((r) => r.length === width), kind + ' mark is a rectangle that fits the chest')
  }
  assert.notStrictEqual(L.styleOf({ kind: 'claude' }).shirt, L.styleOf({ kind: 'trae' }).shirt)
  assert.deepStrictEqual(L.styleOf({ kind: 'hermes' }).mark, L.letterMark('h'))
})

test('an agent of unknown type still gets a shirt, and no mark', () => {
  const st = L.styleOf({ key: 'x1', kind: null, title: 'mystery' })
  assert.match(st.shirt, /^#[0-9a-f]{6}$/)
  assert.strictEqual(st.mark, null)
})

// Agent Office for VS Code: the session-file reader. No VS Code API in here, so it can be tested.
//
// VS Code has no agent-status feed, so this reads the session files that the agents write on
// this computer and works out each session's state from the last few entries:
//   Claude Code:  ~/.claude/projects/<project>/<session>.jsonl
//   TRAE CLI:     ~/.trae/cli/sessions/<yyyy>/<mm>/<dd>/rollout-*.jsonl
//   Codex CLI:    ~/.codex/sessions/<yyyy>/<mm>/<dd>/rollout-*.jsonl   (same format as TRAE)
// It only reads the head and tail of files that changed recently. It writes nothing and makes
// no network requests.

const fs = require('fs')
const os = require('os')
const path = require('path')

const CLAUDE_DIR = path.join(os.homedir(), '.claude', 'projects')
const TRAE_DIR = path.join(os.homedir(), '.trae', 'cli', 'sessions')
const CODEX_DIR = path.join(os.homedir(), '.codex', 'sessions')
// a Claude session waiting on one of these commands is working with that agent
const HANDOFFS = [
  ['trae', /\btrae(cli|x)\b/],
  ['codex', /\bcodex\s+exec\b/],
]
const CHUNK = 96 * 1024
// how far back to look, once, for the prompt that started a long turn
const LOOKBACK = 2 * 1024 * 1024
// A tool call that has been pending this long, for a tool that normally returns at once, is
// most likely sitting on a permission prompt.
const PROMPT_AFTER_MS = 25 * 1000
const STALE_MS = 30 * 60 * 1000
const SLOW_TOOLS = new Set(['Bash', 'Agent', 'Task', 'Workflow', 'WebFetch', 'WebSearch'])
const ASK_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
// two agents that changed the same file within this time get a warning
const CLASH_MS = 15 * 60 * 1000
// this many identical tool calls in a row looks like a loop
const LOOP_CALLS = 4

// A prompt the person typed, not a tool result handed back to the model.
function isPrompt(d) {
  if (d.type !== 'user' || d.isSidechain || d.isMeta) return false
  const c = d.message && d.message.content
  if (typeof c === 'string') return true
  return Array.isArray(c) && c.some((x) => x.type === 'text') && !c.some((x) => x.type === 'tool_result')
}
// What the tail of a Claude session says beyond its state: when the turn began, how full the
// context is, whether it repeats one call, and which files it changed lately.
function claudeExtras(tail, now) {
  const mine = tail.filter((d) => !d.isSidechain && (d.type === 'assistant' || d.type === 'user'))
  let turnStart = null
  let from = 0
  for (let i = mine.length - 1; i >= 0; i--) {
    if (isPrompt(mine[i])) {
      turnStart = ms(mine[i].timestamp)
      from = i
      break
    }
  }
  const sawPrompt = turnStart !== null
  // the prompt is further back than the part that was read: the turn is at least this old
  if (turnStart === null && mine.length) turnStart = ms(mine[0].timestamp)
  let context = null
  const calls = []
  const edits = {}
  for (let i = 0; i < mine.length; i++) {
    const d = mine[i]
    if (d.type !== 'assistant' || !d.message) continue
    const u = d.message.usage
    if (u) context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0)
    for (const c of Array.isArray(d.message.content) ? d.message.content : []) {
      if (c.type !== 'tool_use') continue
      if (i >= from) calls.push(c.name + ' ' + JSON.stringify(c.input || {}))
      const at = ms(d.timestamp)
      const file = c.input && (c.input.file_path || c.input.notebook_path)
      if (EDIT_TOOLS.has(c.name) && file && at && now - at < CLASH_MS) edits[file] = at
    }
  }
  const last = calls.slice(-LOOP_CALLS)
  const loop = last.length === LOOP_CALLS && last.every((c) => c === last[0])
  return { turnStart, sawPrompt, context, loop, edits: Object.keys(edits) }
}

const cache = new Map() // file -> { mtimeMs, row }

function readChunk(file, size, fromEnd, max) {
  const fd = fs.openSync(file, 'r')
  try {
    const len = Math.min(max || CHUNK, size)
    const buf = Buffer.alloc(len)
    fs.readSync(fd, buf, 0, len, fromEnd ? size - len : 0)
    return buf.toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}
function parseLines(text) {
  const out = []
  for (const line of text.split('\n')) {
    if (!line || line[0] !== '{') continue
    try {
      out.push(JSON.parse(line))
    } catch (error) {
      // a line cut in half by the chunk boundary
    }
  }
  return out
}
function ms(value) {
  const t = Date.parse(value)
  return Number.isFinite(t) ? t : null
}

// A session can `cd` into a sub-folder, so its project is the folder the session file is filed
// under: the nearest parent of its working folder whose encoded path matches that folder's name.
function projectRoot(cwd, file) {
  const dirName = path.basename(path.dirname(file))
  let p = cwd
  while (p && p !== path.dirname(p)) {
    if (p.replace(/[^a-zA-Z0-9]/g, '-') === dirName) return p
    p = path.dirname(p)
  }
  return cwd
}

function claudeRow(file, stat) {
  const id = path.basename(file, '.jsonl')
  const tail = parseLines(readChunk(file, stat.size, true))
  let title = null
  let last = null
  let cwd = null
  for (let i = tail.length - 1; i >= 0; i--) {
    const d = tail[i]
    if (!title && d.type === 'ai-title' && d.aiTitle) title = d.aiTitle
    if (!title && d.type === 'custom-title' && d.customTitle) title = d.customTitle
    if (!cwd && d.cwd) cwd = d.cwd
    if (!last && (d.type === 'assistant' || d.type === 'user') && !d.isSidechain) last = d
    if (title && last && cwd) break
  }
  if (!last) return null
  if (!title) {
    const prev = cache.get(file)
    title = prev && prev.row && prev.row.named ? prev.row.title : null
  }
  if (!title) {
    for (const d of parseLines(readChunk(file, stat.size, false))) {
      if (d.type === 'ai-title' && d.aiTitle) title = d.aiTitle
      if (!cwd && d.cwd) cwd = d.cwd
    }
  }

  const now = Date.now()
  const at = ms(last.timestamp) || stat.mtimeMs
  const quiet = now - stat.mtimeMs
  const message = last.message || {}
  let state = 'done'
  let waitingOn = null
  if (last.type === 'user') {
    // a prompt or a tool result was just handed to the model
    state = quiet < STALE_MS ? 'working' : 'done'
  } else if (message.stop_reason === 'tool_use') {
    const calls = (Array.isArray(message.content) ? message.content : []).filter((c) => c.type === 'tool_use')
    const names = calls.map((c) => c.name)
    for (const c of calls) {
      if (c.name !== 'Bash' || !c.input) continue
      const hit = HANDOFFS.find(([, re]) => re.test(String(c.input.command || '')))
      if (hit) waitingOn = hit[0]
    }
    if (names.some((n) => ASK_TOOLS.has(n))) state = 'waiting'
    else if (names.some((n) => SLOW_TOOLS.has(n))) state = quiet < 2 * STALE_MS ? 'working' : 'done'
    else state = quiet > PROMPT_AFTER_MS ? (quiet < STALE_MS ? 'blocked' : 'done') : 'working'
  } else if (message.stop_reason === 'end_turn' || message.stop_reason === 'stop_sequence') {
    state = 'done'
  } else {
    // still streaming, or cut off
    state = quiet < 2 * 60 * 1000 ? 'working' : 'done'
  }
  const extras = claudeExtras(tail, now)
  if (state === 'working' && !extras.sawPrompt) {
    // A long turn pushes its prompt out of the part that is read. Keep the start found earlier;
    // the first time, look further back once.
    const prev = cache.get(file)
    if (prev && prev.row && prev.row.workingSince) extras.turnStart = Math.min(prev.row.workingSince, extras.turnStart || Infinity)
    else {
      const far = parseLines(readChunk(file, stat.size, true, LOOKBACK))
      for (let i = far.length - 1; i >= 0; i--) {
        if (isPrompt(far[i])) {
          extras.turnStart = ms(far[i].timestamp) || extras.turnStart
          break
        }
        if (i === 0) extras.turnStart = ms(far[i].timestamp) || extras.turnStart
      }
    }
  }
  return {
    terminalId: 'claude:' + id,
    sessionId: id,
    agent: 'claude',
    title: title || 'Claude session ' + id.slice(0, 8),
    named: !!title,
    state,
    stateStartedAt: at,
    cwd: cwd ? projectRoot(cwd, file) : null,
    waitingOn,
    file,
    workingSince: state === 'working' ? extras.turnStart || at : null,
    context: extras.context || null,
    loop: state === 'working' && extras.loop,
    edits: extras.edits,
  }
}

// Claude's sub-agents write their own files beside the session: <session>/subagents/agent-*.
// A running one is a helper standing at its parent's desk.
function helpersOf(row) {
  const dir = path.join(path.dirname(row.file), row.sessionId, 'subagents')
  let names = []
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.meta.json'))
  } catch (error) {
    return []
  }
  const out = []
  for (const name of names) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
      if (meta.finished) continue
      const stat = fs.statSync(path.join(dir, name.replace('.meta.json', '.jsonl')))
      if (Date.now() - stat.mtimeMs > 10 * 60 * 1000) continue
      out.push({ title: String(meta.description || meta.agentType || 'Sub-agent').slice(0, 60), type: meta.agentType || null })
    } catch (error) {
      // no transcript yet, or a half-written meta file
    }
  }
  return out.slice(0, 6)
}

// TRAE and Codex write the same kind of file.
const rolloutRow = (agent) => (file, stat) => {
  const head = parseLines(readChunk(file, stat.size, false))
  const meta = head.find((d) => d.type === 'session_meta')
  if (!meta || !meta.payload) return null
  const id = meta.payload.id || path.basename(file, '.jsonl')
  let title = null
  for (const d of head) {
    const p = d.payload
    if (d.type !== 'response_item' || !p || p.type !== 'message' || p.role !== 'user') continue
    for (const c of Array.isArray(p.content) ? p.content : []) {
      const text = typeof c.text === 'string' ? c.text.trim() : ''
      if (text && text[0] !== '<' && text[0] !== '#') {
        title = text.split('\n')[0].slice(0, 80)
        break
      }
    }
    if (title) break
  }
  const tail = parseLines(readChunk(file, stat.size, true))
  let state = 'done'
  let at = stat.mtimeMs
  for (let i = tail.length - 1; i >= 0; i--) {
    const d = tail[i]
    const kind = d.type === 'event_msg' && d.payload ? d.payload.type : null
    if (kind === 'task_complete' || kind === 'turn_aborted') {
      state = 'done'
      at = ms(d.timestamp) || at
      break
    }
    if (kind === 'task_started') {
      state = Date.now() - stat.mtimeMs < 2 * STALE_MS ? 'working' : 'done'
      at = ms(d.timestamp) || at
      break
    }
  }
  return {
    terminalId: agent + ':' + id,
    sessionId: id,
    agent,
    title: title || agent.charAt(0).toUpperCase() + agent.slice(1) + ' session ' + String(id).slice(0, 8),
    named: !!title,
    state,
    stateStartedAt: at,
    cwd: meta.payload.cwd || null,
    startedAt: ms(meta.payload.timestamp) || stat.birthtimeMs,
  }
}

function recentFiles(dir, since, depth, out) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    return out
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      if (depth > 0 && !e.name.endsWith('.artifacts') && e.name !== 'subagents') recentFiles(full, since, depth - 1, out)
    } else if (e.name.endsWith('.jsonl')) {
      try {
        const stat = fs.statSync(full)
        if (stat.mtimeMs >= since && stat.size > 0) out.push({ file: full, stat })
      } catch (error) {
        // gone between the listing and the stat
      }
    }
  }
  return out
}

const traeRow = rolloutRow('trae')
const codexRow = rolloutRow('codex')

// options: { hours, agents, claudeDir, traeDir, codexDir, focusFolder, settings } (all optional)
function scan(options) {
  options = options || {}
  const hours = options.hours || 2
  const since = Date.now() - hours * 3600 * 1000
  const rows = []
  const wanted = options.agents || ['claude', 'trae', 'codex']
  const sources = [
    ['claude', options.claudeDir || CLAUDE_DIR, 1, claudeRow],
    ['trae', options.traeDir || TRAE_DIR, 3, traeRow],
    ['codex', options.codexDir || CODEX_DIR, 3, codexRow],
  ].filter(([agent]) => wanted.includes(agent))
  for (const [, dir, depth, make] of sources) {
    for (const { file, stat } of recentFiles(dir, since, depth, [])) {
      const hit = cache.get(file)
      // states also depend on how long the file has been quiet, so a cached row only lasts a while
      if (hit && hit.mtimeMs === stat.mtimeMs && Date.now() - hit.readAt < 10000) {
        if (hit.row) rows.push(hit.row)
        continue
      }
      let row = null
      try {
        row = make(file, stat)
      } catch (error) {
        row = null
      }
      cache.set(file, { mtimeMs: stat.mtimeMs, readAt: Date.now(), row })
      if (row) rows.push(row)
    }
  }
  // Idle sessions are only worth a seat in the break room for a while: a Claude session for the
  // whole window, a finished one-shot TRAE run for 15 minutes.
  const now = Date.now()
  const shown = rows.filter((r) => r.state !== 'done' || now - r.stateStartedAt < (r.agent === 'trae' ? 15 * 60 * 1000 : hours * 3600 * 1000))
  rows.length = 0
  rows.push(...shown)
  for (const r of rows) {
    r.ws = r.cwd || ''
    r.project = r.cwd ? path.basename(r.cwd) : 'Unknown'
    r.wsName = r.project
    r.task = null
    r.bossKey = null
  }
  // A Claude session that is waiting on a `traecli` or `codex exec` command is working with the
  // session of that agent that is running in the same folder.
  for (const boss of rows.filter((r) => r.waitingOn)) {
    const workers = rows.filter((r) => r.agent === boss.waitingOn && r.ws === boss.ws && r.state === 'working')
    workers.sort((a, b) => Math.abs(a.startedAt - boss.stateStartedAt) - Math.abs(b.startedAt - boss.stateStartedAt))
    if (workers[0] && !workers[0].bossKey) {
      workers[0].task = { title: workers[0].title }
      workers[0].bossKey = 't:' + boss.terminalId
    }
  }
  for (const r of rows) {
    r.helpers = r.agent === 'claude' && r.state === 'working' && r.file ? helpersOf(r) : []
  }
  // Two agents that changed the same file in the last 15 minutes: one may overwrite the other.
  for (const r of rows) r.clash = null
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i]
      const b = rows[j]
      const shared = (a.edits || []).filter((f) => (b.edits || []).includes(f))
      if (!shared.length) continue
      const name = path.basename(shared[0])
      if (!a.clash) a.clash = { file: name, withKey: 't:' + b.terminalId, more: shared.length - 1 }
      if (!b.clash) b.clash = { file: name, withKey: 't:' + a.terminalId, more: shared.length - 1 }
    }
  }
  // The session files do not say how large the model's window is, so the bar is only drawn
  // when the person has set it. A session already past that size must be on the large window.
  const windowSize = options.contextWindow || 0
  for (const r of rows) {
    r.contextMax = r.context && windowSize ? (r.context > windowSize ? Math.max(1000000, windowSize) : windowSize) : null
  }
  return {
    type: 'snapshot',
    // file paths stay on this side: only the name of a shared file goes to the page
    rows: rows.map(({ file, edits, ...rest }) => rest),
    focusProject: options.focusFolder ? path.basename(options.focusFolder) : null,
    settings: options.settings || {},
  }
}

// For the status bar and notifications.
function summary(rows) {
  const needs = rows.filter((r) => r.state === 'blocked' || r.state === 'waiting')
  const working = rows.filter((r) => r.state === 'working')
  return { needs: needs.length, working: working.length, idle: rows.length - needs.length - working.length, needing: needs }
}
// Rows that need you now and did not at the last look. `seen` is a Set the caller keeps.
function newlyNeeding(seen, rows) {
  const now = new Set(summary(rows).needing.map((r) => r.terminalId))
  const fresh = rows.filter((r) => now.has(r.terminalId) && !seen.has(r.terminalId))
  seen.clear()
  for (const id of now) seen.add(id)
  return fresh
}
// "Finished, not read yet": an agent that finished while you were not looking at this window.
// `memory` is a Map the caller keeps. The mark stays until markRead, or until it works again.
function trackUnread(memory, rows, focused) {
  for (const r of rows) {
    const prev = memory.get(r.terminalId)
    let unread = prev ? prev.unread : false
    if (r.state !== 'done') unread = false
    else if (prev && prev.state !== 'done' && !focused) unread = true
    memory.set(r.terminalId, { state: r.state, unread })
    r.unread = unread
  }
  return rows
}
function markRead(memory, id) {
  for (const [key, value] of memory) if (!id || key === id) value.unread = false
}

module.exports = { scan, summary, newlyNeeding, trackUnread, markRead, claudeExtras, claudeRow, traeRow, codexRow, projectRoot, helpersOf }

// Agent Office worker. It only reads: the workspace list, each workspace's agents and terminal
// names, and the session history list (titles and counts, never the conversation).
// What it does: focus a terminal or open a workspace when you click a character or ask for the
// next agent that needs you, update its own status bar item, and (only if you turn the setting on)
// show a desktop notification when an agent starts needing you.
// No file access, no network, no terminal input.

const POLL_MS = 10000
const DEFAULTS = { notify: false, statusBar: true, longWaitMinutes: 5, longRunMinutes: 30 }

function message(error) {
  return (error && error.code ? error.code + ': ' : '') + (error && error.message ? error.message : String(error))
}
const needsYou = (a) => a.state === 'blocked' || a.state === 'waiting'
const keyOf = (a) => a.terminalId || a.sessionId || a.paneKey || a.title || '?'

export default function activate(orca) {
  const call = (method, params) => orca.host.call(method, params || {})

  async function readSettings() {
    try {
      const res = await call('settings.get')
      return Object.assign({}, DEFAULTS, (res && res.settings) || {})
    } catch (error) {
      return Object.assign({}, DEFAULTS)
    }
  }

  async function snapshot() {
    const out = { workspaces: [], sessions: {}, focus: null, errors: [], settings: await readSettings() }

    let workspaces = []
    try {
      const res = await call('workspace.list', { includeStatus: true })
      workspaces = res.workspaces || []
    } catch (error) {
      out.errors.push('workspace.list ' + message(error))
    }

    // which project you are looking at now, so the office can show only that one
    try {
      const c = await call('workspace.readContext')
      if (c) {
        const w = workspaces.find((x) => x.id === c.workspaceId) || workspaces.find((x) => x.name === c.displayName)
        out.focus = { project: w ? w.project || w.name : c.displayName || null }
      }
    } catch (error) {
      out.errors.push('workspace.readContext ' + message(error))
    }

    for (const w of workspaces.slice(0, 40)) {
      let agents = []
      try {
        const res = await call('agents.list', { workspaceId: w.id })
        agents = res.agents || []
      } catch (error) {
        out.errors.push('agents.list ' + w.name + ' ' + message(error))
        continue
      }
      if (!agents.length) continue
      const terminals = {}
      try {
        const res = await call('terminal.list', { workspaceId: w.id })
        for (const t of res.terminals || []) if (t.title) terminals[t.id] = t.title
      } catch (error) {
        // names fall back to the session history
      }
      out.workspaces.push({ id: w.id, name: w.name, project: w.project || null, unread: !!(w.status && w.status.unread), agents, terminals })
    }

    try {
      const res = await call('agent.listSessions', { limit: 200 })
      for (const s of res.sessions || []) {
        out.sessions[s.sessionId] = { title: s.title, messages: s.messageCount, tokens: s.totalTokens, updated: s.updatedAt || 0 }
      }
    } catch (error) {
      out.errors.push('agent.listSessions ' + message(error))
    }
    return out
  }

  async function focus(input) {
    if (input && input.terminalId) {
      const res = await call('terminal.focus', { terminalId: input.terminalId })
      return { focused: !!res.focused }
    }
    if (input && input.workspaceId) {
      await call('workspace.open', { workspaceId: input.workspaceId })
      return { focused: true }
    }
    return { focused: false }
  }

  // One flat row per agent, with the best name Orca can give.
  function rows(snap) {
    const list = []
    for (const w of snap.workspaces) {
      for (const a of w.agents) {
        const session = a.sessionId && snap.sessions[a.sessionId]
        list.push({
          key: keyOf(a),
          state: a.state,
          since: a.stateStartedAt || 0,
          terminalId: a.terminalId || null,
          workspaceId: w.id,
          name: (a.terminalId && w.terminals[a.terminalId]) || a.title || (session && session.title) || a.agent || 'An agent',
        })
      }
    }
    return list
  }
  const longestWaiting = (list) => list.filter(needsYou).sort((x, y) => x.since - y.since)[0] || null

  // ---------- status bar counter and notifications ----------
  const seen = new Set()
  let first = true
  let busy = false
  async function tick() {
    if (busy) return
    busy = true
    try {
      const snap = await snapshot()
      const list = rows(snap)
      const needing = list.filter(needsYou)
      const working = list.filter((a) => a.state === 'working').length
      const show = snap.settings.statusBar !== false && list.length > 0
      try {
        await call(
          'statusBar.update',
          needing.length
            ? {
                id: 'office',
                visible: show,
                icon: 'bell',
                tone: 'warning',
                text: needing.length + (needing.length === 1 ? ' needs you' : ' need you'),
                tooltip: needing.map((a) => a.name).join(', ').slice(0, 250),
              }
            : { id: 'office', visible: show, icon: 'agent', tone: 'neutral', text: working + ' working', tooltip: 'Agent Office' }
        )
      } catch (error) {
        // no status bar on this host
      }

      const fresh = needing.filter((a) => !seen.has(a.key))
      seen.clear()
      for (const a of needing) seen.add(a.key)
      if (!first && fresh.length && snap.settings.notify === true) {
        try {
          await call('notifications.show', {
            title: fresh.length === 1 ? 'An agent needs you' : fresh.length + ' agents need you',
            body: fresh.map((a) => a.name).join(', ').slice(0, 200),
          })
        } catch (error) {
          // notifications are optional
        }
      }
      first = false
    } finally {
      busy = false
    }
  }
  let soon = null
  const tickSoon = () => {
    if (soon) return
    soon = setTimeout(() => {
      soon = null
      tick().catch(() => {})
    }, 300)
    if (soon.unref) soon.unref()
  }

  orca.panels.handle('office.snapshot', snapshot)
  orca.panels.handle('office.focus', focus)
  orca.panels.handle('office.tick', async () => {
    await tick()
    return { ok: true }
  })

  if (orca.commands && orca.commands.register) {
    orca.commands.register('office.next', async () => {
      const a = longestWaiting(rows(await snapshot()))
      if (!a) return 'No agent needs you right now.'
      await focus(a.terminalId ? { terminalId: a.terminalId } : { workspaceId: a.workspaceId })
      return 'Went to: ' + a.name
    })
  }
  if (orca.events && orca.events.on) orca.events.on('agent.status.changed', tickSoon)

  const timer = setInterval(() => tick().catch(() => {}), POLL_MS)
  if (timer.unref) timer.unref()
  tickSoon()
}

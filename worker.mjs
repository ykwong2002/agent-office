// Agent Office worker. It only reads: the workspace list, each workspace's agents and terminal
// names, and the session history list (titles and counts, never the conversation). The one thing
// it does is focus a terminal or open a workspace when you click a character.
// No file access, no network, no terminal input.

function message(error) {
  return (error && error.code ? error.code + ': ' : '') + (error && error.message ? error.message : String(error))
}

export default function activate(orca) {
  orca.panels.handle('office.snapshot', async () => {
    const out = { workspaces: [], sessions: {}, focus: null, errors: [] }

    let workspaces = []
    try {
      const res = await orca.host.call('workspace.list', { includeStatus: true })
      workspaces = res.workspaces || []
    } catch (error) {
      out.errors.push('workspace.list ' + message(error))
    }

    // which project you are looking at now, so the office can show only that one
    try {
      const c = await orca.host.call('workspace.readContext', {})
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
        const res = await orca.host.call('agents.list', { workspaceId: w.id })
        agents = res.agents || []
      } catch (error) {
        out.errors.push('agents.list ' + w.name + ' ' + message(error))
        continue
      }
      if (!agents.length) continue
      const terminals = {}
      try {
        const res = await orca.host.call('terminal.list', { workspaceId: w.id })
        for (const t of res.terminals || []) if (t.title) terminals[t.id] = t.title
      } catch (error) {
        // names fall back to the session history
      }
      out.workspaces.push({ id: w.id, name: w.name, project: w.project || null, agents, terminals })
    }

    try {
      const res = await orca.host.call('agent.listSessions', { limit: 200 })
      for (const s of res.sessions || []) {
        out.sessions[s.sessionId] = { title: s.title, messages: s.messageCount, tokens: s.totalTokens }
      }
    } catch (error) {
      out.errors.push('agent.listSessions ' + message(error))
    }
    return out
  })

  orca.panels.handle('office.focus', async (input) => {
    if (input && input.terminalId) {
      const res = await orca.host.call('terminal.focus', { terminalId: input.terminalId })
      return { focused: !!res.focused }
    }
    if (input && input.workspaceId) {
      await orca.host.call('workspace.open', { workspaceId: input.workspaceId })
      return { focused: true }
    }
    return { focused: false }
  })
}

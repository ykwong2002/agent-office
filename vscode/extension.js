// Agent Office for VS Code: the view, the status bar counter and the alerts.
// The session-file reader is in scan.js.

const vscode = require('vscode')
const fs = require('fs')
const path = require('path')
const { scan, summary, newlyNeeding, trackUnread, markRead } = require('./scan')

const POLL_MS = 3000

function config() {
  return vscode.workspace.getConfiguration('agentOffice')
}
const unreadMemory = new Map()
function snapshot() {
  const snap = rawSnapshot()
  // an agent that finishes while this window is not in front is "finished, not read"
  trackUnread(unreadMemory, snap.rows, vscode.window.state.focused)
  return snap
}
function rawSnapshot() {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
  const c = config()
  return scan({
    hours: c.get('recentHours', 2),
    agents: c.get('agents', ['claude', 'trae', 'codex']),
    focusFolder: folder ? folder.uri.fsPath : null,
    contextWindow: c.get('contextWindow', 0),
    settings: {
      chime: c.get('chime', false),
      idleAwayMinutes: c.get('idleAwayMinutes', 240),
      sleepMinutes: c.get('sleepMinutes', 10),
      longWaitMinutes: c.get('longWaitMinutes', 5),
      longRunMinutes: c.get('longRunMinutes', 30),
    },
  })
}

function nonce() {
  let s = ''
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  for (let i = 0; i < 32; i++) s += chars[Math.floor(Math.random() * chars.length)]
  return s
}

class OfficeView {
  constructor(context) {
    this.context = context
    this.view = null
  }
  resolveWebviewView(view) {
    this.view = view
    view.webview.options = { enableScripts: true, localResourceRoots: [] }
    const n = nonce()
    const file = path.join(this.context.extensionPath, 'media', 'index.html')
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${n}';" />`
    view.webview.html = fs
      .readFileSync(file, 'utf8')
      .replace('<meta charset="utf-8" />', '<meta charset="utf-8" />\n    ' + csp)
      .replace(/<script>/g, `<script nonce="${n}">`)
    view.webview.onDidReceiveMessage((m) => {
      if (m && m.type === 'ready') this.push(snapshot())
      if (m && m.type === 'read') markRead(unreadMemory, m.id)
    })
    view.onDidChangeVisibility(() => this.push(snapshot()))
    view.onDidDispose(() => {
      this.view = null
    })
    this.push(snapshot())
  }
  push(snap) {
    if (!this.view || !this.view.visible) return
    this.view.webview.postMessage(snap)
  }
  next() {
    if (this.view) this.view.webview.postMessage({ type: 'next' })
  }
}

function activate(context) {
  const office = new OfficeView(context)
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 50)
  bar.command = 'agentOffice.next'
  const seen = new Set()
  let first = true

  const tick = () => {
    let snap
    try {
      snap = snapshot()
    } catch (error) {
      return
    }
    office.push(snap)
    // the counter and the alerts cover the folder you have open, or everything if none is open
    const mine = snap.focusProject ? snap.rows.filter((r) => r.project === snap.focusProject) : snap.rows
    const sum = summary(mine)
    const toRead = mine.filter((r) => r.unread).length
    if (sum.needs) {
      bar.text = `$(bell-dot) ${sum.needs} need${sum.needs === 1 ? 's' : ''} you`
      bar.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground')
      bar.tooltip = sum.needing.map((r) => r.title).join('\n')
    } else {
      bar.text = `$(organization) ${sum.working} working` + (toRead ? ` · ${toRead} to read` : '')
      bar.backgroundColor = undefined
      bar.tooltip = 'Agent Office'
    }
    if (config().get('statusBar', true) && mine.length) bar.show()
    else bar.hide()

    const fresh = newlyNeeding(seen, mine)
    if (!first && fresh.length && config().get('notify', false)) {
      const text = fresh.length === 1 ? `${fresh[0].title} needs you` : `${fresh.length} agents need you`
      vscode.window.showInformationMessage(text, 'Show office').then((pick) => {
        if (pick) vscode.commands.executeCommand('agentOffice.next')
      })
    }
    first = false
  }
  const timer = setInterval(tick, POLL_MS)
  tick()

  context.subscriptions.push(
    bar,
    { dispose: () => clearInterval(timer) },
    vscode.window.registerWebviewViewProvider('agentOffice.view', office, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('agentOffice.show', () => vscode.commands.executeCommand('agentOffice.view.focus')),
    vscode.commands.registerCommand('agentOffice.next', async () => {
      await vscode.commands.executeCommand('agentOffice.view.focus')
      office.next()
    })
  )
}
function deactivate() {}

module.exports = { activate, deactivate }

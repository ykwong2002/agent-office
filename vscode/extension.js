// Agent Office for VS Code: the view. The session-file reader is in scan.js.

const vscode = require('vscode')
const fs = require('fs')
const path = require('path')
const { scan } = require('./scan')

const POLL_MS = 3000

function snapshot() {
  const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
  const config = vscode.workspace.getConfiguration('agentOffice')
  return scan({
    hours: config.get('recentHours', 2),
    agents: config.get('agents', ['claude', 'trae', 'codex']),
    focusFolder: folder ? folder.uri.fsPath : null,
    settings: {
      chime: config.get('chime', false),
      idleAwayMinutes: config.get('idleAwayMinutes', 240),
      sleepMinutes: config.get('sleepMinutes', 10),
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
    this.timer = null
  }
  resolveWebviewView(view) {
    view.webview.options = { enableScripts: true, localResourceRoots: [] }
    const n = nonce()
    const file = path.join(this.context.extensionPath, 'media', 'index.html')
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${n}';" />`
    view.webview.html = fs
      .readFileSync(file, 'utf8')
      .replace('<meta charset="utf-8" />', '<meta charset="utf-8" />\n    ' + csp)
      .replace(/<script>/g, `<script nonce="${n}">`)
    const push = () => {
      if (!view.visible) return
      try {
        view.webview.postMessage(snapshot())
      } catch (error) {
        // try again on the next tick
      }
    }
    view.webview.onDidReceiveMessage((m) => {
      if (m && m.type === 'ready') push()
    })
    view.onDidChangeVisibility(push)
    this.timer = setInterval(push, POLL_MS)
    view.onDidDispose(() => clearInterval(this.timer))
    push()
  }
}

function activate(context) {
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('agentOffice.view', new OfficeView(context), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('agentOffice.show', () => vscode.commands.executeCommand('agentOffice.view.focus'))
  )
}
function deactivate() {}

module.exports = { activate, deactivate }

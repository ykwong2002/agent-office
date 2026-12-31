# Changelog

## 0.5.0 (31 Dec 2026)

- A team now gathers at one desk: the coordinator sits and its workers stand at the sides. The rug, the border and the dotted line between two desks are gone.
- "Finished, not read": a ticked page over an agent whose result you have not looked at, and a "to read" count.
- Long-run clock after 30 minutes of work without a stop (a setting in both hosts).
- VS Code, Claude sessions: a loop mark for four identical tool calls in a row; a same-file warning when two agents changed one file in the last 15 minutes; context size per session, with a bar once `agentOffice.contextWindow` is set.
- Orca: sessions used today and the tokens in them, under the list.
- Fix: the "All projects" button was cut short by an old width rule.

## 0.4.1 (31 Dec 2026)

- Orca: a status bar counter, an optional desktop notification and a "go to the next agent that needs you" command, as in VS Code. Three settings under the plugin in Orca's Settings.
- Orca asks for two more kinds of access: show notifications, and its own settings. Updating needs a new approval.
- Tests for the Orca worker.
- Fix: the "need you" warning on the "All projects" button was cut off in a narrow panel.

## 0.4.0 (30 Dec 2026)

- VS Code: a status bar counter ("2 need you", or how many are working) that works with the office closed.
- VS Code: an optional notification when an agent starts needing you (`agentOffice.notify`).
- "Go to the next agent that needs you": click the "need you" count, or run the VS Code command. It picks the one that has waited longest.
- An agent that has needed you for more than five minutes turns red in the office and in the list.
- The top strip fits a narrow side bar.

## 0.3.0 (30 Dec 2026)

- Every agent type has its own shirt colour and chest mark (Claude, Trae, Codex, Gemini, Cursor, Copilot and more; others get the first letter of their name).
- VS Code: reads Codex CLI sessions, pairs a Claude session with the Codex or TRAE run it is waiting on, and shows Claude's running sub-agents as small helpers beside the desk.
- VS Code settings: which agents to read, chime, when idle agents fall asleep and when they go home.
- The office adapts to its width: three or four desks per row and more armchairs when the panel is wide.
- A full break room gets longer instead of stacking people.
- An agent idle for more than four hours goes home: it leaves the office and stays in the list.
- A view button switches between office, list, or both.

## 0.2.0 (30 Dec 2026)

- Tests: 19 unit tests for the office logic and the VS Code session reader, and a picture test that renders six demo scenes.
- The office logic moved to `panel/logic.js` and the VS Code reader to `vscode/scan.js`, so both can be tested without a host.
- MIT licence, contributing guide, and a GitHub Actions run of the unit tests.
- Fixed: in VS Code only the first script on the page got its security nonce.
- New demo scenes: `#needs`, `#team3`.

## 0.1.0 (30 Dec 2026)

- First version: pixel office for Orca with desks, break room, teams, model shirts and marks, name tags and hover details.
- Orca worker for real session names, every workspace and click to focus.
- One office per project, with an "All projects" view.
- Status strip, optional chime, walking through doorways.
- VS Code extension that reads Claude Code and TRAE session files.

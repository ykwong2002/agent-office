# Changelog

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

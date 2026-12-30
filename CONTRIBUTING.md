# Contributing

## Commit messages

Every commit starts with one of three prefixes, with the part of the project in brackets:

- `feat(scope): ` a new thing a user can see or use
- `fix(scope): ` a bug fix
- `chore(scope): ` everything else: tests, docs, build, clean-up

Scopes in use: `panel`, `orca`, `vscode`, `tests`, `docs`, `repo`.

One kind per commit. If a change is part feature and part fix, split it.

```
feat(vscode): show Claude sub-agents beside their parent
fix(panel): keep break-room name tags inside the picture
chore(tests): add made-up session files for the reader
```

## Layout

| Path | What it is |
|---|---|
| `panel/index.html` | The office: all drawing, shared by Orca and VS Code |
| `panel/logic.js` | Decisions with no drawing: teams, desks, ordering, walking paths |
| `worker.mjs` | Orca worker: reads workspaces, agents and session titles |
| `vscode/scan.js` | VS Code reader: works out each session's state from its file |
| `vscode/extension.js` | VS Code view wiring |
| `tests/` | Unit tests and the picture test |

## Before you push

```sh
node --test tests/*.test.js     # unit tests
./tests/render.sh               # draws every demo scene, fails on a script error
orca plugin validate .          # if you have Orca
```

Look at the pictures in `tests/out/` after a drawing change. A scene can be free of errors and still look wrong.

## Rules

- No network requests, anywhere.
- The Orca worker only calls Orca's own methods. It does not read files.
- Screenshots in the repo use demo data only.
- All art is drawn in code. Do not add sprites from other projects or games.

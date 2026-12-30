# Agent Office

A pixel office for [Orca](https://github.com/stablyai/orca). Each coding agent open in Orca is a small worker in the right sidebar.

![Agent Office](preview.png)

## What it shows

- **Working**: sits at a desk with a typing bubble and a green light on the laptop.
- **Needs you**: a yellow "!" bubble, and the office border pulses orange. An optional chime can play.
- **Idle**: goes to the break room. After 10 minutes it falls asleep.
- **Working together**: an agent that handed a task to another agent sits beside it on a coloured rug, with a note travelling between the two desks. The coordinator stays at its desk and reads "Waiting on #2" while its worker is busy.
- **Model**: shirt colour and a small chest mark (orange Claude, green Trae, blue Codex).
- **Session**: a name tag under each agent. Hover for session, model, workspace, state, message and token counts. Click to jump to that session.
- **Projects**: the office shows the project you are looking at. "All projects" shows every project in its own block of desks.

## Install

Needs Orca 1.4.259 or newer.

```sh
orca plugin install <this repository's URL>
```

Orca lists the access below and asks you to approve it.

## Access it asks for

| Access | Why |
|---|---|
| Runs its own code (`worker.mjs`, about 70 lines) | Orca only gives session names and other workspaces to a plugin worker |
| Read workspaces, terminals and agent status | To draw the office |
| Read the session history list | Session titles and message/token counts. Never the conversation |
| Open workspaces and focus terminals | Click a character to jump to it. Orca bundles this with rename and hide; the code only calls focus and open |

It makes no network requests, reads no files, and never types into a terminal.

## Limits

- Who handed a task to whom is inferred. Orca says an agent was handed a task, but not by whom. The coordinator is picked as an agent in the same workspace with no task of its own.
- Agent states are the four Orca reports: working, blocked, waiting, done.
- Above about 10 agents in one project the office is taller than the sidebar.

## Develop

```sh
orca plugin validate .
orca plugin dev watch .
```

Open `panel/index.html` in a browser to see it on demo data (`#still-all` for a still picture of all projects, `#many14` to add 14 agents).

All art is drawn in code in `panel/index.html`.

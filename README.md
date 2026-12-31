# Agent Office

A pixel office for [Orca](https://github.com/stablyai/orca). Each coding agent open in Orca is a small worker in the right sidebar.

![Agent Office](preview.png)

## Why use it

- **Everything stays on your computer.** It makes no network requests and sends nothing anywhere. There is no account, no server and no telemetry. All the art is drawn in code, so it loads nothing from the internet either.
- **See who needs you at a glance.** An agent waiting on you gets a yellow "!" bubble, the office border pulses orange, and it moves to the top of the list. You do not have to click through tabs to find the one that is stuck.
- **See who is busy and who is idle.** Working agents are at their desks. Idle ones are in the break room, and the ones that have been idle a long time are asleep.
- **See who is working with whom.** A coordinator and the worker it handed a task to sit side by side, so you can tell "waiting on another agent" from "waiting on you".
- **One room per project.** You only see the agents of the project you are in, with a warning if an agent in another project needs you.
- **Read-only by design.** It never types into a terminal, never starts or stops an agent, and never reads a conversation in Orca. The whole thing is two small files you can read: `panel/index.html` and `worker.mjs`.
- **Works in Orca and in VS Code** from the same drawing code.

## What it shows

- **Working**: sits at a desk with a typing bubble and a green light on the laptop.
- **Needs you**: a yellow "!" bubble, and the office border pulses orange. It turns red after five minutes. An optional chime can play. Click the "need you" count to jump to the one that has waited longest.
- **Alerts with the office closed** (Orca and VS Code): a status bar counter, and an optional desktop notification (off until you turn it on in settings). Press the counter, or run "Agent Office: Go to the next agent that needs you", to jump to the one that has waited longest.
- **Idle**: goes to the break room. After 10 minutes it falls asleep.
- **Working together**: a team gathers at one desk. The agent that handed out the task sits; its workers stand at the two sides of the desk, and they take turns talking. The coordinator reads "Waiting on #2" while its worker is busy.
- **Finished, not read**: an agent that finished while you were away holds up a ticked page, and the top strip counts "to read". In Orca this follows Orca's own unread mark for the workspace. In VS Code it means "finished while this window was not in front"; click the agent to clear it.
- **Long run**: an agent that has worked for more than 30 minutes without stopping gets a clock mark, so you can check it is still on track.
- **Repeating one call** (VS Code, Claude): four identical tool calls in a row get a loop mark.
- **Same file** (VS Code, Claude): two agents that changed the same file in the last 15 minutes both get a red mark, and the list names the file.
- **Tokens and context**: Orca shows how many sessions you used today and the tokens in them. VS Code shows the size of each Claude session's context; set `agentOffice.contextWindow` to your model's window to get a bar that turns amber and red as it fills.
- **Model**: shirt colour and a small chest mark for each agent type (orange Claude, green Trae, blue Codex, purple Gemini and so on).
- **Sub-agents** (VS Code): Claude's running sub-agents stand beside its desk as small helpers.
- **Gone home**: an agent idle for more than four hours leaves the office and stays in the list.
- **Any width**: more desks per row and more armchairs when the panel is wide; a full break room gets longer.
- **Session**: a name tag under each agent. Hover for session, model, workspace, state, message and token counts. Click to jump to that session.
- **Projects**: the office shows the project you are looking at. "All projects" shows every project in its own block of desks.

## Install

Needs Orca 1.4.259 or newer.

```sh
orca plugin install <this repository's URL>
```

Orca lists the access below and asks you to approve it.

## VS Code

The same office also runs in VS Code, as a view in the Explorer side bar (drag it anywhere).

```sh
cd vscode && ./build.sh
code --install-extension agent-office.vsix
```

VS Code has no agent-status feed, so the extension reads the session files on this computer: Claude Code (`~/.claude/projects`), TRAE CLI (`~/.trae/cli/sessions`) and Codex CLI (`~/.codex/sessions`). It reads the head and tail of files that changed in the last two hours (setting `agentOffice.recentHours`), writes nothing and makes no network requests.

States are worked out from the last entries of each file, so they are less exact than in Orca:

- "Needs you" is certain when the agent asked a question. A permission prompt is a guess: a quick tool call that has been pending for more than 25 seconds.
- A Claude session waiting on a `traecli` or `codex exec` command is paired with that agent's session running in the same folder.
- Settings (`agentOffice.*`): which agents to read, the hours window, chime, sleep and go-home times.
- Clicking a character does nothing in VS Code.

## Access it asks for (Orca)

| Access | Why |
|---|---|
| Runs its own code (`worker.mjs`, about 200 lines) | Orca only gives session names and other workspaces to a plugin worker |
| Read workspaces, terminals and agent status | To draw the office |
| Read the session history list | Session titles and message/token counts. Never the conversation |
| Open workspaces and focus terminals | Click a character to jump to it. Orca bundles this with rename and hide; the code only calls focus and open |
| Show desktop notifications | Only when you turn on "Notify when an agent needs you" |
| Read and change its own settings | The three settings under the plugin in Orca's Settings. The code only reads them |

The worker stays running while the plugin is enabled, so the status bar counter is right with the panel closed. It looks at the agent list every ten seconds and when an agent changes state. `tests/worker.test.js` checks that it calls nothing outside this table.

It makes no network requests, reads no files, and never types into a terminal.

## Limits

- Who handed a task to whom is inferred. Orca says an agent was handed a task, but not by whom. The coordinator is picked as an agent in the same workspace with no task of its own.
- Agent states are the four Orca reports: working, blocked, waiting, done.
- Above about 10 agents in one project the office is taller than the sidebar.
- Orca marks a whole workspace as unread, not one agent, so the page goes to the agent in it that finished last.
- The long-run clock in VS Code counts from your last prompt. A message you send in the middle of a turn restarts it.
- The session files do not say how large the model's context window is, so the context bar needs the setting.
- The loop mark, the same-file warning and the context size are read from Claude Code's session files; TRAE and Codex sessions do not get them yet.

## Develop

```sh
orca plugin validate .
orca plugin dev watch .

node --test tests/*.test.js   # unit tests
./tests/render.sh             # draws every demo scene into tests/out/
```

Open `panel/index.html` in a browser to see it on demo data. Add scene flags after `#`, joined by `-`: `still`, `all`, `needs`, `flags`, `team3`, `many14`.

All art is drawn in code in `panel/index.html`. See [CONTRIBUTING.md](CONTRIBUTING.md) for the layout and commit rules.

## Licence

MIT.

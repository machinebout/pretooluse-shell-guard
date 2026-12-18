# shell-guard-mod

The shell guard of this repository as a Claude Code **mod**: its handler runs inside Claude Code instead of as a
separate process, so a risky command gets a real question with two buttons, **Run it** and **Refuse**, and a
dangerous one is refused before any permission prompt appears.

Same 20 rules as the command hook in [`hooks/`](../hooks) (the table is in the [main README](../README.md#the-rules)),
read through the same forms a permission rule does not match: a path in front of the program, `sudo`, `env`,
`bash -c "..."`, `cmd /c`, `powershell -Command`, `eval`, `$( )`, and git's `-C` and `-c`.

## What it can reach

A mod runs with your permissions, so read this before you install any mod, this one included.

```
claude plugin validate ./mod
  > ./register.js hooks: tool.call{tool=Bash|PowerShell}
  > ./register.js gating hook with .catch: tool.call{tool=Bash|PowerShell}
  > ./register.js calls: $.ui.ask
```

That is the whole footprint: one hook on Bash and PowerShell tool calls and one mods API call, the question. It
starts no process, reads and writes no file, makes no network request and calls no model. The two files are
[`hooks/register.js`](hooks/register.js) (about 50 lines) and [`hooks/engine.js`](hooks/engine.js) (the rules, generated
from the command hook with every Node import removed).

## Install

Needs Claude Code 2.1.287 or later (mods are on by default from that version).

```
/plugin marketplace add machinebout/pretooluse-shell-guard
/plugin install shell-guard-mod@machinebout-guard
```

To try it for one session without installing, clone the repository and start `claude --plugin-dir <clone>/mod`.
`/plugin` then shows `1 mod active`.

Install the mod **or** the command hook plugin (`shell-guard`), not both: they apply the same rules.

## What each kind of rule does

| Rule kind | In an interactive session | In `claude -p` (nobody to ask) |
| :- | :- | :- |
| deny (9 rules) | The command does not run. Claude reads the rule id and the reason. | The same. |
| ask (11 rules) | A question shows the rule, the reason and the command. Only **Run it** lets it go on, and Claude Code's own permission check still follows. | Refused: a question nobody answers counts as Refuse. |
| no rule | Goes on unchanged to your permission rules. | The same. |

If the guard itself throws or times out, the command is refused (the hook has a `.catch` handler), not waved through.

## Differences from the command hook

- No config file: the protected branches are `main`, `master`, `production`, `release/*`, and every rule has its
  default action. To change rules, use the command hook's copy install, which reads `guardrails.config.json`.
- A bare `git push` with no branch named is not matched against the protected branches, because the mod does not
  start `git` to ask for the current branch. `git push origin main` is.
- Where your organization's built-in guard or `allowManagedModsOnly` stops user mods, this mod does not load. The
  command hook still runs there.

## What was tested, and what was not

- `claude plugin test` on Claude Code 2.1.337, Windows 10: 8 tests pass. They send all 144 commands of the rule
  table through the real `tool.call` hook: 63 are refused with the right rule id, 28 are asked about (once
  answered Refuse, once Run it), 53 run unchanged and nobody is asked. A typed answer other than "Run it" refuses,
  and so does a question nobody can answer.
- A changed copy of the guard that lets everything through fails 5 of the 8 tests, so the tests can fail.
- `engine.js` gives the same action and rule id as the command hook's own `checkShell` on all 144 commands.
- `claude plugin validate --strict` passes for this folder and for the repository's marketplace file.
- Live session, 18 December 2026: Claude Code 2.1.337 on Windows 10, headless (`claude -p`), this folder loaded
  with `--plugin-dir`. `echo guard-live-test` ran. `git push --force origin main` was refused and the model
  received "Blocked by shell-guard (git-force-push) ...". `git reset --hard HEAD`, an ask rule, was refused with
  "Not run: shell-guard (git-reset-hard) asked the person and the answer was not "Run it"", because a headless
  run has nobody to ask. One deny rule and one ask rule were exercised that way. The question with its two
  buttons was therefore NOT seen on screen in a live session: only the test runner answered it.
- Not tested: the question as drawn in the Desktop app or the VS Code extension, the `/plugin install` lines
  above, macOS and Linux.

## Limits

A guardrail against an agent's mistakes, not a sandbox. It reads command text: a script that deletes files from
inside (`python cleanup.py`, `make clean`) is not seen.

## More

- For teams: [Claude Code Team Guardrails](https://machinebout.github.io/claude-code-team-guardrails/) adds three
  more hooks (secret files, protected paths, an audit log), settings presets for six stacks, managed settings
  templates, a CI workflow, review checklists, a policy template and a managed policy for mods with a tested policy mod (US$19).
- [Command guard tester](https://machinebout.github.io/claude-code-command-guard-tester/): paste commands in your
  browser and see which rule would stop each one.

MIT licence. Made by Machine Bout. An independent tool, not affiliated with or endorsed by Anthropic.

# Shell Guard

A Claude Code plugin with one PreToolUse hook. Before every Bash or PowerShell tool call it reads the command and
denies it, or asks you first, when it is one of the commands nobody wants an agent to run unasked: recursive
deletes of root, home, project or parent folders, force pushes, deleting a protected branch, `--no-verify`,
destructive SQL, a download piped into a shell, disk formatting, destroying cloud resources, publishing, `sudo`.

It reads through the forms that permission rules do not match: `/bin/rm`, `sudo`, `env`, `bash -c "..."`,
`cmd /c`, `powershell -Command`, `eval`, `$( )` and git's global options such as `git -C . push`.

## Install

```
/plugin install shell-guard --marketplace machinebout/pretooluse-shell-guard
```

On Claude Code versions before 2.1.275, in two steps:

```
/plugin marketplace add machinebout/pretooluse-shell-guard
/plugin install shell-guard@machinebout-guard
```

Needs Node.js 18 or later on the machine. No other setup. The hook never answers `allow`; it only denies, asks, or
stays silent and leaves the call to your normal permission rules.

## Rules and settings

The 20 rules and their default actions are listed in the
[repository README](https://github.com/machinebout/pretooluse-shell-guard#the-rules). The plugin runs with the
built-in defaults (protected branches `main`, `master`, `production`, `release/*`). To change a rule or the
protected branches, use the copy install described in the repository README: a plugin's folder is replaced on
every update, so a config file edited there would be lost.

## Tested

The script passes the repository's 155 checks (`node hooks/test/run-tests.mjs`) on Windows 10 with Node.js 24,
and this plugin folder and the marketplace file pass `claude plugin validate --strict`.

Run in a live session on 18 December 2026: Claude Code 2.1.337 on Windows 10, headless (`claude -p`), with this
folder loaded through `--plugin-dir`. `echo guard-live-test` ran; `git push --force origin main` was refused before
it ran, and the model received the rule's message ("Blocked by guard-shell (git-force-push): force push ..."). The
two `/plugin` install lines above were not run in that test. To repeat the check after installing, ask Claude to
run `git push --force` and expect the block message.

Want the whole setup reviewed for you? The [Claude Code Setup Audit](https://machinebout.github.io/claude-code-setup-audit/) returns a pull request with the config corrected, permission rules, a guard hook and a report of every finding (US$49 per repository).

MIT licence. Made by Machine Bout. Not affiliated with or endorsed by Anthropic.

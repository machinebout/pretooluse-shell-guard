# pretooluse-shell-guard

A PreToolUse hook for Claude Code that reads the shell command the agent is about to run and denies it, or asks
you first, when it is one of the commands nobody wants an agent to run unasked. One Node.js script, no
dependencies, MIT.

It exists because of one paragraph in the Claude Code permissions documentation: a Bash permission rule "matches
the command text Claude writes" and "isn't a security boundary around the program". The documentation's own table:

| Rule | Stops | Does not stop |
| :- | :- | :- |
| `Bash(rm *)` | `rm -rf build/` | `/bin/rm -rf build/`, `bash -c 'rm -rf build/'` |
| `Bash(git push *)` | `git push origin main` | `git -C . push origin main`, `git -c push.default=current push origin main` |

It then says: "To inspect the full command text with your own logic before it runs, use a PreToolUse hook."
This is that hook. It reads through a path in front of the program, `sudo`, `env`, `timeout`, `nohup`, `xargs`,
variable assignments, `sh -c "..."`, `bash -lc '...'`, `cmd /c`, `powershell -Command`, `eval`, `$( )`,
backticks, subshells and git's global options (`-C`, `-c`).

**Try it without installing anything:** the
[command guard tester](https://machinebout.github.io/claude-code-command-guard-tester/) runs the same code in
your browser. Paste commands, see what would be denied.

## Install as a plugin

```
/plugin install shell-guard --marketplace machinebout/pretooluse-shell-guard
```

That line works in one step on Claude Code 2.1.275 or later. On earlier versions:

```
/plugin marketplace add machinebout/pretooluse-shell-guard
/plugin install shell-guard@machinebout-guard
```

The plugin runs the same script with the built-in defaults. The plugin folder and the marketplace file pass
`claude plugin validate --strict`, and the plugin was run in a live session (see "What was tested"). To change rules or the
protected branches, use the copy install below (a plugin's folder is replaced on every update).

## Install as a mod (a real question with buttons)

On Claude Code 2.1.287 or later the same rules also ship as a **mod**, a plugin whose handler runs inside Claude
Code. A risky command gets a question with two buttons, Run it and Refuse; a dangerous one is refused outright.

```
/plugin marketplace add machinebout/pretooluse-shell-guard
/plugin install shell-guard-mod@machinebout-guard
```

A mod runs with your permissions, so check what it reaches first: `claude plugin validate ./mod` lists one hook
(`tool.call` on Bash and PowerShell) and one call (`$.ui.ask`, the question). It starts no process, reads no file
and makes no network request. Details, differences from the command hook and its tests: [mod/README.md](mod/README.md).
Install the mod or the plugin above, not both.

## Install by copying

1. Copy the `hooks/` folder of this repository to `.claude/hooks/` in your project.
2. Add the hook to `.claude/settings.json` (merge it with what is there; settings files are strict JSON):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|PowerShell",
        "hooks": [
          { "type": "command", "command": "node", "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/guard-shell.mjs"] }
        ]
      }
    ]
  }
}
```

3. Run the tests: `node .claude/hooks/test/run-tests.mjs`. Expect `155 checks, 155 passed, 0 failed`.
4. Start Claude Code, run `/status` to confirm the project settings loaded, and ask it to run
   `git push --force`. You should see the block message.

Needs Node.js 18 or later on the machine.

## The rules

| Id | Default | What |
| :- | :- | :- |
| `rm-dangerous` | deny | Recursive delete of `/`, `~`, `.`, `..`, `*`, `.git`, a system folder or a drive root (`rm`, `Remove-Item`, `rd /s`) |
| `git-force-push` | deny | `git push --force`, `-f`, `--mirror`, `+refspec` (`--force-with-lease` passes) |
| `git-delete-protected` | deny | Deleting a protected branch, locally or on the remote |
| `git-no-verify` | deny | `--no-verify` on commit, push, merge |
| `git-push-protected` | ask | A push to a protected branch, named or current |
| `git-reset-hard` | ask | `git reset --hard` |
| `git-clean` | ask | `git clean -f` |
| `git-discard` | ask | `git checkout -- .`, `git restore .`, `git stash drop` / `clear` |
| `git-history-rewrite` | ask | `filter-branch`, `filter-repo`, `update-ref -d`, `reflog expire` |
| `git-hooks-path` | ask | Changing `core.hooksPath` |
| `sql-destructive` | deny | `DROP DATABASE / TABLE / SCHEMA`, `TRUNCATE TABLE`, `dropdb` |
| `pipe-to-shell` | deny | `curl ... \| sh`, `bash <(curl ...)`, `iwr ... \| iex` |
| `disk-destroy` | deny | `mkfs`, `dd of=/dev/...`, a redirect onto a disk device |
| `system-power` | deny | `shutdown`, `reboot`, `Restart-Computer` |
| `infra-destroy` | deny | `terraform destroy`, `kubectl delete ns`, `aws s3 rb`, `gh repo delete` and similar |
| `infra-risky` | ask | `terraform apply -auto-approve`, `kubectl delete`, `helm uninstall`, `docker system prune` |
| `publish` | ask | `npm publish`, `cargo publish`, `docker push`, `twine upload`, `gh release create` |
| `chmod-777` | ask | `chmod 777` |
| `sudo` | ask | Anything run through `sudo` or `doas` |
| `ps-encoded` | ask | `powershell -EncodedCommand` |

Change a rule or the protected branches in `.claude/hooks/guardrails.config.json`:

```json
{
  "protectedBranches": ["main", "release/*"],
  "rules": { "git-reset-hard": "deny", "sudo": "off" }
}
```

Each rule takes `"deny"`, `"ask"` or `"off"`. A missing or broken config file means the built-in defaults (with a
warning on stderr for a broken one), so a typo cannot switch the guard off.

The hook answers with the documented JSON (`hookSpecificOutput.permissionDecision` `deny` or `ask`, with a reason
Claude and you both see), or prints nothing, which leaves the call to your normal permission rules. It never
answers `allow`.

## What was tested, and what was not

- `node hooks/test/run-tests.mjs`: 155 checks, all passing, on Windows 10 with Node.js 24. 148 commands checked
  against the rules, including the wrapped and prefixed forms above, and 7 runs of the script as a real process
  fed the JSON Claude Code sends on stdin.
- Run inside a live Claude Code session on 18 December 2026: Claude Code 2.1.337 on Windows 10, headless
  (`claude -p`), with the plugin folder loaded through `--plugin-dir`. `echo guard-live-test` ran;
  `git push --force origin main` was refused before it ran and the model received the rule's message. One deny
  rule was exercised that way, not all of them, and the `/plugin` install lines were not run in that test, so
  step 4 of the install is still your check.
- The mod (`mod/`): 8 tests pass in `claude plugin test` (all 144 table commands through its real hook), and it
  was run in the same kind of live headless session: the force push was refused, and `git reset --hard HEAD` was
  refused because a headless run has nobody to answer the question. The question's buttons were not seen on
  screen in a live session. Full list in [mod/README.md](mod/README.md).
- A bare `git push` on a protected branch is detected by asking git for the current branch. That lookup was tested
  with the branch name supplied, not against a real git installation.
- Not run on macOS or Linux. The script uses only Node's standard library; run the test file once on your machine.

## Limits

A guardrail against an agent's mistakes, not a sandbox. It reads command text: a script that deletes files from
inside (`python cleanup.py`, `make clean`) is not seen. For limits that do not depend on the command text, the
Claude Code documentation points to its sandbox. Expect an occasional false block; the message names the rule id.

## More

- For teams: [Claude Code Team Guardrails](https://machinebout.github.io/claude-code-team-guardrails/) adds three
  more hooks (secret files, protected paths, an audit log), settings presets for six stacks, managed settings
  templates, a CI workflow, review checklists, a policy template and a managed policy for mods with a tested policy mod (US$19).
- Done for you: the [Claude Code Setup Audit](https://machinebout.gumroad.com/l/claude-code-setup-audit). Send a
  repository, get a pull request back within 3 days with the config corrected, permission rules, this hook wired in
  and AUDIT.md (US$49). [A real sample](https://github.com/machinebout/claude-code-setup-audit-sample/pull/1).
- [claude-setup-lint](https://github.com/machinebout/claude-setup-lint): checks `.mcp.json`, permission rules,
  subagent and skill files from the command line, in CI, or as an MCP server. Free, MIT.
- [Free hooks generator](https://machinebout.github.io/claude-code-hooks/) and
  [permissions builder](https://machinebout.github.io/claude-code-permissions/).

MIT licence. Made by Machine Bout. An independent tool, not affiliated with or endorsed by Anthropic.

# Security

## What this project is

A PreToolUse hook for Claude Code: one Node.js script with no dependencies. It reads the shell command an agent is
about to run and answers deny, ask, or nothing. It makes no network calls, reads no credentials and writes no files.

It is a guardrail, not a sandbox. A command it does not recognise passes through to Claude Code's normal permission
flow. The README section "Limits" lists what it does not catch.

## Reporting a problem

A command that should have been denied and was not is a security report here.

- If the repository's Security tab shows "Report a vulnerability", use it: the report stays private.
- Otherwise open an issue that says only that you have a security report, without the command or the details, and
  wait for an answer in that issue.

Please include the exact command text, your operating system, your Node.js version and your Claude Code version.

## Supported versions

Only the latest commit on `main` is supported.

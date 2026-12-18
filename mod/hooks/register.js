// register.js: the shell guard as a Claude Code mod. Claude Code calls register() once when the mod loads.
// One tool.call hook reads each Bash or PowerShell command before it runs:
//   deny rule  -> the command does not run, and Claude reads why
//   ask rule   -> a question with two buttons, Run it / Refuse; anything other than "Run it" refuses
//   no rule    -> the command goes on to Claude Code's own permission check, unchanged
// The rules are in engine.js (generated from hooks/guard-shell.mjs, the command hook in this repository).
// This file calls one mods API method, $.ui.ask. It starts no process, reads no file and makes no network request.

import { checkShell } from './engine.js'

const CONFIG = { protectedBranches: ['main', 'master', 'production', 'release/*'], rules: {} }
const short = (text) => (text.length > 300 ? text.slice(0, 300) + ' ...' : text)

async function guard($, e, next) {
  const command = String(e.command ?? '')
  const found = checkShell(command, CONFIG, { ps: e.tool === 'PowerShell' })
  if (!found) return next(e)

  if (found.action === 'deny') {
    return {
      deny: 'Blocked by shell-guard (' + found.id + '): ' + found.why +
        '. If this is really intended, the person at the keyboard runs it themselves.',
    }
  }

  // Start from the safe answer, so a question nobody answers refuses the command
  let answer = 'Refuse'
  try {
    answer = await $.ui.ask('shell-guard (' + found.id + '): ' + found.why + '. Run this command? ' + short(command), ['Run it', 'Refuse'])
  } catch {
    // Dismissed, or a run with nobody to ask (claude -p)
  }
  if (answer !== 'Run it') {
    return {
      deny: 'Not run: shell-guard (' + found.id + ') asked the person and the answer was not "Run it". ' +
        found.why + '. Ask before trying a different way to do the same thing.',
    }
  }
  return next(e)
}

export function register(on) {
  // Fail closed: if the guard itself throws or times out before passing the call on, refuse the command
  on('tool.call', { tool: ['Bash', 'PowerShell'] }, guard).catch(async ($, e, next) => {
    if (next.called) return next(e)
    return { deny: 'shell-guard failed (' + next.error.kind + '), so this command was not run.' }
  })
}

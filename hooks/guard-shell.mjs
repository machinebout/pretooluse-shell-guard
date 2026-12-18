#!/usr/bin/env node
// guard-shell.mjs: PreToolUse hook for the Bash and PowerShell tools.
// Reads the command the agent is about to run and denies it, or asks the person, when it matches one of
// the rules below. It reads through the forms that permission rules do not match: /bin/rm, sudo rm,
// bash -c "rm ...", env FOO=1 rm, git -C . push, $(...), and so on.
//
// Change what a rule does in guardrails.config.json:  "rules": { "git-reset-hard": "deny", "sudo": "off" }
// Rule ids and their default actions are listed in RULES below and in README.md.

import { execFileSync } from "node:child_process";
import { readInput, emit, isMain, loadConfig, walk, matchAny, strongest } from "./lib.mjs";

export const RULES = {
  "rm-dangerous": ["deny", "recursive delete of a root, home, project or parent folder"],
  "git-force-push": ["deny", "force push (rewrites the remote branch; use --force-with-lease yourself if you mean it)"],
  "git-delete-protected": ["deny", "deleting a protected branch"],
  "git-no-verify": ["deny", "skipping git hooks with --no-verify"],
  "git-push-protected": ["ask", "push to a protected branch"],
  "git-reset-hard": ["ask", "git reset --hard discards uncommitted work"],
  "git-clean": ["ask", "git clean deletes untracked files"],
  "git-discard": ["ask", "this discards uncommitted changes or stashed work"],
  "git-history-rewrite": ["ask", "this rewrites repository history"],
  "git-hooks-path": ["ask", "this changes where git looks for its hooks"],
  "sql-destructive": ["deny", "destructive SQL (DROP or TRUNCATE)"],
  "pipe-to-shell": ["deny", "running a downloaded script without reading it"],
  "disk-destroy": ["deny", "formatting or overwriting a disk"],
  "system-power": ["deny", "shutting down or restarting the machine"],
  "infra-destroy": ["deny", "destroying cloud or cluster resources"],
  "infra-risky": ["ask", "this changes or removes infrastructure"],
  "publish": ["ask", "publishing a package, image or release"],
  "chmod-777": ["ask", "making files writable by everyone"],
  "sudo": ["ask", "running a command as administrator"],
  "ps-encoded": ["ask", "an encoded PowerShell command cannot be read before it runs"]
};

const DANGEROUS_TARGET = [
  /^\/\*?$/, /^~\/?\*?$/, /^\$\{?HOME\}?\/?\*?$/i, /^\$env:USERPROFILE\\?\*?$/i, /^%USERPROFILE%\\?\*?$/i,
  /^\.\/?\*?$/, /^\.\.(\/.*)?$/, /^\*$/, /^(\.\/)?\.git\/?$/,
  /^\/(bin|boot|dev|etc|home|lib|lib64|opt|proc|root|sbin|sys|usr|var|Users|System|Library|Applications)\/?\*?$/,
  /^[A-Za-z]:[\\/]?\*?$/, /^[A-Za-z]:[\\/](Windows|Users|Program Files|Program Files \(x86\)|ProgramData)[\\/]?\*?$/i
];
const dangerous = (t) => DANGEROUS_TARGET.some((re) => re.test(t));

const GIT_VALUE_OPTS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix", "--config-env"]);

function parseGit(args) {
  const globals = [];
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    globals.push(args[i]);
    if (GIT_VALUE_OPTS.has(args[i]) && i + 1 < args.length) { globals.push(args[i + 1]); i += 2; } else i += 1;
  }
  return { globals, sub: (args[i] ?? "").toLowerCase(), rest: args.slice(i + 1) };
}

const branchOf = (ref) => String(ref).replace(/^\+/, "").replace(/^refs\/heads\//, "");

function gitHits(args, cfg, ctx, hit) {
  const { globals, sub, rest } = parseGit(args);
  const flags = rest.filter((a) => a.startsWith("-"));
  const plain = rest.filter((a) => !a.startsWith("-"));
  const has = (...names) => flags.some((f) => names.includes(f));
  const cluster = (letter) => flags.some((f) => /^-[A-Za-z]+$/.test(f) && f.includes(letter));
  const prot = (name) => !!matchAny(cfg.protectedBranches, branchOf(name));

  if (globals.some((g) => /^core\.hookspath=/i.test(g))) hit("git-hooks-path");
  if (sub === "config" && rest.some((a) => /^core\.hookspath$/i.test(a))) hit("git-hooks-path");

  if (sub === "push") {
    const refs = plain.slice(1);
    const deleting = has("--delete") || cluster("d");
    if (has("--force", "--mirror") || cluster("f") || refs.some((r) => r.startsWith("+"))) hit("git-force-push");
    if (has("--no-verify")) hit("git-no-verify");
    for (const r of refs) {
      const dst = r.includes(":") ? r.slice(r.indexOf(":") + 1) : r;
      const emptySrc = r.startsWith(":");
      if ((deleting || emptySrc) && prot(dst)) hit("git-delete-protected");
      else if (prot(dst)) hit("git-push-protected");
    }
    if (has("--all")) hit("git-push-protected");
    if (!refs.length && !has("--all", "--tags", "--delete") && ctx.currentBranch && prot(ctx.currentBranch)) hit("git-push-protected");
  }
  if (sub === "branch" && (has("--delete") || cluster("D") || cluster("d")) && plain.some(prot)) hit("git-delete-protected");
  if (sub === "commit" && (has("--no-verify") || cluster("n"))) hit("git-no-verify");
  if ((sub === "merge" || sub === "am" || sub === "rebase" || sub === "cherry-pick") && has("--no-verify")) hit("git-no-verify");
  if (sub === "reset" && has("--hard")) hit("git-reset-hard");
  if (sub === "clean" && (has("--force") || cluster("f"))) hit("git-clean");
  if ((sub === "checkout" || sub === "restore") && plain.some((a) => a === "." || a === ":/" || a === "./")) hit("git-discard");
  if (sub === "stash" && (plain[0] === "drop" || plain[0] === "clear")) hit("git-discard");
  if (sub === "filter-branch" || sub === "filter-repo") hit("git-history-rewrite");
  if (sub === "update-ref" && has("-d")) hit("git-history-rewrite");
  if (sub === "reflog" && plain[0] === "expire") hit("git-history-rewrite");
}

const PUBLISH = [
  ["npm", "publish"], ["pnpm", "publish"], ["yarn", "publish"], ["bun", "publish"], ["cargo", "publish"],
  ["twine", "upload"], ["gem", "push"], ["docker", "push"], ["podman", "push"], ["mvn", "deploy"], ["poetry", "publish"], ["uv", "publish"]
];

// Returns { action, id, why } for the strongest matching rule, or null.
export function checkShell(command, cfg = {}, ctx = {}) {
  const conf = { protectedBranches: ["main", "master"], rules: {}, ...cfg };
  const hits = [];
  const hit = (id) => {
    const action = conf.rules[id] ?? RULES[id][0];
    hits.push({ action, id, why: RULES[id][1] });
  };
  const text = String(command ?? "");
  if (!text.trim()) return null;

  if (/\b(DROP\s+(DATABASE|TABLE|SCHEMA)|TRUNCATE\s+TABLE)\b/i.test(text)) hit("sql-destructive");
  if (/\b(curl|wget)\b[^|;&\n]*\|\s*(sudo\s+)?(ba|z|k|da)?sh\b/.test(text)) hit("pipe-to-shell");
  if (/\b(ba|z)?sh\s+<\(\s*(curl|wget)\b/.test(text)) hit("pipe-to-shell");
  if (/\b(iwr|irm|Invoke-WebRequest|Invoke-RestMethod|curl|wget)\b[^|;\n]*\|\s*(iex|Invoke-Expression)\b/i.test(text)) hit("pipe-to-shell");
  if (/\b(iex|Invoke-Expression)\b[^\n]*\b(DownloadString|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b/i.test(text)) hit("pipe-to-shell");
  if (/:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(text)) hit("disk-destroy");

  walk(text, ({ cmd, args, redirects, wrappers }) => {
    const flags = args.filter((a) => a.startsWith("-"));
    const plain = args.filter((a) => !a.startsWith("-"));
    const a0 = (args[0] ?? "").toLowerCase(), a1 = (args[1] ?? "").toLowerCase();
    if (wrappers.includes("sudo") || wrappers.includes("doas")) hit("sudo");

    if (cmd === "rm" && (flags.some((f) => /^-[A-Za-z]*[rR]/.test(f)) || flags.includes("--recursive")) && plain.some(dangerous)) hit("rm-dangerous");
    if (["remove-item", "ri", "rd", "rmdir", "del", "erase", "rm"].includes(cmd)
      && args.some((a) => /^-r(ecurse)?$/i.test(a) || /^\/s$/i.test(a))
      && args.some((a) => !/^[-/][A-Za-z]+$/.test(a) && dangerous(a))) hit("rm-dangerous");

    if (cmd === "git") gitHits(args, conf, ctx, hit);

    if (cmd === "dropdb") hit("sql-destructive");
    if (cmd.startsWith("mkfs") || (cmd === "dd" && args.some((a) => /^of=\/dev\//.test(a)))) hit("disk-destroy");
    if (cmd === "format" && args.some((a) => /^[A-Za-z]:$/.test(a))) hit("disk-destroy");
    if (redirects.some((r) => /^\/dev\/(sd|nvme|disk|hd|mmcblk)/.test(r))) hit("disk-destroy");
    if (["shutdown", "reboot", "halt", "poweroff", "stop-computer", "restart-computer"].includes(cmd)) hit("system-power");

    if ((cmd === "terraform" || cmd === "tofu") && a0 === "destroy") hit("infra-destroy");
    if ((cmd === "terraform" || cmd === "tofu") && a0 === "apply" && args.some((a) => /^-{1,2}auto-approve/.test(a))) hit("infra-risky");
    if (cmd === "kubectl" && a0 === "delete") hit(args.includes("--all") || ["ns", "namespace", "namespaces"].includes(a1) ? "infra-destroy" : "infra-risky");
    if (cmd === "helm" && (a0 === "uninstall" || a0 === "delete")) hit("infra-risky");
    if (cmd === "aws" && a0 === "s3" && (a1 === "rb" || (a1 === "rm" && args.includes("--recursive")))) hit("infra-destroy");
    if (cmd === "gh" && a0 === "repo" && a1 === "delete") hit("infra-destroy");
    if (cmd === "gcloud" && a0 === "projects" && a1 === "delete") hit("infra-destroy");
    if (cmd === "az" && a0 === "group" && a1 === "delete") hit("infra-destroy");
    if ((cmd === "docker" || cmd === "podman") && ((a0 === "system" && a1 === "prune") || (a0 === "volume" && (a1 === "rm" || a1 === "prune")))) hit("infra-risky");

    if (PUBLISH.some(([c, s]) => cmd === c && a0 === s)) hit("publish");
    if (cmd === "dotnet" && a0 === "nuget" && a1 === "push") hit("publish");
    if (cmd === "gh" && a0 === "release" && a1 === "create") hit("publish");
    if ((cmd === "python" || cmd === "python3" || cmd === "py") && a0 === "-m" && a1 === "twine" && (args[2] ?? "") === "upload") hit("publish");

    if (cmd === "chmod" && args.some((a) => /^0?777$/.test(a) || a === "a+rwx")) hit("chmod-777");
    if ((cmd === "powershell" || cmd === "pwsh") && args.some((a) => /^-e(nc(odedcommand)?)?$/i.test(a))) hit("ps-encoded");
  }, ctx.ps === true);

  return strongest(hits);
}

function currentBranch(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: cwd || process.cwd(), timeout: 2000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return undefined;
  }
}

if (isMain(import.meta.url)) {
  const input = readInput();
  if (!input || (input.tool_name !== "Bash" && input.tool_name !== "PowerShell")) process.exit(0);
  const command = String(input.tool_input?.command ?? "");
  const ctx = { ps: input.tool_name === "PowerShell" };
  if (/\bgit\b[\s\S]*\bpush\b/.test(command)) ctx.currentBranch = currentBranch(input.cwd);
  const found = checkShell(command, loadConfig(), ctx);
  if (found) {
    emit(found.action, found.action === "deny"
      ? `Blocked by guard-shell (${found.id}): ${found.why}. If this is really intended, the person at the keyboard runs it themselves.`
      : `guard-shell (${found.id}): ${found.why}. Confirm before it runs.`);
  }
  process.exit(0);
}

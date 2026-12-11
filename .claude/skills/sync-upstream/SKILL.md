---
name: sync-upstream
description: Merge upstream/main (bulwarkmail/native) into this fork's main and resolve conflicts without asking questions. Use when the user says "update from upstream", "sync the fork", or "merge upstream".
---

# Sync fork with upstream

Remotes: `origin` = baerla/bulwarkmail-native (fork), `upstream` = bulwarkmail/native.
Run autonomously. Only ask the user if a conflict matches none of the rules below.

## Steps

1. `git status` must be clean, branch `main`. `git fetch upstream`.
2. `git merge upstream/main --no-edit` (a real merge, no rebase, so fork history stays).
3. List conflicts: `git diff --name-only --diff-filter=U`. Resolve by the rules below.
4. `git add -A`, then commit the merge (Conflict-free message: `Merge upstream/main into main`, plus the Co-Authored-By line from the session).
5. Verify: `npm install` (needs `--allow-git=all` here, since the lockfile pins `elliptic` from git; ask the user to approve if auto mode blocks it), then `npm run typecheck` and `npm test`. Fix fallout (e.g. type errors from merged code) in a separate `fix:` commit.
6. Do not push unless asked.

## Conflict rules (decided by the user, apply without asking)

- `locales/*/common.json`: vendored verbatim from the webmail, never hand-merge. Take upstream: `git checkout --theirs <file>`. (Fork copies often differ only by line endings, which shows as a whole-file conflict.)
- `locales/rn/*.json`: union of keys; on a key clash keep upstream's text, then run `npm run i18n:harvest`.
- Source files (`src/`, `App.tsx`, `index.ts`): take upstream's side when it is a superset of the fork's change (new behaviour plus the same edit). If the fork's side was a deliberate local tweak (types, config), re-apply it on top of upstream's version only if typecheck still fails without it.
- `package.json`, `package-lock.json`, `patches/`: keep the fork's versions of Expo/React Native/tooling pins. Take upstream's added or removed dependencies. Regenerate the lockfile with `npm install` instead of merging it by hand.
- `android/` (hand-maintained): keep fork's Gradle/SDK/version settings (e.g. the "upgrade gradle" commit); take upstream's Kotlin/manifest feature changes.
- `ios/` is gitignored; never commit it.
- `VERSION`: keep whichever is higher, and do not run `npm run bump`.
- `PARITY_CHECKLIST.md`, `docs/`: keep both sides' ticked boxes and added lines.
- `.github/workflows`: keep the fork's version unless upstream's change is a new job.

## Record

After each sync, append the conflicting files and the rule used to the log below, and add a rule if a new kind of conflict appeared.

### Log
- 2026-12-11: 49 upstream commits merged. Conflicts: `locales/pt/common.json` (took upstream), `src/lib/session-recovery.ts` (took upstream's backoff retry; fork only had a loosened `AppState` type, upstream's uses `AppStateStatus`). Typecheck/tests not yet run: `npm install` was blocked by the git-dependency setting.

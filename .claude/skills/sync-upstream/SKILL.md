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
6. Push `main` to `origin` once checks pass (the user has asked for this on every sync so far).
7. Watch CI: `gh run list --limit 1`, then `gh run watch <id> --exit-status`. CI only runs typecheck and unit tests.
8. Install on the phone (see below).

## Known pitfalls

- `android/gradle/wrapper/gradle-wrapper.properties`: keep **Gradle 9.4.1**. 9.9.3 (the fork's "upgrade gradle" commit) fails with "Module was compiled with an incompatible version of Kotlin" in Expo's Gradle plugin. Upstream uses 8.14.3; do not take that either.
- `webcrypto-liner` is removed on purpose (it pulled in a git-hosted `elliptic` fork that `npm install` refuses). Nothing imports it; if upstream re-adds it, drop it again and use `react-native-quick-crypto`.
- After merge: `src/lib/session-recovery.ts` needs `let last: string | null | undefined` (no `AppStateStatus`) or typecheck fails.
- `src/lib/licences.json` versions must match `node_modules` (licences test); update them after any dependency bump. The fork's `ic_launcher_foreground.xml` must stay in `KEPT_DRAWABLES` in `src/components/icons/__tests__/no-own-glyphs.test.ts`.
- `src/lib/__tests__/single-byte-text-decoder.test.ts` fails locally on Node 26 but passes in CI; ignore it.
- `npm audit fix` (no `--force`) is fine. Leftover minimatch/css-what findings only offer breaking downgrades; do not use `--force`.
- `npm run android` fails: the app has `github` and `play` flavors. Local debug builds are signed with the debug key and cannot update the release-signed app on the phone (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`); uninstalling would wipe app data, so never do that without asking.

## Installing on the phone (user's choice: release-signed build via CI)

1. The release tag is the **latest upstream tag** (`git ls-remote --tags upstream`). If that tag already exists on `origin` with a release, do not attach to it (it would overwrite the published APK).
2. Run `gh workflow run release-android.yml --ref main` (leave `attach_to_release_tag` empty), watch it with `gh run watch <id> --exit-status` (about 22 min, run it in the background).
3. Download the APK artifact into the scratchpad: `gh run download <id> -n <apk artifact> -D <dir>`, then `adb install -r <apk>`. Same versionCode is allowed with `-r`; a lower one is a downgrade and is refused.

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
- 2026-12-23: upstream 0.1.100 merged. Conflicts: `package.json`/lockfile (newer version per dependency; upstream's `@react-navigation/*` was newer; `expo-print` added at its SDK 58 version), `licences.json` (regenerated with `scripts/generate-licences.mjs`), `App.tsx`, `EmailBodyView.tsx`, `linking.ts`, `account-store.ts`, `widgets/sync.ts`, `catalog.json`, `proguard-rules.pro`, `AndroidManifest.xml` (both sides), `AccountSecuritySettings.tsx`, `settings-store.ts`, `settings-search.ts` (took app lock, left out block screenshots), `locales/rn/en.json` (took upstream), `e2e-ios.yml`/`release-ios.yml` (stay deleted).

- 2026-12-30: upstream 0.1.104 merged. Conflicts: `calendar-store.ts` (kept the fork's per-account storage in `lib/calendar-visibility`, dropped upstream's v1 map and its tests), `widgets/build.ts`/`render.tsx` (kept multi-account widgets, ported upstream's display time zone and account-switch guard), `email-export.ts` (upstream, with `copySync`), `UnifiedInboxScreen.tsx`, `AccountSecuritySettings.tsx` (upstream), workflows (upstream's pinned actions and no release caches, Node 22; new `play-bundle` job taken), `confirm-link.yaml` (upstream timeouts, fork app name).

### Rules added 2026-12-30
- Hidden calendars: upstream stores them as a map under `webmail:calendar:hidden:v1`; the fork uses `lib/calendar-visibility` (v2), which the widgets read. Keep the fork's.
- Workflows must pass `scripts/check-action-pins.mjs`: take upstream's commit-pinned `uses:` lines.
- New upstream tests may mock `expo-file-system` without `writeSync`/`copySync`; add them to the mock.

### Rules added 2026-12-23
- "Block screenshots" (`expo-screen-capture`, `screen-privacy.ts`, `screen_privacy` keys) is removed on purpose: it crashed startup on Android 14+. Drop it again when upstream brings it back.
- Run `npm run widgets:sync` after the merge: upstream's manifest has a literal package name in `WIDGET_CLICK`, the fork uses `${applicationId}`.
- `android/` changes are not covered by CI: run `./gradlew :app:compileGithubDebugKotlin :app:testGithubDebugUnitTest` in `android/`.

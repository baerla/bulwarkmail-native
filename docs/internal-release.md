# Internal release: signed APK on GitHub, with in-app updates

How to publish the `github` flavor of this app as a signed release APK from
the fork `baerla/bulwarkmail-native`, hand it to the team, and let installed
copies update themselves. The Google Play flavor is not used. Background on
signing and the workflow: [android-release.md](android-release.md).

Commands are for macOS (zsh). Run them from the repository root.

## What you get

- Publishing a GitHub release runs `.github/workflows/release-android.yml`.
  It builds `assembleGithubRelease`, signs it with your release key, checks the
  signature and attaches `bulwark-mobile-<version>-<commit>.apk` (plus a
  `.sha256` and the R8 mapping) to the release.
- Installed copies check `releases/latest` of a repository, download the APK,
  verify its SHA-256 and hand it to Android's installer. See
  [Auto-update](#auto-update).

## Things to know first

1. **The updater is hard-wired to the upstream repo.** `UPDATE_REPO` in
   `src/api/updates.ts` is `bulwarkmail/native`. Without step 5, your team's
   builds would look for updates from upstream, not from your fork.
2. **The updater talks to GitHub unauthenticated.** It only works while
   `baerla/bulwarkmail-native` is public (it is today). For a private repo,
   `releases/latest` returns 404 and the app finds no updates. The APKs are
   public too.
3. **`gh` currently resolves to the upstream repo in this checkout**
   (`gh repo view` prints `bulwarkmail/native`). `npm run bump` ends with
   `gh release create`, so set the default repo in step 1 or the release goes
   to the wrong place.
4. **Same package name as upstream's app.** The `github` flavor is
   `com.anonymous.bulwarkmobile`. A phone that has upstream's official APK, or
   a debug-signed build, refuses yours with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`
   until the old one is uninstalled (this deletes its local data).
5. **Push notifications.** The flavor ships upstream's Firebase config
   (`android/app/src/github/google-services.json`). Whether push reaches a
   fork's builds depends on upstream's relay and has not been checked here.

## 1. One-time local setup

```bash
brew install gh          # skip if installed
gh auth login            # needs write access to baerla/bulwarkmail-native
gh repo set-default baerla/bulwarkmail-native
gh repo view --json nameWithOwner    # must print baerla/bulwarkmail-native
java -version            # JDK 17 or newer provides keytool
```

## 2. Generate the release key

```bash
read -rsp 'Keystore password: ' BULWARK_KS_PASS; echo; export BULWARK_KS_PASS
keytool -genkeypair -v -storetype PKCS12 -keystore bulwark-release.p12 \
  -alias bulwark -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Bulwark Mail Internal, O=<your team>" \
  -storepass:env BULWARK_KS_PASS -keypass:env BULWARK_KS_PASS
```

**Back up `bulwark-release.p12` and the password in two places** (password
manager plus an offline copy). Lose the key and nobody can update an installed
copy: every user must uninstall, which wipes their accounts and local data.
`*.p12` is gitignored, but move the file out of the checkout once the secrets
are set. Never commit it.

## 3. Add the repository secrets

macOS has no `base64 -w0`; use `-i … | tr -d '\n'`.

```bash
REPO=baerla/bulwarkmail-native
base64 -i bulwark-release.p12 | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 --repo $REPO
printf %s "$BULWARK_KS_PASS" | gh secret set ANDROID_KEYSTORE_PASSWORD --repo $REPO
printf %s "$BULWARK_KS_PASS" | gh secret set ANDROID_KEY_PASSWORD --repo $REPO
gh secret set ANDROID_KEY_ALIAS --repo $REPO --body bulwark
gh secret list --repo $REPO
```

Do **not** set `ANDROID_SIGNING_LINEAGE_BASE64`. It only exists so upstream's
old debug-signed installs can move to a new key. Your fork has none.

## 4. (Optional) Drop the Play job

Publishing a release also runs the `play-bundle` job. It needs no extra secrets
and skips the upload without `PLAY_SERVICE_ACCOUNT_JSON`, but it builds a
three-ABI bundle for nothing. Delete the whole `play-bundle:` job at the bottom
of `.github/workflows/release-android.yml` to save runner time. The APK job
does not depend on it.

## 5. Point the updater at your fork

In `src/api/updates.ts`:

```ts
export const UPDATE_REPO = 'baerla/bulwarkmail-native';
```

Commit and push this **before the first release**. An installed app only checks
the repository compiled into it, so a build that still points at upstream can
never be redirected by a later release.

## 6. Publish the release

On a clean `main` that is pushed:

```bash
git status                # must be clean
npm run typecheck && npm test
npm run bump              # 0.1.87 -> 0.1.88
```

`npm run bump` increments `VERSION` by one patch, commits, tags, runs
`git push --follow-tags` and creates the GitHub release with generated notes.
That publication triggers the workflow. Watch it:

```bash
gh run watch --repo baerla/bulwarkmail-native
```

The workflow fails in its first step if a signing secret is missing, and
refuses to attach an APK that is signed with the public debug key.

`versionCode` is derived from `VERSION` (`0.1.88` becomes `10088`). It may only
grow, so never edit `VERSION` downwards.

## 7. Check the release

```bash
gh release view 0.1.88 --repo baerla/bulwarkmail-native
```

Assets should be `bulwark-mobile-0.1.88-<sha>.apk`, its `.sha256` and the
`-mapping.txt`. In the workflow log, "Verify the APK signature" prints the
release certificate SHA-256 as the signer. Keep that value: it is what your
team can compare against on a device.

Don't mark the release as a draft or pre-release. The updater reads GitHub's
"latest" release, which excludes both.

## 8. Install for the team

First install (manual, once per person):

1. Open the release page on the phone and download the `.apk`.
2. Allow "install unknown apps" for the browser or file manager when asked.
3. Google Play Protect may ask whether to send the app for scanning. Any
   answer works.
4. If Android says the app conflicts with an existing package, uninstall the
   old Bulwark first (upstream's, or a debug build).

From the Mac, with a phone connected: `adb -s <serial> install -r <apk>`.

## Auto-update

Yes, and it is already built into the `github` flavor; step 5 is the only
change you need.

- Settings has an **Updates** tab on this flavor only. It calls
  `https://api.github.com/repos/<UPDATE_REPO>/releases/latest` and compares the
  tag with the installed version.
- On "Install", the app downloads the `.apk` asset, checks it against the
  `.sha256` asset, and starts Android's package installer. **The user still
  taps Install in Android's dialog.** A normal app cannot update itself
  silently. The first time, Android also asks to allow installs from Bulwark.
- Android only accepts the update if it is signed with the same key and has a
  higher `versionCode`. That is why the release key must never change.
- A line `severity: security` (or `deprecated`) in the release notes makes the
  update banner non-dismissable. Add it with
  `gh release edit 0.1.88 --notes-file <file>` or in the web UI.
- GitHub allows 60 unauthenticated requests per hour per IP. A whole office
  behind one NAT can hit that; the app handles it as "rate limited", not as an
  error.

To test it: install 0.1.88, run `npm run bump` again for 0.1.89, wait for the
workflow, then open Settings → Updates on the phone.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Workflow stops in the first step | A signing secret is missing or empty. |
| "Release key unreadable" | Wrong `ANDROID_KEY_ALIAS` or password. The alias is `bulwark` if you used step 2 as written. |
| `npm run bump` fails at `gh release create` | Not logged in or wrong default repo. The tag is already pushed. Run `gh release create <version> --title <version> --generate-notes`. |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | The installed app is signed with a different key. Uninstall it. |
| App finds no updates | Repo is private, release is a draft or pre-release, or `UPDATE_REPO` is wrong. |
| Crash stack traces are unreadable | Decode them with the release's `-mapping.txt` (see android-release.md). |

# CI/CD Pipeline Documentation

**Last Updated:** 2026-02-11
**Status:** ✅ Active

This document describes the Continuous Integration and Continuous Deployment (CI/CD) pipeline for the Sous Chef React Native application.

---

## 📊 Overview

The CI/CD pipeline consists of 7 GitHub Actions workflows that automate testing, building, and deployment:

| Workflow            | Trigger                                   | Duration   | Purpose                                                   |
| ------------------- | ----------------------------------------- | ---------- | --------------------------------------------------------- |
| **PR Checks**       | Every PR, push to main                    | ~5 min     | Fast feedback: lint, typecheck, unit tests                |
| **E2E Smoke Tests** | PR + Push                                 | ~10-15 min | Quick E2E verification                                    |
| **E2E Tests**       | PR + Push to main/dev                     | ~60 min    | Full E2E test suite (iOS + Android)                       |
| **E2E Nightly**     | Daily at 2 AM UTC                         | ~90 min    | Comprehensive nightly regression testing                  |
| **Build Android**   | Push to main, git tags or manual dispatch | ~3-10 min  | Build Android APK/AAB; main goes to Play's internal track |
| **Promote Android** | Manual dispatch on main                   | ~5 min     | Send one internal build to production (approval needed)   |
| **Build iOS**       | Manual dispatch; tags only run its check  | ~30 min    | Build and sign the app; Xcode Cloud makes the store build |

---

## 🔄 Workflows

### 1. PR Checks (`pr-checks.yml`)

**Triggers:**

- When a PR is opened
- When commits are pushed to an open PR
- When a PR is reopened
- When `main` moves: a PR can read only its own caches and `main`'s, so this run leaves the set the next PR starts from

**Jobs:**

1. **TypeScript Check** - Verify no type errors
2. **ESLint** - Run `npm run lint`
3. **Unit Tests** - Run Jest in shards that start together, then merge their coverage (`docs/development.md` § Quality gates)
4. **Whole-tree gates** - The checks that read the whole source (`docs/development.md` § Quality gates)
5. **Render Performance** - Record-only; never fails the run, and runs on PRs only
6. **PR Status Check** - Summary of all checks

It builds neither app and runs no E2E test.

**Merging to `main`:** the ruleset "CI before merging to main" (repository Settings → Rules) holds a PR until **PR Status Check** passes. An admin can merge without waiting, from the PR itself. The ruleset "PR on Main", which blocks a direct or forced push and deleting the branch, has no such bypass.

**Concurrency:** Cancels previous runs when new commits are pushed

**Duration:** as long as its slowest job, a unit-test shard or ESLint. A changed `package-lock.json` starts every cache cold and adds a few minutes.

**Usage:**

```bash
# Automatically runs on PR creation/update
# No manual trigger needed
```

**Example Output:**

```
✅ All PR checks passed!
- ✅ TypeScript
- ✅ Lint
- ✅ Unit Tests
```

---

### 2. E2E Smoke Tests (`e2e-smoke-tests.yml`)

**Triggers:**

- Pull requests to main/develop
- Pushes to main/develop

**Jobs:**

1. **Smoke Tests (iOS)** - Run 5 smoke tests on iOS simulator
2. **Smoke Tests (Android)** - Run 5 smoke tests on Android emulator

**Duration:** ~10-15 minutes

**Tests Run:**

- App launches successfully
- Shows login or home screen
- Has bottom navigation
- Can tap buttons without crashing
- Renders text elements

**Artifacts:**

- Screenshots on failure
- Detox logs on failure
- Retention: 3 days

**Usage:**

```bash
# Automatically runs on PR/push
# Or trigger manually:
gh workflow run e2e-smoke-tests.yml
```

---

### 3. E2E Tests (`e2e-tests.yml`)

**Triggers:**

- Pull requests to main/develop
- Pushes to main/develop
- Manual workflow dispatch

**Jobs:**

1. **E2E Tests (iOS)** - Run all 200+ tests on iOS
2. **E2E Tests (Android)** - Run all 200+ tests on Android
3. **E2E Summary** - Report combined results

**Duration:** ~60 minutes

**Test Suites:**

- Authentication (35 tests)
- Shopping List (40+ tests)
- Pantry (35+ tests)
- Recipes (30+ tests)
- Profile/Settings (35+ tests)
- Onboarding (30+ tests)

**Artifacts:**

- Screenshots on failure
- Detox logs (all tests)
- Test results
- Retention: 7 days

**Usage:**

```bash
# Automatically runs on PR/push to main/develop

# Or trigger manually:
gh workflow run e2e-tests.yml
```

---

### 4. E2E Nightly Tests (`e2e-nightly.yml`)

**Triggers:**

- Scheduled: Daily at 2 AM UTC
- Manual workflow dispatch

**Jobs:**

- **Full Suite (iOS)** - 6 parallel jobs (one per test suite)
- **Full Suite (Android)** - 6 parallel jobs (one per test suite)
- **Report Results** - Summary and notifications

**Duration:** ~90 minutes (parallel execution)

**Test Matrix:**

```yaml
matrix:
  suite:
    - auth
    - shoppingList
    - pantry
    - recipe
    - profile
    - onboarding
```

**Artifacts:**

- Screenshots on failure
- Videos on failure (iOS only)
- Detox logs
- Test results
- Retention: 14 days

**Usage:**

```bash
# Automatically runs nightly at 2 AM UTC

# Or trigger manually:
gh workflow run e2e-nightly.yml
```

**Benefits:**

- Catch regressions overnight
- Parallel execution for speed
- Detailed artifacts for debugging
- No impact on PR velocity

---

## 📱 Build & Deployment Workflows

### 5. Build Android (`build-android.yml`)

**Triggers:**

- Push to `main`: a Play bundle for the internal track (see **Play distribution** below)
- Push tags: `dev-v*`, `stg-v*`, `prod-v*`. A `playstore-v*` tag starts no build: only a promotion writes it.
- Manual workflow dispatch (choose environment + build type)

**Runner:** Self-hosted Linux (ubuntu)

**Environment:** Resolved from tag prefix or manual input

| Ref       | Environment | Build output                           |
| --------- | ----------- | -------------------------------------- |
| `main`    | prod        | AAB, uploaded to Play's internal track |
| `dev-v*`  | dev         | APK                                    |
| `stg-v*`  | stg         | APK (staging variant)                  |
| `prod-v*` | prod        | APK                                    |

**Package auth:** every workflow sets `NODE_AUTH_TOKEN` to the run's
`GITHUB_TOKEN`, so `npm ci` installs the `@muzhaqi16/*` packages from GitHub
Packages. Each package grants this repository Actions access ("Manage Actions
access"), and `build-android.yml`, which sets its own `permissions:`, lists
`packages: read`.

**Pipeline steps:**

1. Checkout repository. It removes every untracked file, the native build folders included
2. Setup Android SDK, `local.properties`
3. Validate Gradle wrapper
4. Install npm dependencies (`npm ci`), generate the GraphQL types and set up ccache
5. Write the keystore file — Play Store upload key or regular release key. Its passwords reach Gradle as environment variables of the build step alone, so none stays on the runner
6. Generate `.env` file — Writes environment-specific config from GitHub environment secrets/variables
7. Build — `assembleRelease`, `assembleStaging`, or `bundleRelease` (Play Store)
8. Keep the unstripped native libraries, which the `upload-symbols` job turns into Crashlytics symbols and sends, with nothing waiting for it (Play Store only; a failure warns)
9. Check the bundle: build identity, launch-argument sign-in, third-party credentials
10. Verify 16KB page alignment and rename the APKs (APK builds only)
11. Archive the build in MinIO
12. Cleanup sensitive files and Gradle caches

**Caches.** `.github/actions/setup-deps` keeps `node_modules` and the generated GraphQL files in GitHub's cache on GitHub-hosted runners only, and saves `node_modules` straight after `npm ci`: a native build writes gigabytes of output into it. A self-hosted runner installs every time, from npm's cache on its own disk.

What a build reuses from earlier ones:

- **The libraries' Kotlin, Java and resources**: Gradle's build cache (`org.gradle.caching`), on the runner's disk. The JS bundle and R8 run every time.
- **C++**: ccache, through `.github/actions/setup-ccache`, in `~/.cache/ccache` on the runner. A file is reused only when its content, headers, flags and the compiler are the same. React Native's build-speed guide asks for that content check on CI, and prefers a clean build there; **Run workflow → Compile all C++ again** (`fresh_native`) makes one and replaces what was kept.
- **The Play bundle**: built once. The internal upload, the launch check and the promotion to production all take that same file.

**Usage:**

```bash
# Using npm tag scripts (recommended)
npm run tag:dev                # Dev APK
npm run tag:stg                # Staging APK
npm run tag:android:prod       # Production APK (Android only, skips the iOS tag)

# Or using git tags manually
git tag dev-v1.2.0 && git push origin dev-v1.2.0
git tag stg-v1.2.0 && git push origin stg-v1.2.0
git tag prod-v1.2.0 && git push origin prod-v1.2.0

# Or trigger manually via Actions tab:
# Actions → Build Android → Run workflow → Choose environment + build type
# A prod playstore build dispatched on main goes to the internal track, as a
# merge does; from another branch it only builds. A non-store tag is refused.
```

**A release is held to production.** A job before the build, `.github/actions/release-check`, runs on every push to `main`, on `prod-v*` tags and on a hand-dispatched prod or playstore build, and on every iOS build; `dev-v*` and `stg-v*` skip it and still build. `api-schema-check` reads `/health` ten times, fetches the schema published for each hash, and validates every operation the app sends (listed by `scripts/list-operations.mjs`) against each. The job then compiles the app against each, since the check can't see variables. Anything it can't establish fails it, and a failure stops the build. It needs this repo's Actions read access on the `api-schema` package. Up to half the `/health` reads may fail, as a draining replica answers 503. `tsc` narrows a client ahead of production and doesn't close it: it flags an unknown input field only in a fresh object literal.

**Store tags name what users run.** A `playstore-vX.Y.Z`, `ios-vX.Y.Z`, `prod-vX.Y.Z` or bare `vX.Y.Z` tag marks a store build; the API's by-hand census of what clients still use (`release:unused-members`) reads the app's operations and `src/graphql/generated/schema.graphql` at each one at or above the client floor. Both build workflows refuse any other tag, and a suffixed tag such as `playstore-v1.2.0-rc1` is no store version. A build from `main` gets its store tag only when it is promoted to production, so the tag always names the commit production runs.

#### Play distribution

Every merge to `main`, and a dispatch on `main` with `build_type: playstore` and `environment: prod`, ends on Play's internal testing track. Internal testers get it as an ordinary Play update. Runs from `main` go one at a time; of several waiting, only the newest runs.

1. `release-check` holds the build to production, as for any store build.
2. `version-code` asks Play for one past the highest version code it has ever accepted: every bundle, every APK and every track, including discarded drafts. The build passes it as `-PversionCode`. `versionName` stays in `android/app/build.gradle`, and a version bump no longer touches `versionCode`; a local build keeps the value written there.
3. The build job builds and checks the bundle as before, archives it in MinIO under `android/main/<code>/`, and hands the bundle and `mapping.txt` to the next job as an artifact. The self-hosted runner never holds Play access.
4. `upload-internal` uploads them with fastlane (`fastlane/Fastfile`, lane `upload_internal`) and tags the commit `play-build/<code>`, which promotion reads. No trigger matches that tag, and the API ignores it.

The fastlane jobs run on ubuntu-latest through `.github/actions/setup-fastlane`, whose third-party actions are pinned to a commit, since they run beside Play access: keyless Google sign-in, then fastlane from `fastlane/Gemfile` (its own lockfile, Ruby 4.0, frozen install). No Play key is stored anywhere: the Workload Identity provider issues a short-lived token only to this repository's `main`, only to `build-android.yml` and `promote-android.yml`, and only to a job in the `play-internal` or `play-production` environment. Run lanes locally with `BUNDLE_GEMFILE=fastlane/Gemfile bundle exec fastlane android <lane>`; Play calls need `gcloud auth application-default login --scopes=openid,email,https://www.googleapis.com/auth/androidpublisher` first.

**One-time setup.** In Google Cloud (any project you own; `<owner>` is this repository's owner):

```bash
PROJECT=<gcp-project-id>
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT" --format 'value(projectNumber)')
REPO_ID=$(gh api repos/<owner>/sous-chef-rn --jq .id)

gcloud services enable androidpublisher.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project "$PROJECT"
gcloud iam service-accounts create play-publisher --project "$PROJECT" --display-name "Play publisher (GitHub Actions)"
gcloud iam workload-identity-pools create github --project "$PROJECT" --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc sous-chef-rn \
  --project "$PROJECT" --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping 'google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref,attribute.workflow_ref=assertion.workflow_ref' \
  --attribute-condition "assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main' && (assertion.workflow_ref.startsWith('<owner>/sous-chef-rn/.github/workflows/build-android.yml@') || assertion.workflow_ref.startsWith('<owner>/sous-chef-rn/.github/workflows/promote-android.yml@')) && assertion.environment in ['play-internal', 'play-production']"
gcloud iam service-accounts add-iam-policy-binding "play-publisher@$PROJECT.iam.gserviceaccount.com" \
  --project "$PROJECT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"

gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --body "projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/sous-chef-rn"
gh variable set GCP_PLAY_SERVICE_ACCOUNT --body "play-publisher@$PROJECT.iam.gserviceaccount.com"
```

The condition keys on `repository_id`, which survives a rename, on `ref` and `workflow_ref`, and on `environment`, never on `sub`: a job that names an environment gets a subject of `environment:<name>`. The `environment` clause keeps Play off the build jobs: they name `dev`, `stg` or `prod`, so Google refuses them a token even if one asks for `id-token: write`; only `play-internal` and `play-production`, both limited to `main`, get one.

In Play Console, under Users and permissions, invite `play-publisher@<project>.iam.gserviceaccount.com` with these permissions on Sous Chef only: _Release to production, exclude devices, and use Play App Signing_; _Release apps to testing tracks_; _View app information (read-only)_. Grant no store-listing rights. A new permission can take up to a day to apply, until which Play answers "The caller does not have permission". Keep the internal testers list there; each tester opens its opt-in link once.

In GitHub, create the environments `play-internal` (deployment branch `main`) and `play-production` (deployment branch `main`, the release owner as required reviewer). Until all of this exists, a push to `main` fails at `version-code` and builds nothing.

#### Launch check (`android-launch-check.yml`)

R8 strips code from a release build only, so what it breaks shows in no test and no debug build. **Actions → Android Launch Check** opens a finished Play bundle on an emulator: the newest one, or the one from the Build Android run whose id you give. A build from `main` keeps its bundle for 7 days. It is started by hand, and no build or upload waits for it.

It runs on ubuntu-latest and holds no Play access and no signing key: `bundletool` installs the parts Play would serve that emulator, under a throwaway key. `scripts/android-launch-check.sh` takes the emulator offline first, so the production app's telemetry never leaves it, then fails if the app crashes, closes, does not show its first screen, or does not stay open. The run's summary gives the version and the time to the first screen; its `launch-check` artifact holds a screenshot and the device log.

#### Promoting to production (`promote-android.yml`)

Once a build on the internal track is tested, run **Actions → Promote Android** on `main` with its version code (in the build run's summary and on Play's internal track). The `play-production` environment waits for the release owner's approval, then `fastlane android promote`:

1. Finds the build's commit from `play-build/<code>`. A code with no such tag is no build from `main`.
2. Reads the version name at that commit. If `playstore-v<name>` already names another commit, it stops: one version name ships from one commit, because the minimum-version gate keys on it. Bump `versionName`, and promote a build of the new version.
3. Writes the release notes from `scripts/store-listing/listing.json` as it is on `main` (`play-release-notes.mjs`), so notes written after the build need no rebuild. `_playReleaseNotesFor` must equal the version name, and every language Play lists needs `play.releaseNotes` of at most 500 characters (`playReleaseNotes.test.ts` holds the limit at merge). The notes and the stamp change in the same commit.
4. Tags the commit `playstore-v<name>`, then promotes that exact build at full rollout. Managed publishing is off, so it goes live when Google approves it.

If a newer build has replaced it on the internal track, the promotion fails; test that one and promote it instead. If Play refuses the change, for instance because the Console holds changes that must be sent by hand, production is unchanged and the tag this run made is deleted; send those changes in the Console, then promote again.

---

### 6. Build iOS (`build-ios.yml`)

Xcode Cloud builds the app the App Store gets on every merge to `main`, with no tag (`ios/ci_scripts/ci_post_clone.sh`). This workflow is a second way to build and sign it, started by hand.

**Triggers:**

- Push tags `v*`, `ios-v*`: the release check alone, no build. Xcode Cloud does not wait for it
- Manual dispatch, which asks what to make:
  - `unsigned` (default): compiles the app and checks its bundle, with nothing from Apple
  - `signed`: also signs it and exports the IPA
  - `upload`: also sends it to App Store Connect, from a store tag (exactly `vX.Y.Z` or `ios-vX.Y.Z`) and after a passed release check

**Runner:** GitHub-hosted `macos-26`

**Environment:** Always `prod`

The marketing version comes from the tag, or from the Xcode project on a branch. The build number is the workflow's run number, so an upload is refused if App Store Connect already has a higher one for that version.

**Pipeline steps:**

1. Checkout repository
2. Install the Apple certificate and provisioning profile in a temporary keychain (not for `unsigned`)
3. Install npm dependencies and generate the GraphQL types
4. Generate `.env` file from the `prod` environment's secrets and variables
5. Install CocoaPods dependencies
6. Build the archive. A signed one uses the Apple Distribution certificate, and the `souschef-appstore-dist` profile for the app's target alone; that profile must hold every capability in `SousChef.entitlements`
7. Check the bundle: build identity, launch-argument sign-in, third-party credentials
8. Export the IPA (not for `unsigned`)
9. Upload to App Store Connect with `xcrun altool` (`upload` only)

**Required secrets (prod environment):**

| Secret                         | Purpose                                      |
| ------------------------------ | -------------------------------------------- |
| `API_KEY`                      | Backend API key, the one Android uses        |
| `IOS_BUILD_CERTIFICATE_BASE64` | Apple Distribution certificate (p12, base64) |
| `P12_PASSWORD`                 | Certificate password                         |
| `PROVISION_PROFILES_BASE64`    | Provisioning profiles archive (tgz, base64)  |
| `KEYCHAIN_PASSWORD`            | Temporary keychain password                  |
| `ASC_API_KEY_BASE64`           | App Store Connect API key (p8, base64)       |
| `ASC_API_KEY_ID`               | App Store Connect key ID                     |
| `ASC_API_ISSUER_ID`            | App Store Connect issuer ID                  |

---

## 🚀 Quick Reference: Triggering Releases

### Using npm tag scripts (recommended)

The tag scripts read the version from `package.json`, create annotated git tags, and push them to trigger the corresponding build workflows.

```bash
# Both platforms (prod only — iOS is prod-only)
npm run tag:prod          # Creates prod-v{version} (Android) + ios-v{version} (iOS)

# Android only — dev and stg have no iOS equivalent, so these already
# produce an Android-only tag
npm run tag:dev           # Creates dev-v{version}
npm run tag:stg           # Creates stg-v{version}

# prod is the only prefix that tags both platforms
npm run tag:prod          # Creates prod-v{version} + ios-v{version}
npm run tag:android:prod  # Creates prod-v{version} (skips iOS)
npm run tag:ios           # Creates ios-v{version} (always prod)
```

| Command                    | Tag(s) Created                       | Triggers                   |
| -------------------------- | ------------------------------------ | -------------------------- |
| `npm run tag:dev`          | `dev-v{version}`                     | Android dev build          |
| `npm run tag:stg`          | `stg-v{version}`                     | Android staging build      |
| `npm run tag:prod`         | `prod-v{version}` + `ios-v{version}` | Android prod + iOS prod    |
| `npm run tag:android:prod` | `prod-v{version}`                    | Android prod only (no iOS) |
| `npm run tag:ios`          | `ios-v{version}`                     | iOS prod only              |

If a tag already exists locally or on the remote, the script will prompt for confirmation before deleting and recreating it.

There is no Play Store tag script: `playstore-v{version}` is written only by **Promote Android**, on the commit it promotes (see **Play distribution**).

### Using git tags manually

```bash
# Android
git tag dev-v1.2.0 && git push origin dev-v1.2.0        # Dev APK
git tag stg-v1.2.0 && git push origin stg-v1.2.0        # Staging APK
git tag prod-v1.2.0 && git push origin prod-v1.2.0      # Production APK

# iOS
git tag ios-v1.2.0 && git push origin ios-v1.2.0        # Release check
git tag v1.2.0 && git push origin v1.2.0                # Release check (alternate)

# Check build status
gh run list --workflow=build-android.yml
gh run list --workflow=build-ios.yml
```

---

## 🏗️ Build Configuration (E2E Testing)

### iOS E2E

**Runner:** Self-hosted macOS (mac-mini-m1, labels: `self-hosted`, `macOS`)

**Environment:**

- Node.js 20
- Ruby 3.2
- CocoaPods
- Xcode 16.4 (`/Applications/Xcode.app`)
- Detox with applesimutils

**Build Command:**

```bash
npm run test:e2e:build
# Runs: detox build --configuration ios.sim.debug
```

### Android E2E

**Runner:** Self-hosted Linux (ubuntu, labels: `self-hosted`, `Linux`)

**Environment:**

- Node.js 20
- Java 17 (Temurin)
- Android SDK API 34
- Android Emulator (Pixel 7)

**Build Command:**

```bash
npm run test:e2e:build:android
# Runs: detox build --configuration android.emu.debug
```

**Emulator:**

- Device: Pixel 7
- API Level: 34
- Target: google_apis
- Architecture: x86_64

**Optimizations:**

- AVD caching for faster startup
- Snapshot creation on first run
- No window, no audio, no animations

### Runner Assignment Summary

| Job Type                                             | Runner                          |
| ---------------------------------------------------- | ------------------------------- |
| iOS E2E / smoke / nightly                            | `[self-hosted, macOS]`          |
| Android E2E / smoke / nightly                        | `[self-hosted, Linux]`          |
| iOS build                                            | `macos-26` (GitHub-hosted)      |
| Android build (all envs)                             | `[self-hosted, Linux]`          |
| Utility (typecheck, lint, unit tests, status checks) | `ubuntu-latest` (GitHub-hosted) |

---

## 📦 Artifacts

### Test Artifacts

**On Failure:**

- Screenshots of failures
- Detox logs
- Videos (iOS nightly only)

**Always:**

- Test results (JSON)
- Coverage reports (unit tests)

**Retention:**

- PR checks: 3 days
- E2E tests: 7 days
- Nightly tests: 14 days

### Accessing Artifacts

```bash
# Via GitHub CLI
gh run list --workflow=e2e-tests.yml
gh run view <run-id>
gh run download <run-id>

# Via GitHub UI
# Navigate to Actions → Workflow Run → Artifacts section
```

---

## 🔍 Debugging Failed Tests

### 1. Check Workflow Logs

```bash
# List recent runs
gh run list --workflow=e2e-tests.yml

# View specific run
gh run view 123456789

# Download logs
gh run view 123456789 --log
```

### 2. Download Artifacts

```bash
# Download all artifacts from a run
gh run download 123456789

# Artifacts include:
# - artifacts/ (screenshots, videos)
# - *.log (Detox logs)
# - test-results/ (JSON results)
```

### 3. Reproduce Locally

```bash
# Run the same test that failed in CI
npm run test:e2e:build
detox test e2e/tests/auth/login.e2e.ts --configuration ios.sim.debug

# With debug logging
detox test e2e/tests/auth/login.e2e.ts --configuration ios.sim.debug --loglevel trace
```

### 4. Common Issues

**Issue:** iOS simulator fails to launch

```bash
# Solution: Rebuild framework cache
npm run test:e2e:rebuild
```

**Issue:** Android emulator timeout

```yaml
# Increase timeout in workflow
timeout-minutes: 90
```

**Issue:** Tests flaky in CI but pass locally

```typescript
// Add more robust wait conditions
await waitFor(element).toBeVisible().withTimeout(10000);
```

---

## 🎯 Best Practices

### For Developers

1. **Run tests locally before pushing:**

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run test:e2e -- e2e/tests/smoke.e2e.ts
   ```

2. **Keep PRs focused:**

   - Small, focused changes pass checks faster
   - Easier to identify test failures

3. **Fix failing tests immediately:**

   - Don't merge with failing tests
   - Investigate CI failures, don't retry blindly

4. **Use draft PRs for WIP:**
   - Workflows still run
   - Prevents accidental merges

### For Test Writers

1. **Make tests deterministic:**

   - Use proper wait conditions
   - Avoid hardcoded delays
   - Clean up test data

2. **Use descriptive test names:**

   ```typescript
   ✅ it('should show error for invalid email')
   ❌ it('test login')
   ```

3. **Follow AAA pattern:**

   ```typescript
   // Arrange
   await loginScreen.waitForScreen();

   // Act
   await loginScreen.loginWith('invalid@email.com', 'wrong');

   // Assert
   await loginScreen.expectErrorMessage();
   ```

4. **Add screenshots for failures:**
   ```typescript
   try {
     await element(by.id('button')).tap();
   } catch (error) {
     await device.takeScreenshot('failure-screenshot');
     throw error;
   }
   ```

---

## 📈 Monitoring

### GitHub Actions UI

- View workflow runs: `https://github.com/<org>/<repo>/actions`
- Filter by workflow, branch, status
- View logs, artifacts, timings

### Metrics to Track

1. **Test Pass Rate:**

   - Target: >95% on main
   - Monitor weekly trends

2. **Test Duration:**

   - PR checks: <10 minutes
   - Full E2E: <60 minutes
   - Nightly: <90 minutes

3. **Flakiness:**

   - Track tests that fail intermittently
   - Fix or skip flaky tests

4. **Coverage:**
   - Unit test coverage: >70%
   - E2E coverage: All critical paths

---

## 🔧 Maintenance

### Updating Dependencies

```bash
# Update Detox
npm install --save-dev detox@latest

# Update GitHub Actions
# Edit .github/workflows/*.yml
# Update action versions (e.g., actions/checkout@v4 → v5)
```

### Adding New Tests

1. Write test in appropriate suite
2. Run locally to verify
3. Push to PR
4. Verify CI runs successfully
5. Merge to main

### Modifying Workflows

1. Edit workflow file in `.github/workflows/`
2. Test in a PR
3. Monitor first few runs
4. Adjust timeouts/resources as needed

---

## 📚 Resources

- [GitHub Actions Documentation](https://docs.github.com/en/actions)
- [Detox Documentation](https://wix.github.io/Detox/)
- [React Native CI/CD Best Practices](https://reactnative.dev/docs/testing-overview)
- [Android Emulator Runner](https://github.com/ReactiveCircus/android-emulator-runner)

---

## ✅ Workflow Status

| Workflow        | Status    | Last Run | Pass Rate |
| --------------- | --------- | -------- | --------- |
| PR Checks       | ✅ Active | -        | -         |
| E2E Smoke Tests | ✅ Active | -        | -         |
| E2E Tests       | ✅ Active | -        | -         |
| E2E Nightly     | ✅ Active | -        | -         |

---

## 🆘 Support

**Issues with CI/CD?**

1. Check workflow logs
2. Download and review artifacts
3. Reproduce locally
4. Create GitHub issue with:
   - Workflow run URL
   - Error logs
   - Steps to reproduce

**Need to modify workflows?**

1. Create PR with changes
2. Test thoroughly
3. Document changes in PR description
4. Get review from team lead

# Credentials in the app

An APK or an IPA is a zip file, so every value a build carries is readable by
anyone who holds the build. No obfuscation changes that: what the app decodes at
runtime, an attacker reads at runtime. What matters about a credential in a
build is what it grants a hostile holder.

## What a build may carry

- **Public by design**: a value that identifies the client or only writes, and
  that the server can throttle and revoke, as a Sentry DSN or a Stripe
  publishable key does. Our `API_KEY` is one: it identifies the client, and the
  user's token authorizes each request.
- **Never**: server-side API keys, database credentials, payment secret keys,
  or anything metered and billed to us.
- **An infrastructure credential**, such as basic auth to a metrics or logs
  store, is never public by design, however it is scoped. One that ships is an
  accepted finding.

## The check

`scripts/check-bundled-secrets.mjs` scans the built bundle, because a key absent
from `src/` can still be inlined through `env.generated.ts`. Every
credential-shaped variable in `generate-env.js`'s `KEYS` (a name ending in
`KEY`, `SECRET`, `PASSWORD`, `TOKEN` or `CREDENTIAL`) is listed in
`PUBLIC_BY_DESIGN` or `ACCEPTED_FINDINGS` with what it grants. Those two lists
are the record of what ships and why.

The check fails on an unclassified credential, on finding no bundle to scan,
and on an accepted finding no longer in the bundle. It prints the accepted
findings on every release build. It runs as a blocking step in
`build-android.yml` and `build-ios.yml`, and its self-test in `pr-checks.yml`:

```bash
node scripts/check-bundled-secrets.mjs --self-test
node scripts/check-bundled-secrets.mjs android/app/build/generated/assets/
```

A variable added to `KEYS` whose name looks like a credential fails the check
until it is listed with what it grants.

## Launch-argument sign-in

`ALLOW_LAUNCH_ARG_AUTH` lets a build take a session from launch arguments, so a
build carrying it accepts an injected session. `scripts/check-launch-arg-auth.mjs`
tests the artifact rather than the environment, since `MODE=release npm run
android` builds with a development `NODE_ENV` and the distribution key: on
Android it refuses a variant that is not debug-signed, on iOS a device SDK. The
run scripts call it on the build path, and it runs in pre-commit and CI.

## TLS

The app validates the server's certificate against the system trust store and
pins none: a certificate rotation that outran an app release would cut off every
installed client until a store review passed.

# Push Notifications — Credentials & Architecture

How Sous Chef delivers mobile push, and how to create/manage the two send-side
**private keys**. Reference doc — the client and native wiring are already built
(see [Client wiring](#client-wiring-already-built)); this exists so the
credential setup and the auth model aren't rediscovered later.

## Transports (one per platform)

- **iOS → APNs** (Apple Push Notification service), directly. **No Firebase on
  iOS** — the Firebase pods are excluded from iOS autolinking in
  `react-native.config.js`.
- **Android → FCM** (Firebase Cloud Messaging) — there is no Firebase-free
  background push on stock Android. The only other Firebase module on Android is
  Crashlytics, for crash reporting (see
  [Android ProGuard debugging](android-proguard-debugging.md#crash-reporting)).

The server routes by `device.platform` (the client sends `IOS` / `ANDROID` in
`registerDevice`): **IOS → APNs**, **ANDROID → FCM**.

## How it works — the credential model

A push never travels app-to-app. Only Apple's / Google's servers deliver to a
device, and they only do so for a request signed with **your private key**:

```
event → backend → APNs / FCM → device
           ▲                       │
           └──── device token ──────┘   (the address, uploaded by the app)
```

Two distinct pieces of identity:

- **Device token** — Apple/Google hand this to the _app_; it is the _address_ of
  one app install. The app uploads it via `registerDevice`. **Not secret.**
- **Private key** (the `.p8` / the service-account JSON) — the _credential_ that
  proves the sender is allowed to push for this app. Held **only by the
  backend**; it never ships in the app binary.

The backend needs **both**: the token for _where_, the key for _permission_. It
signs each send:

- **APNs:** an ES256 JWT signed with the `.p8` → HTTP/2
  `POST https://api(.sandbox).push.apple.com/3/device/<token>`, header
  `apns-topic: <bundleId>`.
- **FCM:** an RS256 JWT built from the service-account JSON → exchanged for an
  OAuth2 access token (scope `firebase.messaging`) →
  `POST https://fcm.googleapis.com/v1/projects/<project>/messages:send`.

Because the key can push to _any_ user of the app, it must never be in the
client — that is the whole reason for the client/server split.

## Creating the iOS APNs Auth Key (`.p8`)

1. [Apple Developer portal](https://developer.apple.com/account) →
   **Certificates, Identifiers & Profiles → Keys → +** (Register a New Key).
2. **Key Name:** e.g. `SousChef APNs` — no `@ & * ' " - .`.
3. Enable **Apple Push Notifications service (APNs)** → **Continue → Register**.
4. **Download** `AuthKey_<KeyID>.p8`. ⚠️ **You can download it only once** — if
   lost, revoke it and create a new one. Save it to a password manager / Vault
   immediately.

Record these — the backend needs all four:

| Value         | Where to find it                                    | Notes                        |
| ------------- | --------------------------------------------------- | ---------------------------- |
| `.p8` file    | the download                                        | the private key — **secret** |
| **Key ID**    | key detail page / the `AuthKey_<KeyID>.p8` filename | 10 chars                     |
| **Team ID**   | portal, top-right (this project: `KRR7955LB8`)      | 10 chars                     |
| **Bundle ID** | Xcode target (`dev.souschef.app`)                   | becomes `apns-topic`         |

The APNs key is **non-expiring** and **team-wide** ("one key is used for all of
your apps").

> The iOS entitlement `aps-environment` is **build-config-driven**: the
> entitlements file uses `$(APS_ENVIRONMENT)`, which the `project.pbxproj` sets
> to `development` in the **Debug** config and `production` in the **Release**
> config. So Xcode/dev builds register against **sandbox** APNs and archived
> (TestFlight / App Store) builds against **production** — no per-release edit.
> The backend's `APNS_PRODUCTION` flag must match the build being tested (sandbox
> vs. production APNs hosts reject each other's device tokens). If you add a new
> build configuration, define `APS_ENVIRONMENT` for it too, or the entitlement
> expands empty and push registration fails.

## Creating the Android FCM service-account JSON

1. [Firebase Console](https://console.firebase.google.com) → project
   **`souschef-68c1a`** → **Project Settings → Service accounts → Generate new
   private key**.
2. This downloads a JSON containing `project_id`, `client_email`, and
   `private_key` — the send-side credential (**secret**).

Separately, the **client build** needs `google-services.json` (Firebase Console →
Project Settings → the Android app, package `dev.souschef.app`) in
`android/app/`. It is gitignored; CI injects it from the
`GOOGLE_SERVICES_JSON_BASE64` secret (see `.github/workflows/build-android.yml`).

> The service-account JSON (send side, backend secret) and `google-services.json`
> (client config) are **different files**. The JSON is a private key — never
> commit or paste it.

## Where the credentials live (backend config)

The keys are backend secrets. Full details are in the **API repo**
(`docs/guides/push-notifications.md`). Summary of the env vars:

| Var                                               | Secret | Purpose                                                  |
| ------------------------------------------------- | ------ | -------------------------------------------------------- |
| `APNS_AUTH_KEY`                                   | Vault  | the `.p8` PEM                                            |
| `APNS_KEY_ID` / `APNS_TEAM_ID` / `APNS_BUNDLE_ID` | —      | JWT header + issuer + `apns-topic`                       |
| `APNS_PRODUCTION`                                 | —      | `false` = sandbox (dev), `true` = TestFlight / App Store |
| `FCM_SERVICE_ACCOUNT`                             | Vault  | the whole service-account JSON                           |

## Security

- **Never commit** the `.p8`, the FCM service-account JSON, or
  `google-services.json` — all are gitignored.
- The `.p8` downloads **once**; store it immediately.
- **If a key leaks:** revoke it (Apple portal / Firebase console) and issue a new
  one. The old key keeps working until revoked, so rotate promptly.
- Keys rotate rarely; device **tokens** rotate often — the client re-sends via
  `updateDevice` (`onTokenRefresh`), and the backend prunes dead tokens
  automatically on `410` / `UNREGISTERED`.

## Client wiring (already built)

The mobile side is complete; pointers for future changes:

| Concern                      | Where                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Acquire token (per platform) | `iosPushProvider` (APNs) / `nativePushProvider` (FCM), injected in `App.tsx`; sent via `authService` → `registerDevice` |
| iOS native forwarding        | `AppDelegate` → `PushNotificationForwarder` (+ `SousChef-Bridging-Header.h`) → `RNCPushNotificationIOS`                 |
| Receive / tap → deep-link    | `iosPushMessaging` / `nativePushMessaging` → `routeNotificationTap` (what it asks, then `data.type`, `data.category`)   |
| OS app-icon badge            | `badgeSync` keeps it in sync with the unread count                                                                      |

## Payload contract

A push standing for one notification carries `notificationId` (dedup key — must
match the WebSocket notification id), `type` (the `NotificationType`, e.g.
`LOW_STOCK`; `WEEKLY_DIGEST` opens Pantry Analytics on the week it sums up),
`category` (the `NotificationCategory`: otherwise, a category a feature claims
opens that feature's tab, and any other opens the notification's detail),
`sourceId` / `sourceType` when set (which entity it is about), and the display
parameters `pushCopy` words the tray entry from.

One that asks for a decision opens itself whatever its category: an invite on
its detail, which answers it, and an expiry reminder on its detail with the
stock check of its stacks open. A reminder whose row names no stack opens the
pantry.

A feature's tab opens on the list or the pantry the notification is about, its
source (`heldNotificationPlaceNow`): a `SHOPPING_LIST` or a `PANTRY` itself, a
`PANTRY_ITEM`'s pantry, a `SHOPPING_LIST_COLLABORATOR`'s list. A pantry in
another home switches the app to that home; the account's default home stays. One
that names neither, or one the device lacks, leaves the tab on what it showed,
except a push the feed has not brought yet, whose list may still be on its way.

A reminder of planned meals opens the Meal Plan tab at today, on the plan of the
first meal it names that the device holds, and the recipe of the one meal it names
over the plan when the device holds that too. A
`COOKING_REMINDER`'s source is its `MEAL_PLAN_ITEM`, so its push finds the meal
before the feed brings the notification; a `MEAL_PLAN_REMINDER` names its meals
only in its data (`mealPlanItemId`), so its push finds them once the feed has
brought it. A reminder of several meals, or of one without a held recipe, opens
the plan alone. A `RECIPE_RECOMMENDATIONS` of one recipe opens that recipe; of
several, or one the device does not hold yet, its detail, which lists them
(`heldNotificationRecipesNow`).

Where a tap leads is `notificationDestination`, and the navigation actions are
`notificationDestinationActions`: the same for a tapped push and for a row in
the list, dispatched in order from the root, since a navigate from a screen
drops every route after that screen. A navigate returns to a screen already
open beneath (`pop`) instead of stacking another, Pantry Analytics aside: one
already open may be on another pantry or range. The detail reads
`Query.notification` from the cache when the feed holds the row, and from the
server when it does not, as for a push opened from a closed app. Opening from a
push marks the notification read even when the device did not hold it; the
answer states the row and the badge.

A **summary** — two or more notifications deferred by quiet hours or a delivery
slot, still unread when it is delivered — names only the set: `coalescedCount`
and `coalescedTypes`, with no id, type, category, source or display parameters.
Android words it from the count, and a tap opens the feed. A deferred push with
one member left arrives as that notification itself.

**Where `title` / `body` live differs by platform:** iOS puts them in
`aps.alert` (the OS auto-displays it when backgrounded/killed), so they are _not_
in the iOS `data`; Android sends **data-only** (no `notification` block), so
`title` / `body` ride inside the FCM `data` and react-native-notify-kit draws the
tray entry.

**Foreground display is suppressed on iOS** (`AppDelegate`'s `willPresent`
returns `[]`) so no OS banner shows while the app is open — the in-app WebSocket
feed owns the foreground, matching Android. Silent (`content-available`) pushes
are completed by `iosPushMessaging` (`notification.finish()`) so iOS doesn't
throttle background delivery.

The badge is the live unread count, set by the server on each alert push and
kept current client-side by `badgeSync`. Send-side detail lives in the API repo
(`docs/api/notifications.md`, `docs/guides/push-notifications.md`).

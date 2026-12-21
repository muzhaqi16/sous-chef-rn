# Session end & transport

How a session ends, how tokens rotate, and how WebSocket close codes are read.
The short rules live in [`.claude/rules/session.md`](../.claude/rules/session.md); this file carries the
mechanisms and the reasoning. The canonical, test-pinned record of the close
codes is `src/apollo/links/wsCloseCodes.ts` +
`src/apollo/links/__tests__/wsCloseCodes.library.test.ts`, which drives the
REAL installed graphql-ws against a fake socket — not this table. From 6.4.0,
graphql-ws leaves no unhandled rejection when a subscription is cancelled
mid-dial (probe `wsCancelledDialClose.library.test.ts`).

## Session end

**`authService.logout()` is the only sign-out.** A second path clearing a
different subset lets the previous person's notification inbox, scanner history,
item-autocomplete LRU and queued mutations survive a sign-out on a shared device.

`SESSION_SCOPED_STATE` in `src/store/resetManager.ts` is the single list of
what a session end removes. `resetStore` applies it in memory and
`clearAuthFromStorage` deletes the same keys from the persisted blob, so the
two cannot disagree. It spreads the notification and scanner slices' own
`initial*State`, so a field added to either is cleared without anyone
remembering.

`src/store/__tests__/sessionEndLeavesNoData.test.ts` plants a marker in
**every** key of the real `PERSISTED_KEYS` allowlist and requires each survivor
to be named in `KEPT_ON_PURPOSE` with a reason. Adding a persisted key fails
the test until someone classifies it.

**A session end must also STOP things, not just clear them.** Clearing the
tokens leaves the socket dialling, in-flight queries landing and the offline
queue waking — all against credentials the server has already refused, which is
what the user sees as a screen that never loads. `endSession` therefore runs
`runSessionTeardown()` (`src/store/sessionTeardown.ts`) _before_ the state
reset.

That registry exists because the steps live in the Apollo layer while
`endSession` lives in the store, and importing both ways closes the cycle
`store → resetManager → apollo/client → links → store`. Each module registers
its own step at module init — `logoutCleanup` the Apollo teardown,
`queueManager` the drain cancel — the same hand-off `registerApolloClient` and
`registerTokenRefresh` use. Four things about it are load-bearing:

- **The sign-out gate is one counted scope.** `whileSessionEnds`
  (`src/store/sessionEnding.ts`) holds it across the teardown AND the store
  reset, on both paths, and releases it however they exit; `authLink` and
  `errorLink` refuse every operation while it is held. A gate left latched by a
  throw would refuse the next sign-in's login mutation. `endSession` is
  single-flight, so N failing operations join one teardown.
- **`queueManager.onLogout()` is deliberately NOT called.** It deletes the
  user's queued writes, and a rejected refresh token is not the user choosing
  to discard unsynced work. The pending drain is cancelled and the queue
  belongs to nobody; the entries wait for that user's next sign-in, and another
  user's drops them. `onLogout` stays on the deliberate
  sign-out path.
- **`apiReachabilityBreaker`'s `/health` probe keeps running.** It is
  unauthenticated, and the sign-in screen needs to know whether the API is up.
- **`refresh-token-revoke` runs first** and reads the tokens before any other
  step or `resetStore` clears them.

**Push delivery follows the session, so every session end revokes its refresh
token.** The server pushes to a device only while the account holds a live
refresh-token lineage bound to it (the `x-device-id` the session was minted
with). No revocation route touches the push registration and the client does not
either: a session end sends no `updateDevice`, and signing back in resumes
delivery with no re-registration.

What the server cannot see is a session the client drops without telling it.
The `refresh-token-revoke` step (`src/services/auth/refreshTokenRevocation.ts`)
therefore parks the refresh token (plus the access token, which `/revoke`
denylists) in the platform's secure store and then `POST /revoke`s it. Parking comes first, so
a process kill mid-request loses nothing. A 2xx or a 4xx settles the entry; the
network, a 5xx or a 429 leaves it parked. `usePendingRevocationDrain` drains the
parked list on launch and whenever `isApiUnavailable` clears, one entry at a
time, stopping at the first unanswered request. The step is fire-and-forget: a
sign-out never waits on the network. `/revoke` needs no access token and is
idempotent, so it runs on server-ended sessions too. An `AUTH_TOKEN_EXPIRED`
end, for one, can leave the lineage live. A launch that finds stored tokens
with no user stored behind them (an iOS reinstall, or an upgrade that discards
an earlier build's store) parks them the same way before clearing them; a
launch quarantined in recovery storage keeps them, as its user waits in the
encrypted store.

Session tokens, the durable copy of the device id and the parked revocations
all go through the `secureStore` platform service (`requirePlatform('secureStore')`).
On mobile it is the OS keychain (`src/native/storage/keychain.ts`, adapted in
`secureStore.ts` beside it); stored logins and biometrics stay in that module
and are mobile-only.

`/revoke` deliberately leaves the device credential exchangeable, so the
settings sign-out keeps biometric sign-in working.

**What a device adds, its host registers.** `authService` signs in and out
with no device behind it. The steps that need one come from
`registerSessionHost` (`src/services/auth/sessionHost.ts`), which the mobile
app calls from `App.tsx` before the first sign-in
(`src/app/mobileSessionHost.ts`):

- `afterSignIn` registers the device for push, on idle
  (`src/services/device/deviceRegistration.ts`);
- `postSignInGate` decides, before auth state changes, whether a password
  sign-in goes on to the set-up step (`PostLoginBiometricScreen`), which offers
  biometric enrolment, or on a device without biometrics, remembering the
  sign-in;
- `forgetStoredSignIn` is a sign-out's first step: it revokes the device
  credential while the session can still authorise that, then deletes the
  biometric slot (`src/services/biometric/`);
- `renewStoredSignIn` runs after a password change this session survived: the
  change revoked every device credential, so the slot gets a new one or is
  dropped;
- `onSessionEnd` is the `session-host` teardown step, second after
  `refresh-token-revoke` and on every session end: it stops the device's
  push-token watch, so an earlier session's registration never writes for the
  next one.

A host that registers nothing signs out through the same teardown. `__tests__/core-portability/signOutWithoutHostSteps.test.ts` holds
that it still leaves no tokens, cache, queued writes or session-scoped state.

**Start-up has the same shape.** `useCoreStartup` (`src/bootstrap/`) runs the
core's steps once storage has hydrated: the device id, the offline-queue
failure handler and telemetry. A `StartupHost` adds the device's around them
(`src/app/mobileStartupHost.ts`): launch arguments before, the stored biometric
sign-in, haptics, performance marks and push registration after. Each host step
is reported by name when it fails and never stops the core's start;
`__tests__/core-portability/coreStartsWithoutHostSteps.test.ts` starts the core
with no host steps at all.

**A session is bound to the device only if the id is present at sign-in.**
`login` and `register` await `ensureDeviceId()` before minting, because
`authLink` sends only what the sync `getDeviceId()` already holds. A session
minted without the header is bound to no device, and nothing is ever pushed to
it. Refresh inherits the binding server-side.

**A device update is read as errors-as-data.** `UpdateDeviceResult` is a union
(`ConflictError | ForbiddenError | NotFoundError | UpdateDevicePayload |
ValidationError`), so a refusal RESOLVES and a `.catch` never sees it.
`readDeviceUpdate` in `src/services/device/deviceRegistration.ts` discriminates on
`__typename`; no caller may report a change from the absence of a throw.

Where the identity that names the device comes from, and why it is keychain-
primary: `docs/subscriptions-echo-and-budget.md` § The device identity.

## Token rotation

**A session end mints nothing.** A credential landing after the teardown cleared
storage is written back and re-arms the refresh, leaving a signed-out device a
live session — and `clearStore` does not cancel an in-flight refresh
mutation. So `setTokens` refuses a pair while the scope is held, the refresh
opens no rotation inside it, and a rotation that completes after its session
was cleared or replaced (the stored refresh token is no longer the one it
presented) is discarded. Dropping it is safe because `/revoke` retires the
whole token family under the issuance lock: the teardown's revoke of the
consumed predecessor also retires a successor the rotation already minted, and
a rotation that loses the lock to it is refused. One begun before the sign-out
still answers the request waiting on it, unstored and without re-dialling the
socket.

**A rotated pair is never held only in memory.** Losing it is not a
recoverable error: on relaunch the device would present the refresh token the
rotation spent, and past the replay window below the server revokes the whole
token family. So `authSlice.ts` clears `sessionTokensInKeychain` in the same
`set` that changes the pair, and `partialize` (`src/store/index.ts`) keeps the
pair in the encrypted blob until the keychain confirms it. A save confirms only
the pair it wrote: one landing after a later rotation, a sign-out or another
sign-in leaves the current pair in the blob until its own save lands.

**A lost rotation is survivable** — the server tells one apart from a dead
session. Rotation is single-use: a spent refresh token re-sent within ten
seconds is refused `AUTH_REFRESH_TOKEN_SUPERSEDED`, which means a successor is
valid and the session is alive. `AUTH_REFRESH_TOKEN_INVALID` is the terminal
one. Never collapse the two: signing out on the first ends a session the server
considers perfectly healthy.

**The hazard that remains is re-presenting a token you already know was
spent.** The server forgives a replay for ten seconds and then reads it as
compromise, revoking the whole token lineage — successor included. So the
retry rule is not "retry on superseded", it is **retry only once a different
token is stored** (`retryWithSuccessorToken` in
`src/apollo/links/refreshToken.ts`). An unchanged token means our own response
was the one that went missing and no successor exists anywhere; there is
nothing to recover, so defer rather than spend the lineage looking. That
decision lives in one place, and the socket's 4403 handling routes through it
rather than reconnecting straight into a second rotation attempt — the
reconnect backoff crosses the ten-second window by its fourth attempt.

**Nothing presents the refresh token while the app is in the background.** The
pair it buys could be lost there. Android runs no JS timers behind a paused
activity except while a headless task runs, so a push that wakes a process
still in memory fires every overdue timer at once: the scheduled refresh, a
socket's re-dial, a retry's backoff. The push is handled in moments and the
timers stop again, and React Native's `fetch` hands its answer over in a
`setTimeout(0)`, so the rotated pair waits, unstored, for the app to return. A
process killed before that relaunches on the spent token, long past the ten
seconds. So an HTTP refresh waits in `performTokenRefresh` until the app is
back, holding the gate below, and a handshake dialled in the background is
given no refresh token. A refresh already sent as the person leaves keeps that
risk.

**Only one exchange presents the refresh token at a time.** Both transports
can rotate the pair: the HTTP `refresh`, and the socket's handshake, which
sends the refresh token in `connectionParams` and gets the rotated pair back in
the `connection_ack` payload, the only delivery there will ever be. So
`refreshState` (`src/apollo/links/refreshToken.ts`) is the one gate both pass,
and two gates are what let the race in. An HTTP refresh holds it while it runs;
a handshake presenting the refresh token holds it until its ack or close
(`registerRotationGate`, as `wsLink.ts` cannot import the refresh module). The
other waits:

- **A dial during an HTTP refresh** waits for it in `url()`, before the socket
  opens, since the API closes a socket whose init has not come within 3 s. Its
  handshake then presents the pair the refresh stored. A refresh that starts
  after `url()` has let the dial go finds the handshake's claim refused, so the
  dial withholds the refresh token; if its access token has expired it is
  refused 4403, and the next dial carries the pair.
- **An HTTP refresh during a handshake** waits for the ack, which stores any
  pair it rotated before it lets go. The refresh then uses that pair as it is,
  or rotates if the handshake rotated nothing. Requests refused at once share
  that one refresh.
- **A handshake left unanswered** holds the gate for at most
  `HANDSHAKE_ACK_TIMEOUT_MS` (5 s): graphql-ws then closes it 4504 and dials
  again. That is half the server's ten-second replay window, so when only the
  ack was lost, the spent token HTTP presents next does not end the session.

The server spends the token on a handshake only when the presented access
token has actually expired, so an ordinary connect, and one just after an HTTP
refresh, still costs nothing. A dial holding an access token that has already
expired (a launch after a long absence) has HTTP rotate the pair first, in
`url()`, and dials on the new pair. The handshake's rotation is left for a token
that expires mid-dial.

**A request is never sent with an access token that has already expired.**
`authLink` tells "expires in four minutes" from "expired an hour ago": the
first refreshes ahead without stalling, the second awaits
`proactiveTokenRefresh()` and sends what it returns.
`isTokenExpiringSoon(token, 5min)` is true for both, so a single call cannot
tell them apart: collapsed, six concurrent operations present the same dead JWT
and draw six rotations between them. The refresh itself is single-flight
(`refreshState` + `refreshQueue` in `src/apollo/links/refreshToken.ts`); the
REQUESTS are gated on it too.

## Password rules

**A password being SET goes through `newPasswordRule`, not `passwordRule`**
(`src/utils/validation/common.ts`), and each mirrors the server exactly.
SETTING one (register, reset, change) is 8–72 characters with a lowercase
letter, an uppercase letter and a digit — checked locally because a doomed round
trip spends the rate budget and comes back as an unlocalizable English
`message`. SIGNING IN reads back a password the account ALREADY has, and the
server's login schema asserts only non-empty plus the 72 cap (bcrypt's limit,
not a policy), so `passwordRule` asserts only that too: any extra rule refuses a
real password, and the reset flow needs the account it cannot reach.
`src/utils/validation/__tests__/auth.test.ts` § "the password policy for a
password being SET" pins both halves.

## WebSocket close codes

**graphql-ws owns the reconnect loop. The app owns only the verdict.** The
library re-dials after every retryable close, re-evaluating `connectionParams`
each attempt; `url()` in `src/apollo/links/wsLink.ts` supplies the backoff curve
and parks a retry while the device is offline (see `awaitDialPermission`, and
the paragraph below on why `retryWait` cannot hold it). `shouldRetry` is the
single hook over that loop and answers one question — **is this verdict
terminal** — reading `src/apollo/links/wsCloseCodes.ts`.
`shouldAutoReconnect` is folded into it, because it is the only thing that
can stop a re-dial.

**Do NOT add a second reconnect or backoff loop beside it.** A timer whose
action is `wsClient.terminate()` does nothing useful: `terminate()` is
`if (connecting) emit('closed')`, a no-op once a socket has closed, since
graphql-ws clears `connecting` in its own close handler. It can interrupt a live
connection but never dial one, so every path that looks like recovery silently
isn't. (Pacing also
does not belong in `retryWait`: graphql-ws resets `retries` on every ack and
skips `retryWait` for close 1000 — pacing lives in `url()`, which every dial
passes through. Asserted by the "server that accepts then immediately closes"
cases in the library test.)

**A re-dial the app asks for** (`reconnectWebSocket`: a token stored, the
language switched) terminates an acked socket at once. Asked while a dial is in
flight, it leaves that dial to re-dial itself: `url()` records the request
generation it dials at, and `connected` terminates again if it moved. A burst
costs one extra dial and drops none, and a requested re-dial skips the backoff.

| Code                      | Meaning                                                                             | Response                                                           |
| ------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 4403                      | Token is stale — expired, or superseded by a rotation we lost                       | **Never terminal.** Retry; one HTTP refresh as a fast path         |
| 4410                      | Subscription lifetime cap                                                           | Retry with the counter reset, so the next wait is the base delay   |
| 4411                      | Build below the server minimum                                                      | Stop; prompt to update                                             |
| 4412                      | Session unrecoverable — at the handshake **or** revoked mid-stream                  | Stop **and** `endSession`                                          |
| 4429 / 4500               | Transient, but the library refuses to retry them regardless                         | The subscription layer re-subscribes (see below)                   |
| 4413                      | API key refused                                                                     | Stop, but do **not** sign the user out — it is a build fault       |
| 1006 / 1000               | Transient                                                                           | Library retry with backoff                                         |
| 4504                      | The handshake went unanswered past `HANDSHAKE_ACK_TIMEOUT_MS`; graphql-ws closed it | Library retry with backoff; the close lets go of the rotation gate |
| 4400 / 4401 / 4406 / 4409 | Protocol violation                                                                  | Stop; only a code change fixes it                                  |
| 4004 / 4005               | graphql-ws's own BadResponse / InternalClientError — never sent by our server       | Library-fatal; the subscription layer re-subscribes                |

**`shouldRetry` is not consulted for every code.** `shouldRetryConnectOrThrow`
(graphql-ws `dist/client.js`) rethrows 4400, 4401, 4406, 4409, 4429, 4500 and
its own 4004/4005 before reaching it — and a rethrow errors every active
subscription's sink. Apollo's `useSubscription` has no auto-restart, so those
subscriptions are finished until something re-subscribes.
`useSubscriptionTransportRecovery` is what does, inside
`useRecoveringSubscription`, the one door to `useSubscription`;
`isLibraryFatalCloseCode` records the list, and the library
test pins it to the installed package's actual behaviour.

**A server end a retry can get past is restarted too.** The server can end one
subscription with an error result while the socket stays up: `SUBSCRIPTION_ERROR`
(documented retryable), or an `INTERNAL_SERVER_ERROR` tagged
`category: "infrastructure"` (a database or pool it could not reach, as while it
restarts). No reconnect follows, so `isRetryableServerEnd` sends those through
the same backoff and cap. Any other server error repeats as it is and stays
ended.

**Re-subscribing restores the stream, not what it missed.** A subscription
only delivers what happens after it connects. `onWebSocketReconnected` feeds
two listeners: `useSubscriptionTransportRecovery` restarts errored
subscriptions, and the resync's `wsReconnected` event
(`src/apollo/refetchEvents.ts`) re-requests the active queries once the offline
queue has drained, skipping when no session is live or one is ending
(`LogoutCleanup.isInLogoutProcess()`). A session end's `disposeWebSocket()`
stops the socket, so it stops `wsReconnected` with it. Nothing else refetches on
reconnect; see
[Apollo client patterns § Resync](apollo-client-patterns.md#resync).

**Never branch on the close reason.** Each code carries exactly one verdict,
and the same reason string is emitted for several distinct conditions.

**A session end must drop the socket client, not just dispose it.** `dispose()`
latches `disposed` inside graphql-ws with no reset, and a disposed client
connects once and then refuses every retry — silently. `disposeWebSocket()`
(`src/apollo/links/wsLink.ts`) therefore clears the reference so the next
`enableAutoReconnect()` builds a fresh one.

**Every socket client comes from the host's transport.** A rebuilt client
dials with the same `WebSocketTransport` the host passed to
`createApolloClient()`. On mobile that is React Native's `WebSocket` with
`x-api-key` on the upgrade, so a rebuilt socket authenticates like the first.
Whether the app is in the foreground comes from the `appLifecycle` port. See
[Apollo client patterns § Building the client](apollo-client-patterns.md#building-the-client).

## See also

- [Apollo client patterns](apollo-client-patterns.md) — subscription cache
  write scoping, and § Resync for what runs after a reconnect.
- [Local-first architecture](local-first-architecture.md) — the offline queue
  the teardown deliberately does not delete.

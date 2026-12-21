---
paths:
  - 'src/services/authService.ts'
  - 'src/services/auth/**'
  - 'src/hooks/auth/**'
  - 'src/apollo/links/**'
  - 'src/apollo/logoutCleanup.ts'
  - 'src/store/resetManager.ts'
  - 'src/store/session*.ts'
---

# Session end and token rotation

Mechanism: `docs/session-and-transport.md`. Only the rules naming a test have
a gate.

- `authService.logout()` is the only sign-out a person starts; a session the server ends runs `runSessionEnd`; `SESSION_SCOPED_STATE` lists the root store's fields a session end removes (`sessionEndLeavesNoData.test.ts`).
- Never `client.stop()`: one client serves every session, and `stop()` ends its watched queries and disconnects resync for good (`sessionEndKeepsResync.test.ts`); `clearStore` cancels the queries in flight, and a mutation in flight still lands. (@apollo/client 4.3.11; probe `storeResetCancellation.library.test.ts` for `clearStore`)
- A session end stops things before clearing: `runSessionTeardown()` first; the sign-out gate is one counted `whileSessionEnds` scope held through the store reset; `queueManager.onLogout()` only on deliberate sign-out; `/health` keeps probing.
- A session end mints nothing: `setTokens` refuses a pair inside the scope, and a refresh that outlives its session is discarded (`refreshToken.ts`), since `/revoke` retires the whole token family.
- Every session end revokes its refresh token (`POST /revoke`, parked in the keychain until the API answers), never the push token; `login` and `register` await `ensureDeviceId()`.
- A session end drops the socket client (`disposeWebSocket()`), not just disposes it; no second reconnect loop; reconnect pacing goes in `url()`.
- `AUTH_REFRESH_TOKEN_SUPERSEDED` ≠ `_INVALID`: never sign out on the first; retry only once a different token is stored (`retryWithSuccessorToken`). (the installed `@muzhaqi16/api-schema`)
- Only one exchange presents the refresh token: `refreshState` is the one gate, held by an HTTP refresh, or by a socket handshake until its ack or close (`oneRotationAtATime.test.ts`); never send on a dead access token: await `proactiveTokenRefresh()`.
- `getDeviceId()` is sync and never mints; `ensureDeviceId()` is the async single-flight resolver (`singleDeviceIdentity.test.ts`).
- An account-state refusal is `AUTH_ACCOUNT_SUSPENDED`: never match `extensions.reason`; the queue never retries it. (the installed `@muzhaqi16/api-schema`)
- With `user` null past `loading`, the navigation state reads `'auth'`, so the signed-in tree never renders signed out, un-flattening views as the stack animates it out. (a Fabric crash seen on a device with react-native-screens 4.30.1; without the rule, three sign-outs on 4.31.0 and an Android 16 emulator did not crash)

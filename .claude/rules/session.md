---
paths:
  - 'src/services/authService.ts'
  - 'src/services/auth/**'
  - 'src/hooks/auth/**'
  - 'src/apollo/links/**'
  - 'src/apollo/logoutCleanup.ts'
  - 'src/store/resetManager.ts'
  - 'src/store/session*.ts'
  - 'src/features/home/components/CreateHomeForm.tsx'
  - 'src/features/home/screens/HomeManagement.tsx'
  - 'src/features/home/screens/JoinHomeByCodeScreen.tsx'
  - 'src/features/home/screens/useHomeDetailManagement.ts'
  - 'src/features/notifications/components/InvitationAcceptanceModal.tsx'
  - 'src/features/onboarding/components/OnboardingOffers.tsx'
  - 'src/features/shoppingList/components/ShareCodeSection.tsx'
  - 'src/features/shoppingList/components/ShareInviteSection.tsx'
  - 'src/features/shoppingList/components/useShoppingListSelectorModal.tsx'
  - 'src/features/shoppingList/hooks/usePendingListInvites.ts'
  - 'src/features/shoppingList/screens/JoinByShareCodeScreen.tsx'
  - 'src/features/shoppingList/screens/useInviteByToken.ts'
---

# Session end and token rotation

Mechanism: `docs/session-and-transport.md`. Only the rules naming a test have
a gate.

- `authService.logout()` is the only sign-out a person starts; a session the server ends runs `runSessionEnd`; `SESSION_SCOPED_STATE` lists the root store's fields a session end removes (`sessionEndLeavesNoData.test.ts`). `choice`
- Never `client.stop()`: one client serves every session, and `stop()` ends its watched queries and disconnects resync for good; `clearStore` cancels what is in flight (`sessionEndKeepsResync.test.ts`). `fact` (@apollo/client 4.3.11; probe `storeResetCancellation.library.test.ts` for `clearStore`, no probe for `stop()`)
- A session end stops things before clearing: `runSessionTeardown()` first; the sign-out gate is one counted `whileSessionEnds` scope held through the store reset; `queueManager.onLogout()` only on deliberate sign-out; `/health` keeps probing. `choice`
- A session end mints nothing: `setTokens` refuses a pair inside the scope, and a refresh that outlives its session is discarded (`refreshToken.ts`), since `/revoke` retires the whole token family. `choice`
- Every session end revokes its refresh token (`POST /revoke`, parked in the keychain until the API answers), never the push token; `login` and `register` await `ensureDeviceId()`. `choice`
- A session end drops the socket client (`disposeWebSocket()`), not just disposes it; no second reconnect loop; reconnect pacing goes in `url()`. `choice`
- `AUTH_REFRESH_TOKEN_SUPERSEDED` ≠ `_INVALID`: never sign out on the first; retry only once a different token is stored (`retryWithSuccessorToken`). `fact` (`@muzhaqi16/api-schema` 5.0.0-beec473; no probe)
- Only one exchange presents the refresh token: `refreshState` is the one gate, held by an HTTP refresh, or by a socket handshake until its ack or close (`oneRotationAtATime.test.ts`); never send on a dead access token: await `proactiveTokenRefresh()`. `choice`
- `getDeviceId()` is sync and never mints; `ensureDeviceId()` is the async single-flight resolver (`singleDeviceIdentity.test.ts`). `choice`
- An account-state refusal is `AUTH_ACCOUNT_SUSPENDED`: never match `extensions.reason`; the queue never retries it. `fact` (`@muzhaqi16/api-schema` 5.0.0-beec473; no probe)
- `requireVerifiedEmail` call sites match the API's `@requireVerifiedEmail` set: invite, join and `enableHomeJoinLink` always; `createHome` and `shareShoppingList` only when the flag is true; never gate withdrawing, leaving, declining an invite or closing a join link. `fact` (`@muzhaqi16/api-schema` 5.0.0-beec473; not in the introspected SDL; no probe)
- With `user` null past `loading`, the navigation state reads `'auth'`, so the signed-in tree never renders signed out: that un-flatten crashes Fabric. `fact` (react-native 0.88.2, react-native-screens 4.30.1; no probe, device)

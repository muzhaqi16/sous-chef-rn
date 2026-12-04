# Subscriptions — budget, device identity

Two things about the subscription contract that are easy to get wrong and
cheap to state. The document-size rules live with their guard
(`__tests__/graphql/documentLimits.test.ts`); this covers the rest.

## The budget, and this client spends 1

One stream, mounted for the session: `FeedPokes` (`mySyncPokes`, in
`useChangeFeed`). A poke names a scope and the feed pulls its change, so no
domain event stream is opened; what the feed does not hold yet (meal plans, the
account) is read again on a resync. The API caps a person's concurrent
subscriptions **across every device** (6 since API 8.11), so the number that
matters is 1 × devices, plus up to one un-reaped generation per device
mid-reconnect. A second stream would halve how many devices fit, so measure
before adding one.

`SUBSCRIPTION_LIMIT_EXCEEDED` is a **capacity** condition, not a document
defect: the connection stays open and only the over-limit operation is refused,
and it frees up as other devices disconnect. It must stay retryable — it is
deliberately excluded from `PERMANENT_REJECTION_CODES` in
`src/utils/subscriptionErrorHandler.ts`, which is the list that permanently
disables a stream.

## The device identity

One value identifies this install to the server, and every surface presents it:
the `x-device-id` header, the socket's `connectionParams.deviceId`,
`registerDevice(input.deviceId)`, and the issue, exchange and revoke of a device
credential. No other module mints or persists one.

|              |                                                                           |
| ------------ | ------------------------------------------------------------------------- |
| Value        | `device_` + uuid v4, minted once                                          |
| Owner        | `src/services/auth/deviceId.ts`                                           |
| Durable copy | the keychain (`DEVICE_ID_SERVICE`), `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` |
| Fast copy    | the MMKV `device_id` key, read synchronously                              |

**Two accessors, picked by whether the caller can wait.** `getDeviceId()` is
synchronous and read-only — it answers from the memo or the MMKV mirror and
never mints, so `authLink` and `wsLink` can call it inside the request path and
get `null` rather than an identity no later launch agrees with.
`ensureDeviceId()` is the async, single-flight resolver: mirror, then keychain,
then mint. Registration and the three device-credential operations use it,
because none of them can proceed without an identity.

**The keychain is authoritative, and a mint reaches it first.** The device
credential lives in the keychain and is BOUND to this value; on iOS a keychain
entry outlives an app deletion while MMKV does not, so an identity held only in
MMKV would let a surviving credential name a device the server has never seen —
refused as `AUTH_DEVICE_CREDENTIAL_INVALID`, and the enrolment silently dropped.
Android removes both together on uninstall, so there the two stay in step by
construction.

**Neither accessor touches the recovery store.** When the device key is
unavailable `initializeSecureStorage` opens the unencrypted recovery instance,
which `purgeRecoveryStorage` erases on the next healthy launch. `isStorageReady()`
is true for it, so the mirror is gated on `isRecoveryStorage()` as well:
`ensureDeviceId()` still serves the keychain's value during an outage, and
nothing is minted into a file that is about to be discarded.

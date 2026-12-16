# Local-first writes — decision record

Decision record. It governs how a write applies on the device and how it
replays, where the build left the original planning notes. Each entry is
dated and names what it supersedes; an earlier entry stays. How the system
works today: [`local-first-architecture.md`](local-first-architecture.md).

## 2026-06-04: no `useLocalFirstMutation` primitive

Supersedes the planning notes' § 3.1. A write is one `defineRowWrite` per
operation, sent by `useLocalWrite` over `pendingWrites.send`, with the shared
row writers and `settleMutation` (`local-first-architecture.md` § 2, § 4).

## 2026-06-08: identity is a client-generated cuid2

Supersedes the planning notes' § 8, a temporary id reconciled when the server
answers. The device mints the id the server keeps, so nothing maps ids: the
temporary-id machinery (`idMapping`, `resolveIds`) was deleted
(`local-first-architecture.md` § 3).

## 2026-06-10: the offline UX ships with the writes

Supersedes the planning notes' Phase 4. The offline indicator
(`OfflineStatusPill`, `OfflineTransitionAnnouncer`) covers a device offline and
an API down, with a live count of pending changes
(`local-first-architecture.md` § 9).

## 2026-09-30: a queued write replays as its canonical mutation

Supersedes replay through the `Sync*` twins, which the API deprecated once it
made each canonical write safe to re-send (`local-first-architecture.md` § 5).

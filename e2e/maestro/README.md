# Maestro flows

UI and accessibility regression flows for the Android app (`dev.souschef.app`).
Detox (`e2e/`) remains the end-to-end suite; these flows check what Detox does
not: accessibility-tree assertions and audit regressions.

```
flows/      one user-facing check per file, tagged (smoke, auth, a11y, layout, …)
subflows/   reusable steps, only run through `runFlow`
references/ screenshots a flow compares against (see Layout flows)
config.yaml runs everything under flows/
```

## Running

Start an emulator with the app installed, then either:

- from Claude Code, the Maestro MCP `run` tool with `dir: e2e/maestro`, or
- `maestro test e2e/maestro`

Never both at once: the CLI and the MCP server share the device's driver, and
starting one kills the other's session.

Sign-in uses the fixture account unless `EMAIL` and `PASSWORD` are passed
(`-e EMAIL=… -e PASSWORD=…`). Keep a real person's credentials out of these
files.

## Layout flows

Jest computes no layout, so a label that wraps mid-word or a row that clips
passes every unit test. `flows/layout/` walks the five tabs, Profile and App
Settings under one condition each, through `subflows/walk-main-screens.yaml`:

- `large-text.yaml`: the app's own Largest text (×1.3). Maestro cannot set
  the system font size; for the worst case run
  `adb shell settings put system font_scale 2.0` first, pass
  `-e OS_FONT_SCALE=200`, and set it back to `1.0` after. Only then
  does the week strip actually scroll. It ends on its side, through
  `subflows/landscape-short-window.yaml`: the add menu scrolls to its farthest
  entry and Plan to its last section.
- `dark-mode.yaml`: the app on System, the device switched to dark while it
  runs.

Each screen must settle with no error state, both ends of the week strip must
be selectable, and a pick must bring the strip back to the day. A settings row
must still toggle. The walk matches week days by their English names, as the
fixture account reads the app in English.

**Screenshots for review.** Each screen is saved as
`e2e/artifacts/maestro/<condition>-NN-<screen>.png` (git-ignored). Maestro
resolves a relative `takeScreenshot` path against its working directory, so
run from the repo root. A person or an agent reads these screenshots; nothing
checks them automatically.

**The tab bar against a reference.** The tab bar shows no account data, so
the walk compares its crop with `references/tab-bar--<condition>.png` at
99.5%. Two recordings on one emulator are identical. One label's glyphs cover
about 0.9% of the crop, so a label that re-wraps fails. Content showing
through the pill's rounded corners can shift a few hundred pixels, which the
threshold absorbs. The references were recorded on the 1080×2400, 420 dpi
Android 16 emulator; another device needs its own. A failed comparison writes
`<reference>_diff.png` beside it (git-ignored).

To record or re-record after an intended change to the tab bar, run with
`-e RECORD=true` (and the same `CONDITION`), then copy
`e2e/artifacts/maestro/tab-bar--<condition>.png` into `references/`. An
`assertScreenshot` path is resolved from the flow file, unlike `takeScreenshot`.

The flows leave Appearance on System with Default text, and the device in
light mode.

## Known failures

Flows tagged `known-failure` assert behaviour the app does not have yet. Each
names its finding in `docs/audits/ui-ux-2026-12/UI_UX_AUDIT.md`; drop the tag in
the change that fixes it.

## What a flow cannot check

On Android, Maestro reads every view, including those hidden from screen
readers (`importantForAccessibility="no-hide-descendants"`), and reports no
accessibility importance. A flow therefore cannot show what TalkBack reaches,
such as whether an open sheet hides the screen behind it. That is held by a
Jest test (`BackdropCoveredView` in `OverlayBackdropProvider.test.tsx`) and a
TalkBack pass on a device.

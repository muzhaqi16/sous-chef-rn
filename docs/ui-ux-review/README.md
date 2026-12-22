# Sous Chef mobile UI and UX review

December 21, 2026 · iOS and Android · Proposed standards and work plan · No application changes

**Start with the shopping trip.** Someone who checks off the last grocery should see that shopping is complete, where the purchase went and how to put it away. In the Android walkthrough, the app instead invited them to start an empty list while showing one purchased item. Moving that item to the pantry completed two steps on Today. This one trip exercises navigation, feedback, forms, units and progress across three tabs.

Two issues warrant attention across the app first. The default primary button pairs white with orange at **2.585∶1**. With large text in landscape, **Add recipe disappears** from Today’s menu and the meal planner leaves only a sliver of the day list. Keep the existing five destinations and shared components for the first comparison. Test changes to the navigation structure with people before committing to a redesign.

| After checking off the last item | The same item under Purchased |
| --- | --- |
| <img src="evidence/list-finished.png" alt="Shopping shows zero with instructions to start a list while Purchased shows one." width="230"> | <img src="evidence/purchased.png" alt="Purchased still contains Milk with individual and bulk pantry actions." width="230"> |

## How to use this review

1. Agree on [the product standards and React Native patterns](standards.md). These are proposed decisions for Sous Chef, including what should happen when a task is interrupted, blocked or complete.
2. Check the [platform guidance](platform-guidance.md) for the primary sources, units and exceptions behind them. Cross-platform targets are product choices. A native accessibility conformance assessment would require more work.
3. Inspect the [findings and reproduction steps](findings.md). The screenshots link to specific observations. Source references explain the relevant behavior. Hypotheses still need user research.
4. Use the [delivery and validation plan](plan.md) to baseline tasks, prototype alternatives, stage implementation and decide when each change is ready. Do the baseline and design review before editing application code.

## Proposed order

| Order | Outcome | Findings |
| --- | --- | --- |
| First | Read the primary action, find every destination and reach every menu entry and meal in a small window. | [Contrast](findings.md#f1-the-default-colors-make-important-actions-hard-to-distinguish) · [Add menu](findings.md#f2-the-floating-controls-lose-a-menu-entry-in-landscape) · [Calendar](findings.md#f3-the-calendar-leaves-almost-no-room-for-meals) |
| First complete journey | Add a grocery, correct a unit, buy it, locate it again and move it once. Align Today’s progress with that journey. | [Last item](findings.md#f4-the-last-checkmark-looks-like-an-empty-list) · [Quick entry](findings.md#f5-a-quick-grocery-entry-leads-to-a-long-form) · [Pantry transfer](findings.md#f6-putting-purchases-away-requires-a-second-quantity-decision) · [Progress](findings.md#f7-the-checklist-marks-a-different-milestone-from-its-label) |
| Next journeys | Start without an account, find personal recipes and plan a meal without guessing the prerequisites. | [Household size](findings.md#f8-household-choices-advance-differently) · [Personal recipes](findings.md#f9-account-creation-gets-priority-over-personal-recipes) · [First meal](findings.md#f10-adding-one-dinner-takes-a-detour-through-plan-setup) |
| In every change | Verify focus, touch areas, language, connectivity, data loss prevention and responsiveness. | [Cross-cutting checks](plan.md#release-checks) |

## What the evidence covers

- **Observed** on an isolated, read-only Pixel 9a emulator, Android API 36. I used the existing [local release variant](../../android/app/build.gradle) of [Sous Chef 5.0.5](../../package.json), build 211, x86_64, with a fresh install. I switched off connectivity before starting the local profile. The walkthrough covers entry, onboarding, all five tab roots, a manual shopping item, its pantry transfer and a custom dinner. The [captures](evidence/) use English and synthetic data. The emulator was shut down afterwards.
- **Inspected** in the working tree based on `8b885d229564`, including pre-existing uncommitted edits. Source links point to this checkout and can move. The existing APK was built separately. Its exact source revision is unverified. Existing project prose, comments and test names were excluded as evidence of correct behavior.
- **Checked independently** with color calculations and a focused run of nine existing Jest suites. See [verification details](findings.md#verification-details). Assertions show what is protected today. Platform guidance and task outcomes determine what to keep.
- **Still open** are iOS device behavior, VoiceOver and TalkBack operation, other languages, full software keyboard coverage, other device sizes, signed-in collaboration, sync recovery, performance and real user comprehension. This is a targeted inspection, with no user study or claim of app-wide coverage.

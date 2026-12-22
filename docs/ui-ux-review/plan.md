# Design and validation plan

[Review overview](README.md) · [Standards](standards.md) · [Findings](findings.md)

**First decision.** Adopt the [platform checks](platform-guidance.md) and [product standards](standards.md) as review criteria. Confirm the behaviors below with people before implementation. Keep the five destinations, current access rules and stored data for the first design comparison. The observed contrast and clipping issues can be evaluated directly. Their priority follows how many tasks they affect and whether they can block completion. Frequency across the user base is unknown.

## Before changing code

| Responsible role | Work | Decision or evidence to leave behind |
| --- | --- | --- |
| Product and design | Walk the tasks below without coaching. For each screen, name the object, primary action, visible result and recovery. Agree on the names for List, Purchased, Pantry, stock units and package sizes. | One annotated journey per task covering default, empty, blocked, error and success states. Decide what the Today checklist promises. |
| Engineering and QA | Reproduce F1–F10 on a build tied to a revision. Record flags, account type, role, data, OS, orientation, text size, appearance and input method. Check Android and iOS. | For each finding, record reproduced, different or unresolved, with a capture or measurement. Review uncommitted changes before planning any patch. |
| Design and research | Make paper or clickable alternatives for the shopping trip, first meal and personal recipes. Include large text and one long translation. Test navigation labels separately from the visual treatment. | Record where each person expects to go, where they actually go and what they believe changed. Choose the smallest intervention that resolves the observed problem. |
| Team review | Compare current and proposed paths and identify any required changes to permissions, persistence or business logic. | Approve the specific behavior, content, access rules and acceptance checks for each change. Keep untested guesses visible. |

### Baseline tasks

Use [moderated usability testing](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing). Start with a small qualitative round, for example six people split between first-time and returning users. Include people who use enlarged text, assistive technology and shared households. Add focused sessions if needed. Use each person’s normal input method. Obtain consent, use fictional data and avoid collecting personal grocery or dietary histories.

Read only the prompt. Let people choose their own starting point. Give each person a fresh fixture for unrelated tasks. Introduce the next part of the grocery trip after the preceding step. Record any intervention separately.

| Prompt | Observe without prompting |
| --- | --- |
| “You want to try this on this phone without registering. You can decide preferences later.” | Can they get to a usable screen, explain where their data lives and later change a preference? |
| “You’re heading to the store. You need one litre of milk. Put that in the app.” Then “You just bought it. What’s left to buy?” | First destination, corrections, time to a saved item, whether they know where the purchase went. Ask them to reverse an accidental check and buy it again. |
| “You’re home. Put the milk in the fridge and see how much you have. What happened to the list?” | Can they predict whether the list entry will remain, recover from an omitted unit and find exactly 1 L in the intended pantry? |
| “Keep a family recipe on this phone. Later, find it again.” | Does the person think an account is required? Can they distinguish personal recipes, saved recipes and discovery? |
| “Dinner on Monday is soup for two. You have no recipe for it and need no groceries. Record that.” | Do they reach the correct day, slot and servings without creating a shopping list? Can they change the date? |
| “You’re helping with someone else’s list. The connection drops. Show what you think the other person can see.” | In a controlled shared profile, compare their explanation with actual local, pending, acknowledged or rejected changes. Repeat with read-only access. |

Record **unassisted completions / attempts** for each task and configuration, first action, backtracks, errors, prompts, time to the correct saved result and the person’s explanation of what happened. Count a wrong amount, date, destination or extra write as a failed result. Report individual blockers and assisted completions separately. Use timing to diagnose friction. Allow time to think aloud.

Use equivalent data for follow-up trials. Alternate the order of competing designs or recruit fresh participants to reduce learning effects. Compare like tasks and access methods. A small sample identifies problems and cannot establish population rates. Revise a path if people repeatedly need a hint or misread the result. Resolve any reproducible access barrier or unintended write before proceeding. Validate assistive behavior in a native build even if the prototype succeeds.

## First journey to prototype

The proposed path for a local household is **List → add Milk → check Milk → view Purchased → move to Pantry → verify stock**. Keep Today’s shortcut as another entrance. The same item should carry its name, quantity and any unit into the next step. Test these draft messages against the current screens.

| Known state for Weekly Groceries | What appears | Action and focus |
| --- | --- | --- |
| Still resolving the list or switching homes | Show loading or existing data clearly tied to its owner. Keep unknown totals unspecified. | Block writes to an unresolved destination. Do not announce completion. |
| Search or filters active with no visible match | “No matches in Shopping” with the search or filters still visible. Limit the claim to the device if partial. | Edit or clear the query. Restore the previous list position when possible. |
| Both totals confirmed zero | “No items on this list”. After a successful move, also confirm “Milk moved to Pantry”. | Offer Add item. After a move offer View in Pantry. Avoid repeating the first-use guide. |
| One remaining, none purchased | “Shopping (1)” and “Purchased (0)”. Show Milk and its amount together. | Check Milk. Keep edit and check separate. If viewing Purchased, explain where unchecked items live. |
| More items remain after checking | Update both totals and show the remaining items. | Keep the next row within reach. Provide Undo and a lasting way to uncheck in Purchased. |
| None remaining, one purchased | “Everything is checked off” and “View purchased (1)”. Keep the selected mode. | Announce completion once and provide a logical next focus target. In Purchased, offer Move to Pantry and Uncheck. |
| Transfer pending or rejected | Identify Milk, destination and save status. Keep the draft or show exactly which changes succeeded. | Block duplicate submission. Retry only the failed work when safe, including after a relaunch. |

Apply read and write permissions throughout. Compute totals for the selected list across pages. When authoritative counts are unavailable, limit claims to the loaded subset. If a collaborator edits the list mid-task, refresh the affected items before offering a bulk action. Name the scope and count at confirmation. Prove that the action operates on that scope.

For the transfer, test a summary like **Milk · 1 L → My home pantry · Fridge** with “Remove from Weekly Groceries” beside the commit action. Show the actual pantry name. For missing information, ask for the unit before showing a resolved summary. For “2 bottles, 1 L each”, check the intended stock representation with the existing unit rules. Never infer a conversion solely from a display label.

## Proposed implementation order after design review

Keep each change independently reviewable. Reference the [numbered findings](findings.md) and agreed task in the change description. Capture the current failure first. Reuse the existing components where they support the interaction.

| Order and scope | Proposed change | Acceptance evidence |
| --- | --- | --- |
| 1. Theme and shared controls · F1 | Separate foreground roles for solid fills, page actions and tinted selections. Review the primary button, plus, selected date, active tab, links and chips together. Update the tests preserving low contrast. | A matrix of actual foreground and adjacent backgrounds passes the [contrast criteria](standards.md#3-establish-a-visual-hierarchy-that-can-reflow) in both appearances and supported overrides. Check selected and pressed states separately. |
| 2. Navigation and available space · F2–F3 | Measure window, insets, occupied bars and content. Give Add a scrollable fallback. Compare a compact date selector with a list header. Preserve the selected day and navigation state. | Open in each orientation, rotate while open, pick each of four actions, dismiss by every supported method and check focus return. Reach all five destinations and interact with the first and last meal without controls covering them. Test the expanded calendar too. |
| 3. List and Today · F4, F7 | Use the state table above. Separate removal from filters. Name the checklist task for the approved milestone. Use a single action per task. | Check the last item, undo it, check it again and reopen Purchased. The state, totals, spoken result and progress match the data after relaunch. Existing members retain completed progress. |
| 4. Entry, transfer and Pantry · F5–F6 | Align the two add paths. Keep frequent fields first and optional details accessible. Fix suggestion ranking and focus. Preview the result and source removal. | Save a name offline. Compare exact “L” and “Liter” with longer matches. Correct a missing unit. Test removal on and off, overlapping stock, a double tap, a failed transfer and a retry. Verify amount and item identity in both places. |
| 5. Entry and Recipes · F8–F9 | Make setup choices predictable. Give local work a labeled entry and scope account prompts to the blocked operation. | Skip, revisit, change and back out of each setup step. In a fresh profile write and reopen a recipe, then try catalog search. Repeat with an account to protect discovery and Saved. |
| 6. Plan · F10 | Distinguish planning a week from adding one meal. Explain missing prerequisites in place. Support explicit custom entry from an empty picker. | Create exactly one dinner from Today and from Plan on separate runs. Test an existing plan, no plan, no recipes, permission loss, unavailable plan, Back and retry. No extra list or duplicated meal appears. |

Steps 1 and 2 can be evaluated separately. Settle the shared layout before finalizing feature screenshots. Agree on stock rules before revising the transfer form. A change to progress events, unit conversion, sync, permissions or stored records needs its own impact review. These UI proposals assume existing business behavior.

## Release checks

Apply these to the affected task in each change. Record the build, environment, expected and actual result, evidence and outstanding exceptions. Keep the [platform checks](platform-guidance.md) beside the test plan.

| Layer | What to verify |
| --- | --- |
| Unit and component | Use Jest and React Native Testing Library to exercise state precedence, amounts, localized units, theme colors, role, accessible name, value, selection, busy and disabled states. Test user interactions, failed saves and cancellation. Include a late response for a different household. |
| End to end | Extend the [Detox purchase journey](../../e2e/tests/shopping-list/shopping-list-purchase.e2e.ts) and [guide journey](../../e2e/tests/shopping-list/first-shop-guide.e2e.ts) with an isolated item, final check, undo, transfer and relaunch. Run with the guide skipped too. Add guest cases independently of the authenticated setup. Expand the [Maestro layout flow](../../e2e/maestro/flows/layout/large-text.yaml) with the rotations and interactions in F2–F3. |
| Layout and language | Cover a narrow iPhone and Android phone, a short landscape window and a wider or split window. Test gesture and button navigation where supported. Combine largest OS text with app size and density extremes, then compare defaults. Review light, dark, high contrast, motion reduced and custom colors. Inspect English, Spanish, Italian and Albanian with long names, dates, plurals and decimals. |
| Input and access | On physical devices finish the task with VoiceOver and TalkBack, then keyboard and switch access. Check order, focus after a disappearing row, modal isolation, names of repeated controls, one announcement per result, errors, target edges and alternatives to swipes. Repeat with the standard software keyboard, paste, suggestions, autofill where relevant and Back during editing. |
| Reliability | Use a local profile, signed-in owner, limited member and two clients editing a shared item. Test offline launch, interruption during a write, reconnect, rejection, restart and permission revocation. Reconcile actual local and remote results. No data loss, silent overwrite or duplicated transfer is acceptable. |
| Performance | Compare release builds on the same lower-end Android device and an iPhone with identical data. Measure cold entry to usable content, press to feedback, search to results, dropped frames during scrolling and sheet opening. Include long lists and recycled rows. Record distributions and traces for repeatable slowdowns. Agree budgets from this baseline. |

**Rollout.** Start with an internal build per journey. Have QA verify the affected states and design compare before and after captures. Review the unassisted task results with product. Expand exposure gradually using the existing release process. Pause if a task becomes inaccessible, a write targets the wrong object, data is lost or an error cannot be recovered. Revert the affected UI change independently and reconcile pending writes before retrying. Keep monitoring limited to approved data and avoid logging entered content.

**Next audit.** Run separate walkthroughs for sign-in and recovery, invitation links and sharing, editing and deleting shared items, receipt and barcode capture with permission denial, recipe creation and cooking, notifications, settings and sync conflicts. Use the same evidence categories, task prompts and release checks. These areas have no general pass from this review.

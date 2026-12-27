# Events | Character sheet for players

## Codex implementation brief

Let players check their character while reading an Event, composing a reply or responding to a roll request. Extend the existing player Events page. Preserve its character selector, event list, notifications, conversation and roll handling. This brief updates the player layout in the earlier DM Home and Events handoff. DM controls are outside this change.

The ZIP includes two reference images. Keep the event-sheet folder beside this file. The desktop shows the approved right-hand placement. The mobile image shows both drawer states. Rowan's statistics, weapons, messages and roll are example data.

## Desktop

![Event list on the left, active conversation in the center and Rowan’s character sheet on the right](event-sheet/desktop.png)

- Keep the event list visible on the left. The conversation occupies the widest column, with the composer anchored at its bottom. Open the sheet in a dedicated right column. It must never replace the event list.
- Use the sheet header chevron to collapse the right column. Give the released width to the conversation. Keep a labeled **Character sheet** control at the right edge of the conversation header so players can reopen it with one click.
- Remember the desktop open or closed preference per player across visits. Store only the preference. Let the sheet scroll independently so checking equipment leaves the conversation in place.
- When three columns crowd the conversation, switch to the drawer pattern. Preserve the desktop preference on resize.

## Mobile

![Left, collapsed HP and AC bar above the draft. Right, expanded character sheet with weapon details](event-sheet/mobile.png)

1. Open the event with a slim **Character sheet** bar immediately above the reply field. Show current and maximum HP, AC and an upward chevron. Keep any pending roll visible above it.
2. Tap the bar or swipe up to open the bottom drawer. Keep the event title and some chat visible where space permits. The drawer can cover the composer while open. Keep the bottom navigation accessible and scroll longer sheet content inside the drawer.
3. Tap the header chevron or swipe down from the handle to collapse. Return to the same message, pending request and unsent draft. Scrolling the sheet should never dismiss it accidentally.

Provide labeled buttons as alternatives to gestures. Expose expanded state to assistive technology, support keyboard operation and Escape, and restore focus to the opening control. Keep touch targets at least 44 CSS pixels tall. Test with the software keyboard open.

## Character data

Use the character participating in the selected event. Reuse the existing sheet's authorized data and calculations. Show current values after confirmed changes, including damage and healing. Keep the reference read-only and provide **Full sheet** for the existing character page. Preserve the Event state on return.

| Section | Display |
| --- | --- |
| Summary | Character name, class, level, HP, AC, movement and six ability scores |
| Weapons | Equipped weapons, applicable attack modifiers and damage labeled S/M and L |
| Saving throws | The character's five saving throw categories and current targets |
| Equipment | Worn, readied and carried items using existing inventory categories |
| When applicable | Memorized spells, remaining uses, class abilities and active effects |

Use compact expandable sections. The mockups show Weapons expanded. Omit irrelevant class sections. Never infer missing scores or show missing HP as zero. If the sheet cannot load, offer Retry and keep chat usable.

## Event behavior and privacy

- Keep the thread mounted while toggling the sheet. Scope drafts, scroll positions and pending requests to the correct campaign, character and event. Switching characters must immediately clear the previous sheet from view.
- Reading the sheet never sends a message, consumes a request or clears an action badge. Keep requested rolls in the thread. Where direct rolls from the sheet are already supported, reuse the same permissions and roll handler. Avoid a second submission path for the same request. The DM determines the outcome.
- Enforce existing character permissions server-side. Sharing an event never grants access to another participant's private sheet. Keep sheet contents out of the shared transcript and notification previews.

## Acceptance checks

- [ ] At 1366 × 768 and 1920 × 1080, toggle the right panel. The event list stays visible, the conversation resizes and the preference survives reload.
- [ ] At 320, 390 and 430 px widths, verify the collapsed bar, expanded drawer, keyboard, long equipment lists and bottom navigation without horizontal overflow.
- [ ] Type “I keep my shield up.” with an attack roll pending. Open Weapons, collapse, reopen and follow Full sheet. On return, verify the draft, chat position and pending roll. Submit the roll once and confirm one result.
- [ ] Apply damage through the existing DM workflow. Verify HP updates in both the collapsed bar and expanded sheet without reopening the Event.
- [ ] Switch characters and test a participant without sheet access. Verify that neither the previous character's data nor private drafts appear.
- [ ] Report any missing integrations and checks that could not run.

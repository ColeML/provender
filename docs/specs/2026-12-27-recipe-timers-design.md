# Recipe timers: run kitchen timers from the recipe page

A cook starts a timer by tapping a time in a recipe step, or sets one by hand. Any number run at
once, in a bar at the bottom of every signed-in page. Approved 2026-12-27.

## Decisions

- **Times are read from the step text, not marked up.** On 2026-12-27 a trial over the library
  found 358 usable times in 139 of 168 recipes. Marking them like `{amount|name}` would mean
  editing every saved recipe and changing the API.
- **A range starts at its low end.** "20–25 minutes" runs 20 minutes, and "+1 min" covers the rest.
  "45 minutes to 1 hour" is one range, and "1 hour 30 minutes" is one time.
- **Under 30 seconds or over 4 hours stays plain text**, judged on the low end. So do vague times
  ("a few minutes", "a minute").
- **Each time in a step has at most one timer.** Tapping it while it runs does nothing. Tapping it
  after it finishes starts it again.
- **The bar lists the soonest to end first**, so a finished timer stays in view when the bar scrolls.
- **"Add timer" beside Method** takes whole minutes and an optional name.
- **Timers live in the app layout and in `localStorage`, stored as an end time.** They survive a
  reload, a servings change and moving to another page. They do not reach another device.
- **When a timer ends**, its row turns gold and says Done until dismissed. A chime repeats for up to
  a minute, with vibration where the browser has it (iPhones do not). The minute starts when a page
  first notices the end, so a phone that was asleep still chimes on return.
- **The screen stays awake while a timer runs**, on any page.
- **Share pages (`/r`, `/d`) have no timers.**

## Approaches considered

- Timers inside the cook view: less code, but leaving the recipe loses them.
- Timers on the server with a push when they end: the only way to alert a locked phone. It needs a
  delayed job per timer, so it is a separate feature.
- Timers in the layout, on the device: chosen.

## Limits

- A locked phone or a switched-away app may not alert until the page is open again.
- Browsers block sound until a tap, so after a reload the chime needs one tap on the page first.
- An iPhone's silent switch may mute the chime.

## Parts

| File | Job |
| --- | --- |
| `src/lib/step-times.ts` | Splits step text into plain text and tappable times |
| `src/hooks/use-timers.ts` | The stored list: start, add a minute, remove, mark as alerted |
| `src/lib/chime.ts` | Unlocks sound on a tap, then plays the chime and vibrates |
| `src/components/timers/timer-bar.tsx` | The bar, the countdown and the alert |
| `src/components/recipes/step-timer.tsx` | A tappable time inside a step |
| `src/components/recipes/add-timer.tsx` | The by-hand form |

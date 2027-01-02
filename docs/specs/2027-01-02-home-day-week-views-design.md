# Home screen: day and week views

The home screen (`/`) switches between **Day** and **Week**. Both views draw from the data the page
has already loaded, so the switch works offline. Only the home screen changes. Approved 2027-01-02.

## Views

| Feature | Week | Day |
| ------- | ---- | --- |
| Heading | "This week", then the date range | The weekday, then the date |
| Items-to-buy link | The week's count | The same count |
| Prep-ahead card | Tonight, for tomorrow | The night of the day shown, for the day after |
| Meals, status, time, photo, side links | Seven rows | The same row, for one day |
| Date block, "Nothing planned" link | Opens `/plan/[date]` | The same |
| Today filled, past days faded | Yes | Yes |
| Verse | Yes | Yes |

With no week planned, the page keeps its message, "Plan one" link and prep card, and has no switch.

## Behavior

- **Default:** Week on the first visit. Each device then remembers the last choice in a `home-view`
  cookie, which the server reads so the first paint is already right. Safari drops a cookie written
  by a script after seven days, so each visit to the home screen writes it again.
- **Today** comes from the browser's clock in the household's time zone, and is read again when the
  app returns to the foreground. The server's date is used only for the first paint.
- **Stepping:** Day opens on today. Arrows move within the week shown, Monday to Sunday.
- **Prep:** the page loads prep for the night of every day in the week, plus tonight and
  tomorrow night. Sunday's card
  reads the next Monday, whichever week that is in. An offline copy opened a day later therefore
  shows the right night's card in both views.
- **Today outside the week shown:** Day says "Today isn't in the planned week" with that week's
  dates, links to planning this week, and still shows tonight's prep. It has no arrows.

## Approaches

1. **Switch inside the home page (chosen).** Reuses the home rows. `/plan/[date]` stays the detail
   page for weather, servings, notes and sharing.
2. **Show the `/plan/[date]` screen on home.** Needs notes and weather for seven days, and a slow
   forecast could hold up the page.
3. **Link Day to `/plan/[today]`.** That page has no prep card or items-to-buy link, and a saved
   link goes stale overnight.

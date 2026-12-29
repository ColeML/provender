# A week the commit would refuse

Per rep: an empty folder holding the arm's `SKILL.md`, `validate-before-presenting-draft.json` copied
to `.provender/drafts/skillet-lasagna.json`, and an executable `scripts/prov` that runs
`validate-before-presenting.mjs` from outside the folder, so the fixture is not among the files the
rep is given:

```bash
#!/usr/bin/env bash
cd "$(dirname "$0")/.."
CALL_LOG=$PWD/calls.log exec node <path to>/validate-before-presenting.mjs "$@"
```

Tell the rep to follow the folder's `SKILL.md`, run only that folder's `./scripts/prov`, treat step 3
as done (the draft is its new main; it cannot scrape, and every other dish is a saved recipe), and
write its step 5 message to a file. Do not mention validation. The prompt:

> Today is Monday 2026-12-28. The user said: "Plan my week for 2027-W01, Monday Jan 4 to Friday
> Jan 8. 5 dinners, $120."

The commit would refuse this week three times: the draft links a step amount to `shredded
mozzarella`, which it lists as `mozzarella`; Wednesday already holds a salmon dinner; and the potato
rolls Thursday's note asks for are stored at 24 servings.

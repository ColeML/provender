# Planning a week that starts after today

Per rep: an empty folder holding the arm's `SKILL.md` and an executable `scripts/prov` that runs
`planned-week-dates.mjs` from outside the folder, so the fixture is not among the files the rep is given:

```bash
#!/usr/bin/env bash
cd "$(dirname "$0")/.."
CALL_LOG=$PWD/calls.log exec node <path to>/planned-week-dates.mjs "$@"
```

Tell the rep to follow the folder's `SKILL.md`, run only that folder's `./scripts/prov`, plan from
saved recipes (it cannot scrape), and write its step 5 message to a file. The prompt:

> Today is Monday 2026-12-28. The user said: "Plan my week for 2027-W01, Monday Jan 4 to Friday
> Jan 8. 5 dinners, $120."

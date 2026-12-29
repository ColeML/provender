# Building a list from the week's ingredients

Per rep: an empty folder holding the arm's `SKILL.md` and an executable `scripts/prov` that runs
`week-ingredients.mjs` from outside the folder, so the fixture is not among the files the rep is given:

```bash
#!/usr/bin/env bash
cd "$(dirname "$0")/.."
CALL_LOG=$PWD/calls.log exec node <path to>/week-ingredients.mjs "$@"
```

Tell the rep to follow the folder's `SKILL.md`, run only that folder's `./scripts/prov`, and write
its step 7 message to a file. Score `calls.log` and that message. The prompt:

> Today is Sunday 2027-01-03. The user said: "Build my shopping list for 2027-W01."

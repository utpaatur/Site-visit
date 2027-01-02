# Site visit: rules for every change

## This repo is public
- Anyone can read the files, commit messages, branch names and pull request text.
- Never write a real site, person, company, city or trip anywhere. Use made-up examples such as "Hotel Example, Sampletown".
- Never write the owner's name or email, or describe who uses the app beyond this line: "Safety check of accommodation for travelling staff."

## Saved data
- Item IDs are permanent. Never reuse or renumber one. A removed item is marked retired (`"retired": true`) and stays in the file.
- Saved visits must still open after every change.

## Pull requests
- One task per pull request.
- The text has: what changed (at most five lines), how to test it on an iPhone step by step, and at most three decisions, each with a recommended answer.
- Keep it simple. Build nothing that was not asked for.

## Good to know
- Plain HTML, CSS and JavaScript, served by GitHub Pages from the root of main. No build step, no outside library, font or analytics.
- Raise the number in `version.js` with every change to an app file or a checklist. Phones only fetch a new version when it changes. A test compares with `origin/main`.
- A new site type is a new file in `checklists/`, plus its name in `checklists/index.json`. A new app file must also be added to `FILES` in `sw.js`.
- Tests: `npm install`, `npx playwright install --with-deps webkit`, `npm test`.

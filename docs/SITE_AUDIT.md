# The site audit mission

A site says one thing in its files and another once a browser has run it. The two
are both audited here, in the same report, with the same rules: **what a page
really does wrong**, not what it looks like it might.

```
node audit.js <dir> [--probe probe.json] [--json] [--report out.md]
node probe.js <url> [<url> ...] [--out probe.json]
```

## The mission to give Code Studio

The factory picks a blueprint by the words of the mission, so give it this (its
matching words are English):

> Audit the site for ui ux problems and mixed language: find every Persian line
> in an English page and every English line in a Persian page, every console
> error, and every accessibility and usability problem — a control nobody can
> name, a tap too small to hit, a colour too faint to read, a page without a
> viewport or a still page. Test the seo too: the title, the description, the
> canonical, the og card, the structured record and the heading order. Give me
> each finding with its file, its line and the numbers, and a report I can run
> again after every change.

What comes back:

| Part | What it is |
| --- | --- |
| `audit.js` | The rules, read from the files. Plain Node, no dependency, the same answer every time. |
| `probe.js` | A real Chromium: the console errors, the failed requests, the sizes a finger needs, the page wider than the screen. |
| `audit.test.js` | A page and a folder written for every rule, and the command's own exit code. |

Then, against the project it was built in:

```bash
node audit.js . --report site-audit.md
node probe.js https://aigameria.com/hub/ https://aigameria.com/coach/ --out probe.json
node audit.js . --probe probe.json --json
```

## The rules

Every finding is `{ rule, severity, where, line, message, evidence }`, ordered by
file and line, so the same rule names the same line before and after a change.

| Rule | Severity | What it says |
| --- | --- | --- |
| `language/no-lang` | error | the page does not say which language it is in |
| `language/persian-in-english` | error | a Persian sentence stands in an English page (2 words or more) |
| `language/english-in-persian` | error | an English sentence stands in a Persian page (3 words or more) |
| `language/mixed-run` | warn | one line mixes Persian and English |
| `language/persian-word` | warn | one Persian word stands in an English line |
| `language/dir` | warn | a Persian page is laid out left to right |
| `console/error` | error | the console writes an error, from the probe |
| `console/page-error` | error | a script stops with an error, from the probe |
| `console/failed-request` | error | a request answers 400 or more, so a part never arrives |
| `ui/no-viewport` | error | no viewport, so a phone lays the page out at 980px |
| `ui/viewport-width` | error | the viewport does not follow the device width |
| `ui/viewport-zoom` | warn | the page takes zoom away from the reader |
| `ui/image-alt` | error | an image has no words for a reader who cannot see it |
| `ui/control-name` | error | a button has no name at all |
| `ui/field-label` | error | a field has nothing that names it |
| `ui/field-placeholder` | warn | a field is named only by its placeholder, which goes once it is typed in |
| `ui/duplicate-id` | error | two elements share one id |
| `ui/empty-heading` | error | a heading has no words |
| `ui/heading-step` | warn | a heading level is skipped |
| `ui/tap-target` | error | a tap target is under 44 by 44 points, measured by the probe |
| `ui/overflow` | error | the page is wider than the screen, measured by the probe |
| `ui/contrast` | error under 3:1, warn under 4.5:1 | the words are too faint on their ground, with the ratio |
| `ui/small-text` | warn | the words are set under 12px |
| `ui/reduced-motion` | warn | the page moves without asking whether the reader wants it still |
| `ui/focus-visible` | warn | no ring for a control reached by the keyboard |
| `ui/focus-outline` | warn | a focused control has its ring removed and none drawn |
| `seo/no-title`, `seo/short-title`, `seo/long-title` | error / warn / warn | the title is missing, under 10 or over 60 characters |
| `seo/no-description`, `seo/description-length` | warn | the description is missing or not 50 to 160 characters |
| `seo/no-h1`, `seo/many-h1` | error | the page has no first heading, or more than one |
| `seo/no-canonical`, `seo/canonical-relative` | warn | the page names no absolute canonical address |
| `seo/og` | warn | the page has no card for a share or a search |
| `seo/twitter-card` | warn | the page names no card for X |
| `seo/noindex` | warn | the page keeps every crawler out |
| `seo/no-structured-data` | warn | the page describes no record a crawler can read |
| `seo/generic-link` | warn | a link says nothing about where it goes ("click here") |
| `ui/no-markup` | warn | the file has no element at all |

The exit code is the check: `0` when no error is left, `1` when one is, `2` when
the folder or the probe is not there. The report is the same evidence twice, the
Markdown a person reads and the JSON a check reads.

## What the audit can and cannot prove

It reads a file, so it knows a line. It measures a page, so it knows a size. It
does not judge a design: a page can pass every rule and still be confusing. It
also reads only the languages it has a rule for (Persian, Latin, and the scripts
that name themselves), and it reads colours it can resolve (a hex, an `rgb()`, or a
variable set in `:root`) — a colour built by a script is left unsaid rather than
guessed.

The probe needs its own browser once: `npm install playwright && npx playwright
install chromium`. Without it the static audit still runs, and a finding that
needs the browser is not invented.

## Code Studio against a Claude Code prompt

The same request, put to a coding model in Claude Code and to the factory with
this blueprint, is not the same measurement:

| | Claude Code, given the prompt | Code Studio, with the blueprint |
| --- | --- | --- |
| What finds the problem | The model reads the files and the screenshots and says what it sees | A rule applied to a file, and a real Chromium page: the same rules on the next run |
| Mixed language | It notices a Persian line the model happens to read | Every page and line of the folder, with the line numbered (`language/persian-in-english` at `index.html:16`) |
| Console errors | It says which errors it met, if it opened the page and watched | Every console error, page error and request over 400, on the address it happened on, once per page |
| Tap targets, contrast | It judges by eye, or measures when it takes the trouble | 44 by 44 measured on the rendered page; contrast computed from the colours with the ratio |
| SEO | It lists what it remembers to check | Every page, every rule, with its count (`title` at 9 characters) |
| After a change | The model reads again and says something else, in other words | The same findings, the same rule names, and an exit code that says whether the error is gone |
| The judgement | Better: it weighs a design, a sentence, a flow, and what a person will feel | None: no rule is a taste, and a page can pass everything and still be wrong |
| The cost | A person reads what the model says, then checks it | The command's own answer, and what it is worth is the rules' own |

So the difference is not that one is better at finding: it is that the factory's
answer can be run again and compared, and Claude Code's answer has to be believed.
Both are worth having: the model for the judgement, the command for the proof.

## The two halves, and what each is worth

`audit.js` proves what a file says: the language of a line, the tags a crawler
reads, the colour of a rule. `probe.js` proves what a page does once its scripts
have run: the errors, the sizes, the page wider than the screen. A page that
passes the files can fail the browser, and the report is only whole with both.

Nothing here judges the design. The empty state that says nothing, the button that
does nothing and the flow that asks three times for the same thing are a person's
reading, not a rule's.

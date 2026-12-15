# {{APP_NAME}}

A training log: one record per exercise as it was performed — the date, the exercise, the sets, the
reps and the weight, with the focus of the session, its minutes and notes. The summary adds the work
up: the sets, the reps, the volume in kilograms, the minutes, the sessions of the last seven days and
the busiest exercises. The Node.js standard library only — no framework, no database server, no
runtime dependencies.

## Getting started

```bash
npm start     # http://localhost:8080
npm test      # the suite (node:test, real HTTP requests)
```

`PORT` sets the listening port (default `3000`). Records are kept in `data/app.json`, written
atomically (a temporary file renamed into place), so a crash mid-write can never corrupt them.

## Features

- Log an exercise with its date, sets, reps, weight, focus (push, pull, legs, full or cardio),
  minutes and notes; `0 kg` means bodyweight.
- Filter the log by date range, exercise and focus.
- The volume of work: the sum of sets × reps × weight, in whole kilograms, plus the sets, the reps,
  the minutes and the sessions of the last seven days.
- Light and dark appearance from the system setting, with no theme switch.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness and the record count |
| GET | `/api/workouts?from=&to=&exercise=&focus=` | The log, filtered |
| POST | `/api/workouts` | Log the work (`date`, `exercise`, `sets`, `reps`, `weight`, `focus`, `minutes`, `notes`) |
| GET | `/api/workouts/:id` | One record |
| PATCH | `/api/workouts/:id` | Change a record |
| DELETE | `/api/workouts/:id` | Delete a record |
| GET | `/api/summary` | Volume, sets, reps, minutes, the last seven days and the busiest exercises |

The exercise is 2 to 60 characters, sets are 1–20, reps are 1–100, weight is 0–500 kg, minutes are
0–600, the date is `YYYY-MM-DD` (today when it is left out) and a missing record answers `404`.

## Layout

```
src/server.js        the entry point (PORT)
src/app.js           HTTP server, routing, JSON bodies, static files
src/db.js            the durable JSON store
src/errors.js        the HTTP error the routes answer with
src/routes/          health, the training log and the summary
public/              the interface (index.html, style.css, app.js)
tests/               node:test suites that make real HTTP requests
```

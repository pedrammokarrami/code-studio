# {{APP_NAME}}

A small, complete web application: one shared list of records, each with a status, notes, a due date
and tags, an overview of what is waiting, and a durable store. The Node.js standard library only —
no framework, no database server, no runtime dependencies.

## Getting started

```bash
npm start     # http://localhost:8080
npm test      # the suite (node:test, real HTTP requests)
```

`PORT` sets the listening port (default `3000`). Records are kept in `data/app.json`, written
atomically (a temporary file renamed into place), so a crash mid-write can never corrupt them.

## Features

- Add a record with a title, notes, a status (`todo`, `doing`, `done`), a due date and up to eight tags.
- Search the titles and notes, and filter by status or by tag.
- Move a record between statuses, and delete it.
- A counts line for the whole store: the total, per status, and the busiest tags.
- Light and dark appearance from the system setting, with no theme switch.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness and the record count |
| GET | `/api/items?q=&status=&tag=` | Records, filtered |
| POST | `/api/items` | Add a record (`title`, `notes`, `status`, `tags`, `due`) |
| GET | `/api/items/:id` | One record |
| PATCH | `/api/items/:id` | Change a record |
| DELETE | `/api/items/:id` | Delete a record |
| GET | `/api/overview` | Counts per status, tags in use and the newest records |

Titles are 2 to 120 characters, statuses are `todo`, `doing` or `done`, and a missing record
answers `404` instead of an empty body.

## Layout

```
src/server.js        the entry point (PORT)
src/app.js           HTTP server, routing, JSON bodies, static files
src/db.js            the durable JSON store
src/errors.js        the HTTP error the routes answer with
src/routes/          health, records and the overview
public/              the interface (index.html, style.css, app.js)
tests/               node:test suites that make real HTTP requests
```

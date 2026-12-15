# {{SITE_NAME}}

{{SITE_TAGLINE}} — {{SITE_DESCRIPTION}}

## Run it

```bash
npm start          # http://localhost:8080
```

Nothing to install: the site runs on Node.js 22 and its own standard library only.

## What is in it

- `public/index.html` — the page: hero, the grid of what the site offers, about and contact.
- `public/styles.css` — the look, in system light and dark appearance.
- `public/app.js` — the cart (kept in the browser) and the menu on a small screen.
- `src/server.js` — the static server and `GET /api/health`.
- `tests/` — the site's own tests: `node --test tests/`.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` | The site's page |
| GET | `/api/health` | `{"status":"ok"}` and the site's name |
| GET | `/styles.css` · `/app.js` | The stylesheet and the bundle |

## Put it on a domain

The `Dockerfile` pins `node:22-alpine`, copies the site and starts `src/server.js` on
`$PORT` (8080 by default), so the same folder can be published as a container.

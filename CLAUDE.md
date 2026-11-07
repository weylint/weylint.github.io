# CLAUDE.md — weylint.github.io

Helper tools for the **White Tiger** server in the game [Eco](https://play.eco).

## Project structure

No build system. Plain HTML files with inline `<script>` tags, served via GitHub Pages.

| File | Purpose |
|------|---------|
| `dinnerparty.html` | Dinner party recipe helper |
| `meteorstore.html` | Meteor store buying offers viewer (uses Chart.js) |
| `transport.html` | Transport profit calculator |
| `laws.html` | Ingame law list — Eco markup renderer, collapsible full law text |
| `law-view.html` | Single-law detail page (`?id=XXXXX`), linked from laws.html |
| `election-diff.html` | Side-by-side diff for active elections proposing law changes |
| `draft-diff.html` | Side-by-side diff for laws with an unproposed draft; hides drafts identical to their law |
| `law-compare.html` | Free-form diff of any two laws (`?a=ID&b=ID`); pairs sections by header name, exact then fuzzy |
| `law-render.js` | Shared Eco law markup renderer — `LawRender.formatEcoText()` / `.convertMarkup()` / `.sanitize()`. Escapes everything outside its own tag whitelist; load before `law-diff.js` |
| `law-diff.js` | Shared Eco law diff module — `LawDiff.preprocessEcoLines()` / `.renderSplitBlock()` / `.countChanges()` / `.isIdentical()` — used by `election-diff.html` and `draft-diff.html` |
| `law-diff.css` | Styles for the markup `law-diff.js` emits (`.sp-*` split view, `.eco-*` markup). Link it wherever `law-diff.js` is used |
| `custom-stats.html` | Overview of custom stats written/read across all laws |
| `co2.html` | Live `TotalCO2` per day by hour of day, from the server's `/datasets/get` endpoint (one request per day; hourly is the finest the endpoint returns) |
| `nav.js` | Shared left-nav sidebar injected on every page |
| `white-tiger-api.js` | Shared API module — `WhiteTigerAPI.fetchRecipes()` / `.fetchStores()` / `.fetchAllItems()` |
| `eco-render.js` | Shared rendering helpers (store name HTML, color tags) |
| `transport-algo.js` | Pure transport profit algorithm (no DOM, no API calls) |
| `star-algo.js` | Shared star XP formula — `StarAlgo.DEFAULTS` / `.getParams()` / `.buildXpTable()` — used by `star-estimate.html` and `star-debug.html` |
| `docs/api-stores.md` | API reference for the `/stores` endpoint |
| `docs/api-recipes.md` | API reference for the `/recipes` endpoint |
| `docs/api-allItems.md` | API reference for the `/allItems` endpoint |
| `docs/api-laws.md` | API reference for the `/laws` and `/laws/{id}` endpoints |
| `tests/*.html` | In-browser test pages for the corresponding `.js` module |

## APIs

### EcoPriceCalculator (economy pages)

Base URL: `https://gs1-wt.play.eco/api/v1/plugins/EcoPriceCalculator`

Include before the page's inline `<script>`:
```html
<script src="white-tiger-api.js"></script>
<script src="eco-render.js"></script>
```

### Laws (law pages)

Base URL: `https://gs1-wt.play.eco/api/v1/laws`

Used directly (no shared module). See `docs/api-laws.md`.

## Design system

All pages use the same dark GitHub-style theme.

| Role | Value |
|------|-------|
| Font | `'Consolas', 'Menlo', 'Monaco', monospace` |
| Page background | `#0d1117` |
| Card/panel background | `#161b22` |
| Elevated surface | `#21262d` |
| Border | `#30363d` |
| Hover surface | `#1c2128` |
| Body text | `#c9d1d9` |
| Secondary text | `#8b949e` |
| Accent / heading | `#58a6ff` |
| Success / positive price | `#3fb950` |
| Neutral / zero | `#6e7681` |
| Danger / error | `#f85149` |
| Danger border | `#6e3030` |

**Component patterns:**
- Cards: `background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 20px`
- Buttons: ghost style — `background: none; border: 1px solid #30363d; color: #8b949e` — hover shifts border/text to the relevant accent color
- Tables: `th` on `#0d1117`, row divider `#21262d`, hover `#1c2128`
- Accent panels (summary boxes, debug): `border-left: 3px solid <accent>; background: #0d1117`

## Conventions

- Keep JS logic inside the HTML file unless it is genuinely reusable across pages — then extract it to a shared `.js` module.
- Pure algorithms go in their own `.js` file with a matching `.test.html` in-browser test page.
- A shared `.js` module that emits HTML ships its styles in a matching `.css` file (see `law-diff.js` / `law-diff.css`) so pages using it cannot drift apart.
- Do not introduce a build tool, bundler, or npm.
- `eco-render.js` must sanitise all Eco `<color>` tags before inserting into the DOM (XSS prevention).
- Law text is player-written: render it only through `law-render.js`, and escape every other API string (store/item names included) with `EcoRender.esc` or an equivalent, attributes too.

# BreatheWise: Urban Air Quality Assistant (Challenge 6)

BreatheWise helps families and communities get through severe winter smog and urban air
pollution. It turns a few optional details (city, household, travel, schedule, home) into a short,
prioritised daily plan. The plan covers low-emission commute and errand choices, indoor air-quality
steps and family-specific precautions. Every suggestion explains why it fits you and what it is
likely to change.

**Vertical:** Urban Air Quality Assistant (PromptWars Virtual, Challenge 6).

**Live demo:** https://breathewise-air-quality-assistant.onrender.com (free hosting, so the first
load after idle can take up to a minute).

## The problem

During a smog episode, people get either a single AQI number with no guidance or generic advice
that ignores their situation. A parent who drives children to school, an older adult who walks to
the market and someone who rides a scooter to work need different advice. They also need to know
which advice rests on today's data and which is general precaution.

## What it does

| Area                 | What you get                                                                                                                                                                                                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Today's plan**     | Three top priorities plus grouped suggestions: commute and errands, timing and activity, indoor air, family and sensitivities, community. Each item shows the action, **why it fits you**, the **likely impact** (lowers exposure, cuts emissions, or both), the effort level and a lower-effort option. |
| **Air quality now**  | US AQI with category (icon + text + colour), PM2.5, PM10, NO₂ and O₃ with units, place, coordinates, local timestamp, source link and a "modelled data" caveat. A forecast-based **cleaner window** appears only when it is meaningfully better than now.                                                |
| **Assistant**        | Chat with suggested questions. Answers are grounded in your plan and the same data. Uses Google Gemini only if configured **and** you opt in; otherwise a deterministic rule-based assistant answers on your device.                                                                                     |
| **Your details**     | Every field is optional, explained, saved only in your browser (if you choose) and removable with **Clear saved details**. No account.                                                                                                                                                                   |
| **Trust and safety** | Persistent "not medical advice" notice. Emergency phrases (for example chest pain or severe breathlessness) get an emergency-services message instead of advice.                                                                                                                                         |

Every plan item carries labels that separate **Live data**, **Your details**, **Estimate**
(forecast) and **General guidance**, so measured or modelled facts are never blurred with general
advice.

## Approach and recommendation logic

The plan is built by small, pure, unit-tested rule functions in
[`src/shared/recommendations/rules.ts`](src/shared/recommendations/rules.ts). Each rule takes the
user context plus the air-quality concern level and returns one explained recommendation, or
nothing. [`plan.ts`](src/shared/recommendations/plan.ts) runs the rules, filters by the user's
indoor or outdoor focus (safety items always stay), ranks and groups them.

- **Air-quality level:** the US EPA AQI category (Good → Hazardous). With no live data the level is
  _unknown_: precautions stay visible but are phrased conditionally ("On days when local reports
  show poor air…") and labelled _General guidance_.
- **Sensitivity:** children, older adults, pregnancy, lung or heart conditions raise the priority of
  related items, and households with these needs are treated as affected from "Unhealthy for
  sensitive groups" upward.
- **Commute:** car, two-wheeler, walking/cycling, public transport, taxi or auto-rickshaw, or mostly
  at home each get specific, practical advice.
- **Schedule and constraints:** early-morning and evening trips get timing advice (winter
  inversions often trap smog then). Fixed schedules get exposure tips instead of being told to
  change times. Tight budgets get no-cost options first. Limited transit means shared trips
  instead of "take the bus".
- **Home:** purifier ownership changes the indoor advice. Wood, coal or kerosene heating adds a
  high-priority venting and carbon-monoxide safety item.
- **Proportionality:** on good-air days the plan becomes light (for example "air out your home").
  Tests check that no item makes percentage, guarantee or "eliminate exposure" claims, and that
  nothing recommends homemade filters or blocking vents.

The plan is deterministic: the same inputs always produce the same plan, which keeps it testable and
lets the assistant ground answers in exactly what the user sees.

## How it works

```
Browser (vanilla TypeScript, no framework)            Node.js server (no dependencies)
┌─────────────────────────────────────────┐            ┌──────────────────────────────────────────┐
│ Form → validated UserContext            │  /api/air- │ Validation · rate limiting · 10-min cache │
│ buildDailyPlan() (shared, pure)         │──quality──▶│ Google Geocoding · Air Quality · Weather  │
│ + Google Maps / Calendar links          │            │ · Pollen  → fallback: Open-Meteo          │
│ Rule-based assistant (shared, pure)     │  /api/map  │ Google Maps Static (proxied, key hidden)  │
│ localStorage (optional, validated)      │ /api/chat  │ Gemini (only if key set + user opted in)  │
│                                         │──(opt-in)─▶│ grounded prompt, fenced untrusted input   │
└─────────────────────────────────────────┘            └──────────────────────────────────────────┘
```

- `src/shared/`: domain types (`types.ts`), display labels (`labels.ts`), input validation
  (`validation.ts`), server-response parsers (`responseParsers.ts`), AQI categories and thresholds
  (`airQuality.ts`), the shared "no location" / "not configured" states (`airQualityStates.ts`),
  the plan builder and the rule-based assistant. Pure functions used by both browser and server.
- `src/shared/recommendations/rules/`: one file per topic (`commute`, `activity`, `indoor`,
  `family`, `community`) plus shared helpers in `core.ts`; `rules.ts` lists them in order.
- `src/shared/googleLinks.ts`: keyless Google Maps and Google Calendar deep links attached to plan
  items; `src/shared/usAqi.ts`: EPA breakpoint AQI estimation.
- `src/server/`: `app.ts` is a small router over a single route table; each endpoint lives in
  `routes/` (`airQuality`, `chat`, `map`, `static`) with shared response helpers in
  `responses.ts`. `conditions.ts` orchestrates providers (Google first, per-service fallback), and
  `providers/` has one small module per external API. A thin `node:http` adapter runs it.
- `src/client/`: `main.ts` only wires the DOM. Decisions live in testable modules: `chatLogic.ts`
  (reply source, AI fallback, history), `airQualityFlow.ts` (preflight states, ignoring stale
  responses, live-region announcements), plus views rendered with a tiny `h()` helper that only
  ever sets text (never HTML).
- `scripts/build.ts`: strips TypeScript types with Node's built-in `module.stripTypeScriptTypes`,
  walks the import graph from the client entry (and fails if browser code would import server
  code) and adds `modulepreload` hints.

## Google services (8 integrations)

| #   | Google service                                                                           | Used for                                                                                                                      | Needs                 | Without it                             |
| --- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------- |
| 1   | [Gemini API](https://ai.google.dev/gemini-api/docs)                                      | Optional AI answers, grounded in the plan and live data, with fenced untrusted input                                          | `GEMINI_API_KEY`      | Rule-based assistant on the device     |
| 2   | [Air Quality API](https://developers.google.com/maps/documentation/air-quality/overview) | Current pollutant concentrations, the official US EPA index where available, and the **local national index** (e.g. AQI (IN)) | `GOOGLE_MAPS_API_KEY` | Open-Meteo (CAMS model)                |
| 3   | [Geocoding API](https://developers.google.com/maps/documentation/geocoding/overview)     | Resolving the typed city or area to coordinates                                                                               | `GOOGLE_MAPS_API_KEY` | Open-Meteo geocoding                   |
| 4   | [Weather API](https://developers.google.com/maps/documentation/weather/overview)         | Temperature, humidity and wind; calm wind adds a "smog may linger" item                                                       | `GOOGLE_MAPS_API_KEY` | Open-Meteo weather                     |
| 5   | [Pollen API](https://developers.google.com/maps/documentation/pollen/overview)           | Today's pollen index; adds a pollen item for households with lung conditions or children                                      | `GOOGLE_MAPS_API_KEY` | Pollen row hidden                      |
| 6   | [Maps Static API](https://developers.google.com/maps/documentation/maps-static/overview) | A small map confirming which place was matched (e.g. Delhi, India vs Delhi, NY), proxied so the key stays server-side         | `GOOGLE_MAPS_API_KEY` | Map hidden                             |
| 7   | [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)           | "Plan a transit route", "Find a route" and "Find indoor play spaces" links on relevant plan items                             | Nothing (keyless)     | Always on when a location is given     |
| 8   | [Calendar event links](https://calendar.google.com/)                                     | "Add this window to Google Calendar" for the forecast cleaner-air window                                                      | Nothing (keyless)     | Always on when a cleaner window exists |

Each keyed service is independent: if one is not enabled for the key or fails, only that piece
falls back. Maps Platform APIs need a Google Cloud project with billing enabled; they include a
monthly no-charge usage allowance, and the 10-minute server cache keeps usage low. Gemini has a
free tier. The two link integrations are free and send nothing until the user clicks.

## Data sources and fallbacks

| Situation                                 | Behaviour                                                                                                                                                |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_MAPS_API_KEY` set                 | Current conditions from Google Air Quality (combined station and model data); forecast and cleaner window from Open-Meteo, compared on its own baseline. |
| No Google key, provider reachable         | Live data from [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (CAMS forecast model, CC BY 4.0). No API key needed.         |
| No location                               | "No location yet" panel; plan uses general guidance and asks for a city.                                                                                 |
| Location not found                        | Clear message and suggestion to try a nearby city.                                                                                                       |
| Provider error, timeout or malformed data | Unmistakable **Live data unavailable** panel with a retry button. **No AQI, pollutant values or source are shown.** Plan falls back to general guidance. |
| `AIR_QUALITY_PROVIDER=none`               | Same unavailable state ("not enabled on this server").                                                                                                   |
| No `GEMINI_API_KEY`                       | Assistant uses deterministic rules on the device and says so.                                                                                            |
| Gemini error or timeout                   | Server falls back to rule-based answers with a visible notice.                                                                                           |

Open-Meteo serves **modelled** data, not ground-station readings, and the UI says so. When Google
data is used outside the US, US AQI is **estimated** from current PM2.5 and PM10 with EPA
breakpoints and labelled as an estimate; Google's local index is shown alongside it.

## Privacy and safety choices

- **Data stays local by default.** Household, travel and home details are used on the device to
  build the plan. Only the city name goes to the server, which looks it up with Google Maps
  Platform (when configured) and Open-Meteo; map requests use coordinates rounded to about 1 km.
  Nothing else is sent unless AI answers are configured **and** the user ticks the consent box,
  which explains that the question and details go to Google Gemini. Google Maps and Calendar links
  send nothing until clicked.
- **No accounts, cookies, analytics or tracking**, and no browser permissions (geolocation,
  camera and microphone are disabled by `Permissions-Policy`).
- **Secrets stay server-side.** Keys are read from the environment and never reach the browser
  (`/api/config` returns feature flags only). Gemini, Air Quality, Weather and Pollen calls send
  the key in the `x-goog-api-key` header; Geocoding and Maps Static require it as a URL parameter,
  so those calls happen only on the server and the map image is proxied through `/api/map`.
- **Untrusted input:** all user text, stored preferences, provider responses and AI output are
  validated and sanitised. The DOM is built with text nodes only. AI prompts fence user details,
  history and the question as data and instruct the model to ignore instructions inside them.
  Chat history from the browser is never replayed as model turns.
- **Hardening:** strict Content-Security-Policy (no inline or third-party scripts), `nosniff`,
  `frame-ancestors 'none'`, `no-referrer`, same-origin checks and JSON-only bodies on POST, a
  16 KB body limit, per-client rate limits, timeouts on every outbound call and path-traversal-safe
  static serving from an in-memory asset map.
- **Health safety:** general information only, with no diagnosis, prescriptions or guarantees.
  Emergency phrasing triggers an emergency-services message. Advice never recommends sealing vents,
  homemade filters, ozone-generating purifiers or risky travel, and offers no-shame, lower-effort
  options.

## Assumptions and limitations

- Without a Google key, air quality is modelled (CAMS via Open-Meteo, roughly 10–40 km
  resolution), so street-level conditions can differ. Users are pointed to official local
  advisories.
- Plan logic uses US EPA categories. With a Google key the local national index is displayed too;
  without it, local indices (for example India's) may label the same air differently.
- Google integrations are tested against recorded response shapes from Google's documentation;
  they were not exercised against live Google endpoints in this repository's test suite.
- The rule-based assistant matches topics by keywords. It is predictable and safe, but less fluent
  than the optional AI mode.
- Impact is described as a direction (lowers exposure, cuts emissions) rather than numbers, on
  purpose, because the size depends on home, route and local conditions.
- Rate limiting and caching are in-memory, suitable for a single instance.

## Setup and running

Requirements: **Node.js 22.18 or newer** (24 recommended). There are **no npm dependencies**, so
there is nothing to install.

```bash
npm run build      # builds the browser app into dist/public
npm start          # serves http://localhost:8080 (loads .env if present)
npm run dev        # build + restart the server on changes
```

With Docker:

```bash
docker build -t breathewise .
docker run -p 8080:8080 breathewise
```

### Environment variables

All are optional; see [`.env.example`](.env.example). Copy it to `.env` (git-ignored) to use it.

| Variable               | Default            | Purpose                                                                                                 |
| ---------------------- | ------------------ | ------------------------------------------------------------------------------------------------------- |
| `PORT`                 | `8080`             | HTTP port.                                                                                              |
| `HOST`                 | `0.0.0.0`          | Interface to bind.                                                                                      |
| `AIR_QUALITY_PROVIDER` | `open-meteo`       | Set to `none` to disable live data (the app shows the unavailable state).                               |
| `GOOGLE_MAPS_API_KEY`  | _(empty)_          | Enables Google Air Quality, Geocoding, Weather, Pollen and Maps Static. Restrict the key to those APIs. |
| `GEMINI_API_KEY`       | _(empty)_          | Enables optional AI answers via Google Gemini. Never commit a real key.                                 |
| `GEMINI_MODEL`         | `gemini-3.8-flash` | Gemini model name; if Google retires it, the app retries once with `gemini-flash-latest`.               |
| `TRUST_PROXY`          | `false`            | Set `true` behind a trusted proxy (e.g. Cloud Run) to rate-limit by client IP.                          |

## Tests and quality checks

```bash
npm test               # unit and integration tests (node:test)
npm run test:coverage  # tests + coverage; fails below 99% lines, 93% branches, 97% functions
npm run lint           # project lint rules (scripts/lintLib.ts)
npm run typecheck      # strict TypeScript 6 check (fetched with npx)
npm run format:check   # Prettier formatting check (fetched with npx)
npm run build          # production build
npm run check          # everything above, as run in CI
```

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs lint, type-check,
formatting, coverage-gated tests and the build on every push to `main`. The suite has 230+ tests
with about 99.9% line, 95% branch and 98% function coverage; the browser start-up wiring in
`main.ts` is the only code not loaded by tests.

Tests cover the recommendation rules (missing or unavailable live data, sensitivities, commute
modes, constraints, focus filtering, proportionality and wording safety), AQI categories and the
cleaner-window finder, input validation and sanitisation, the Open-Meteo provider (success,
not-found, HTTP errors, timeouts, malformed data), the Gemini integration (key handling, prompt
fencing, blocked and failed responses), the HTTP app (security headers, CSP, caching, rate limits,
CSRF and origin checks, method handling, path traversal, compression), the Node adapter (body
limit), client storage, API parsing, form parsing, chat and air-quality flow logic, view rendering
(with a small fake DOM), and static accessibility checks on the HTML and CSS.

The project lint enforces: no HTML-string DOM APIs, no `eval`, no `any`, no `console.log` in
browser code, no focused tests, `.ts` relative imports and no committed secrets.

## Accessibility

Semantic landmarks and headings, skip links to the main content and straight to the plan, labels
and hints for every field, grouped choices in `fieldset`/`legend`, and inline error messages linked
to fields. After "Update my plan", focus moves to the plan heading so keyboard and screen-reader
users land on the result. Polite live regions announce loading, plan, form status and assistant
mode changes, and a `log` region holds the conversation. Status never relies on colour alone
(icons and text accompany every colour). Focus is always visible, touch targets are at least 44 px,
light and dark palettes were chosen for WCAG AA text contrast, and reduced-motion, high-contrast
(`prefers-contrast: more`) and forced-colours preferences are respected. Links that open a new tab
say so to screen readers.

## License

[MIT](LICENSE)

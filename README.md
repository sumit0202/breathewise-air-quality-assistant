# BreatheWise: Urban Air Quality Assistant (Challenge 6)

BreatheWise helps families and communities get through severe winter smog and urban air
pollution. It turns a few optional details (city, household, travel, schedule, home) into a short,
prioritised daily plan. The plan covers low-emission commute and errand choices, indoor air-quality
steps and family-specific precautions. Every suggestion explains why it fits you and what it is
likely to change.

**Vertical:** Urban Air Quality Assistant (PromptWars Virtual, Challenge 6).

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
│ buildDailyPlan() (shared, pure)         │──quality──▶│ Open-Meteo geocoding + air-quality API    │
│ Rule-based assistant (shared, pure)     │            │                                           │
│ localStorage (optional, validated)      │ /api/chat  │ Gemini (only if key set + user opted in)  │
│                                         │──(opt-in)─▶│ grounded prompt, fenced untrusted input   │
└─────────────────────────────────────────┘            └──────────────────────────────────────────┘
```

- `src/shared/`: types, validation, AQI categories, recommendation rules, plan builder and the
  rule-based assistant. Pure functions used by both browser and server.
- `src/server/`: a web-standard `Request → Response` handler (`app.ts`), providers
  (`providers/openMeteo.ts`, `providers/gemini.ts`), prompt building, cache, rate limiter, static
  assets and a thin `node:http` adapter.
- `src/client/`: DOM rendering via a tiny `h()` helper that only ever sets text (never HTML), the
  form, storage and API client.
- `scripts/build.ts`: strips TypeScript types with Node's built-in `module.stripTypeScriptTypes`,
  walks the import graph from the client entry (and fails if browser code would import server
  code) and adds `modulepreload` hints.

## Data sources and fallbacks

| Situation                                 | Behaviour                                                                                                                                                |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Location given, provider reachable        | Live data from [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (CAMS forecast model, CC BY 4.0). No API key needed.         |
| No location                               | "No location yet" panel; plan uses general guidance and asks for a city.                                                                                 |
| Location not found                        | Clear message and suggestion to try a nearby city.                                                                                                       |
| Provider error, timeout or malformed data | Unmistakable **Live data unavailable** panel with a retry button. **No AQI, pollutant values or source are shown.** Plan falls back to general guidance. |
| `AIR_QUALITY_PROVIDER=none`               | Same unavailable state ("not enabled on this server").                                                                                                   |
| No `GEMINI_API_KEY`                       | Assistant uses deterministic rules on the device and says so.                                                                                            |
| Gemini error or timeout                   | Server falls back to rule-based answers with a visible notice.                                                                                           |

Open-Meteo serves **modelled** data, not ground-station readings, and the UI says so. AQI values use
the US EPA scale as reported by the provider.

## Privacy and safety choices

- **Data stays local by default.** Household, travel and home details are used on the device to
  build the plan. Only the city name goes to the server and on to Open-Meteo. Nothing else is
  sent unless AI answers are configured **and** the user ticks the consent box, which explains
  that the question and details go to Google Gemini.
- **No accounts, cookies, analytics or tracking**, and no browser permissions (geolocation,
  camera and microphone are disabled by `Permissions-Policy`).
- **Secrets stay server-side.** The Gemini key is read from the environment, sent in a header and
  never exposed to the browser (`/api/config` returns feature flags only).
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

- Air quality is modelled (CAMS via Open-Meteo, roughly 10–40 km resolution), so street-level
  conditions can differ. Users are pointed to official local advisories.
- AQI categories follow the US EPA scale; local national indices (for example India's NAQI) may
  label the same air differently.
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

| Variable               | Default            | Purpose                                                                        |
| ---------------------- | ------------------ | ------------------------------------------------------------------------------ |
| `PORT`                 | `8080`             | HTTP port.                                                                     |
| `HOST`                 | `0.0.0.0`          | Interface to bind.                                                             |
| `AIR_QUALITY_PROVIDER` | `open-meteo`       | Set to `none` to disable live data (the app shows the unavailable state).      |
| `GEMINI_API_KEY`       | _(empty)_          | Enables optional AI answers via Google Gemini. Never commit a real key.        |
| `GEMINI_MODEL`         | `gemini-2.5-flash` | Gemini model name.                                                             |
| `TRUST_PROXY`          | `false`            | Set `true` behind a trusted proxy (e.g. Cloud Run) to rate-limit by client IP. |

## Tests and quality checks

```bash
npm test               # unit and integration tests (node:test)
npm run test:coverage  # same, with Node's built-in coverage report
npm run lint           # project lint rules (scripts/lintLib.ts)
npm run typecheck      # strict TypeScript check; needs a TypeScript compiler (`tsc`) on PATH
npm run build          # production build
npm run check          # lint + test + build
```

Tests cover the recommendation rules (missing or unavailable live data, sensitivities, commute
modes, constraints, focus filtering, proportionality and wording safety), AQI categories and the
cleaner-window finder, input validation and sanitisation, the Open-Meteo provider (success,
not-found, HTTP errors, timeouts, malformed data), the Gemini integration (key handling, prompt
fencing, blocked and failed responses), the HTTP app (security headers, CSP, caching, rate limits,
CSRF and origin checks, method handling, path traversal, compression), the Node adapter (body
limit), client storage, API parsing and form parsing, and static accessibility checks on the HTML
and CSS.

The project lint enforces: no HTML-string DOM APIs, no `eval`, no `any`, no `console.log` in
browser code, no focused tests, `.ts` relative imports and no committed secrets.

## Accessibility

Semantic landmarks and headings, a skip link, labels and hints for every field, grouped choices in
`fieldset`/`legend`, inline error messages linked to fields, polite live regions for loading, plan
and form status, and a `log` region for the conversation. Status never relies on colour alone
(icons and text accompany every colour). Focus is always visible, touch targets are at least 44 px,
light and dark palettes were chosen for WCAG AA text contrast, and reduced-motion and
forced-colours preferences are respected.

## License

[MIT](LICENSE)

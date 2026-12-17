# Requirements Specification — When Should I Travel? (_Milloin liikkeelle_)

**Document status:** Approved baseline  
**App Name:** **When Should I Travel?** (EN) / **Milloin liikkeelle** (FI)  
**Target domain:** `https://when-should-i-travel.ajama.io`  
**Initial geography:** Finland  
**Target scale:** Up to ~20 monthly active users (personal / invite-only group)

---

## 1. Purpose & Problem Statement

Winter driving in Nordic countries carries rapidly changing safety risks: heavy snow or sleet squalls, black ice, slush, sudden freezing after rain, active road disruptions, and very short daylight windows where darkness arrives early.

**When Should I Travel? (_Milloin liikkeelle_)** helps drivers choose the **safest departure time** for a planned car trip within the next **12–24 hours**. Given a start address, destination address, and optional **earliest start time** and **latest arrival time** in Finland, the application evaluates weather forecasts, road surface and traffic conditions, and natural lighting along the primary route at 30-minute departure intervals, recommends the best departure time (with expected arrival time), and clearly explains when and where any remaining hazards will occur along the drive.

---

## 2. Target Users & Supported Devices

- **Primary users:** Drivers in Finland planning trips up to 24 hours ahead (commutes, weekend trips, highway travel during winter or variable weather).
- **Access model:** Private, invite-only user base (≤20 MAUs) with individual accounts, Google Sign-In support, and administrator ability to **disable** any user immediately.
- **Supported devices & browsers:**
  - Modern **iPhone** (iOS Safari, installable to Home Screen as a PWA)
  - Modern **iPad** (iPadOS Safari, portrait & landscape split layout, PWA)
  - Modern **MacBook** (macOS Safari, Chrome, Firefox)

---

## 3. Functional Requirements

### 3.1 Authentication, User Onboarding & Disabling Users

- **FR-AUTH-1 (Invite-only access):** Only email addresses explicitly invited/allowlisted by the administrator can sign in or create an account. Uninvited users are rejected before a user profile is created and cannot access backend APIs.
- **FR-AUTH-2 (Google Sign-In):** Invited users can sign in with their **Google Account** (via AWS Cognito Google social IdP, requiring zero paid Google service contracts).
- **FR-AUTH-3 (Fallback direct sign-in):** Invited users without a Google account (or who prefer not to use Google) can sign in with email + password or email one-time code managed by Cognito.
- **FR-AUTH-4 (Single unified identity):** If an invited email exists in Cognito and signs in via Google, the federated identity is linked to the same user profile so saved routes and settings stay consistent.
- **FR-AUTH-5 (Disable & revoke user access):** Administrators must be able to **disable** any user (via CLI script `scripts/manage-users.ts disable <email>`). Disabling marks the user `DISABLED` in DynamoDB, disables the Cognito account (`AdminDisableUser`), triggers global sign-out (`AdminUserGlobalSignOut`) to revoke refresh tokens, and causes backend `/api/v1/*` handlers to reject even still-unexpired access tokens immediately with `403 Forbidden`. Disabled users can also be re-enabled if needed.
- **FR-AUTH-6 (Session persistence):** Sessions persist cleanly across Safari / PWA launches on iOS, iPadOS, and macOS using secure OAuth2 Authorization Code + PKCE flow with refresh tokens.

### 3.2 Trip Input, Time Bounds & Saved Favorites

- **FR-TRIP-1 (Address autocomplete):** Users enter start and destination addresses in Finland with typeahead autocomplete suggestions (abstracted behind a backend geocoding interface, initially implemented with Mapbox).
- **FR-TRIP-2 (Current location shortcut):** Optional "Use current location" button (browser Geolocation API, strictly client-triggered with user permission) for the start address.
- **FR-TRIP-3 (Planning horizon & practical time bounds):**
  - Users choose a planning horizon of **12 hours or 24 hours** (default: 24 hours, max: 24 hours).
  - Users can specify **Earliest start time** (e.g., default `07:00`) and **Latest arrival time** (e.g., default `23:00`) so impractical slots (such as 04:00 or 04:30 departures, or arrivals after 23:00) are pruned out before scoring.
  - Users can clear/widen either bound (e.g., for overnight drives). If the bounds leave zero valid departure slots for the trip duration, the UI clearly explains why and offers a one-tap reset.
- **FR-TRIP-4 (Favorite routes):** Signed-in users can save, rename, delete, and one-tap reload favorite origin–destination pairs (including a quick "Swap start/finish" action for return trips).

### 3.3 Route & Departure Slot Evaluation

- **FR-EVAL-1 (Primary route):** Evaluates the **primary (fastest) driving route** returned by the routing provider (abstracted behind a `RoutingProvider` interface, initially Mapbox Directions API).
- **FR-EVAL-2 (30-minute departure slots within bounds):** Evaluates candidate departure times every **30 minutes** within the next 12–24h that satisfy both `departureTime >= earliestStart` and `departureTime + duration <= latestArrival`.
- **FR-EVAL-3 (Spatio-temporal sampling):** Samples the route geometry into waypoints (~10–15 km spacing, clamped to 5–25 points) and computes the estimated passage timestamp $t_i$ at each waypoint for each valid candidate departure time $t_0$.
- **FR-EVAL-4 (Recommended departure & ETA):** Identifies and highlights the **safest departure time**, displays its **expected arrival time**, overall safety rating, and whether adverse road/weather conditions may add travel delay.
- **FR-EVAL-5 (Departure timeline comparison):** Displays all evaluated 30-minute departure slots in an interactive timeline/chart so users can select any alternative slot and inspect its exact route hazards.
- **FR-EVAL-6 (Missing road condition data on smaller roads & main-road substitute):**
  - Digitraffic road weather forecast sections and road weather stations primarily cover main roads (valtatiet, kantatiet, and major regional roads).
  - When the evaluated route uses smaller roads lacking Digitraffic road-condition coverage, the system computes `roadDataCoverage` and **notifies the user clearly** which portions lack road-surface telemetry.
  - Inside the route details view, when road data is incomplete, the user is offered an explicit action to **fetch a substitute route via main roads** that have road-condition coverage (calling `/api/v1/plan` with `preferMainRoads: true` so the user can compare and view full road-condition data on monitored highways).

### 3.4 Safety Drivers & Data Integration (Finland v1)

#### A. Weather Conditions — Finnish Meteorological Institute (FMI Open Data)

- **FR-WX-1:** Fetch high-resolution weather forecasts (HARMONIE / SmartMet open data) covering the route waypoints and 24-hour horizon.
- **FR-WX-2:** Evaluate precipitation intensity/type (snow, sleet, freezing rain, heavy rain), air temperature (especially the −3 °C to +2 °C freeze/thaw band), wind speed/gusts, and visibility/fog.
- **FR-WX-3:** Fetch official FMI weather and traffic-weather warnings intersecting the route in the user's selected language (EN/FI).

#### B. Road Conditions & Traffic — Fintraffic Digitraffic

- **FR-RD-1 (Road weather forecasts):** Match route waypoints to Digitraffic road weather forecast sections (0–12h road surface condition, overall driving condition class: `NORMAL`, `POOR`, `VERY_POOR`, precipitation/slipperiness warnings). Note when a slot extends past the 12h road-surface horizon.
- **FR-RD-2 (Road weather stations):** Incorporate nearest Digitraffic road weather station measurements (road surface temperature, friction/grip warnings, snow/ice/water layer) for near-term departures (0–3h).
- **FR-RD-3 (Traffic messages & disruptions):** Surface active Digitraffic traffic announcements (accidents, closures, roadworks, slipperiness alerts) intersecting the route in EN/FI.
- **FR-RD-4 (Road weather camera snapshots):** Surface nearby Digitraffic road weather camera snapshots inline when inspecting hazardous route segments (with capture timestamp and station name).

#### C. Natural Lighting — Local Astronomical Calculation

- **FR-LT-1:** Compute solar elevation angle locally for every sampled waypoint `(lat, lon)` and passage timestamp $t_i$ (zero external API calls).
- **FR-LT-2:** Classify natural lighting into:
  - **Daylight:** solar elevation $> 0^\circ$
  - **Civil twilight:** $-6^\circ < \text{elevation} \le 0^\circ$
  - **Nautical twilight:** $-12^\circ < \text{elevation} \le -6^\circ$
  - **Dark:** $\text{elevation} \le -12^\circ$ (after nautical dusk / before nautical dawn — treated as dark for driving)
- **FR-LT-3:** Surface exact lighting transitions along the drive (e.g., when nautical dusk begins).

### 3.5 Safety Scoring & User Preferences

- **FR-SCORE-1 (Composite safety score):** Each evaluated 30-minute slot receives a **0–100 Safety Score** and tier:
  - **Good / Safe** (80–100)
  - **Moderate / Use Caution** (55–79)
  - **Poor / Hazardous** (30–54)
  - **Severe / Avoid if Possible** (0–29)
- **FR-SCORE-2 (Smart defaults):** Prioritizes acute physical hazards (icy/very poor road surface, freezing rain/heavy sleet, severe FMI warnings, major incidents), followed by moderate weather and darkness ($\le -12^\circ$).
- **FR-SCORE-3 (Simple safety toggles):** Persisted toggles (`avoidDark`, `strictIceSnow`, `includeMinorDisruptions`) that re-score evaluated slots immediately on the client without redundant API calls.
- **FR-SCORE-4 (Hazard transparency):** Explicitly communicates **what** each issue is, **when** it occurs, **where** along the route it happens, and **supporting evidence** (FMI/Digitraffic/camera photo).

### 3.6 Visualization, Component Library, Localization & Tone

- **FR-UI-1 (Component library):** Built with **Mantine (`@mantine/core`, `@mantine/hooks`)** themed with the **Calcite** color palette (`#DDDCDB`, `#FD7B41`, `#EDBF9B`, `#3C4044`) and **Open Sans** typography (see [design-system.md](./design-system.md)).
- **FR-UI-2 (Interactive map):** Displays color-coded hazard segments, start/end pins, hazard markers, and clickable Fintraffic camera pins behind a thin `<RouteMap />` adapter.
- **FR-UI-3 (Bilingual UI & Playful Tone):** Full **English (`en` — _When Should I Travel?_)** and **Finnish (`fi` — _Milloin liikkeelle_)** interface with a light, playful Nordic-winter touch (a few tasteful wordplays/puns in non-critical states, never diluting urgent safety warnings).
- **FR-UI-4 (Theme):** Automatic **light/dark mode** following iOS/iPadOS/macOS system appearance (`defaultColorScheme="auto"`), with optional manual override.

---

## 4. Non-Functional Requirements

### 4.1 Cost & FinOps Guardrails

- **NFR-COST-1:** Target serverless spend **\$0–\$2/month** at ≤20 monthly active users.
- **NFR-COST-2:** Use `$0` CNAME DNS records in the existing `ajama.io` AWS account.
- **NFR-COST-3:** Enforce API Gateway HTTP API rate/burst limits, per-user daily quotas, Lambda concurrency caps, and short-TTL DynamoDB caching.
- **NFR-COST-4:** Configure AWS Budgets at **\$5/month** (configurable up to \$10/month) with SNS email alerts at 50%, 80%, and 100% actual & forecasted spend.
- **NFR-COST-5:** Stay within Mapbox free tiers by gating all API calls behind Cognito JWT authentication and caching where allowed.

### 4.2 Performance, API Versioning & Reliability

- **NFR-API-1 (Versioned API):** All backend REST endpoints are versioned under `/api/v1/*`.
- **NFR-PERF-1:** Initial page load < 2s on 4G/LTE via CloudFront CDN; warm 24-hour evaluation < 4s.
- **NFR-REL-1 (Graceful degradation):** Missing upstream feeds (e.g., Digitraffic maintenance window) degrade gracefully with clear notices rather than hard failures.

### 4.3 Security & Privacy

- **NFR-SEC-1:** HTTPS (`TLS 1.2+`) via CloudFront + ACM.
- **NFR-SEC-2:** All `/api/v1/*` routes require a valid Cognito JWT AND an active (non-disabled) user status; secrets stored in SSM Parameter Store (`SecureString`).
- **NFR-SEC-3:** Only explicitly saved favorites and preferences are stored persistently; ad-hoc searches are not logged with personal addresses.

### 4.4 Legal & Open Data Attribution

- **NFR-ATTR-1:** Visible attribution for FMI (CC BY 4.0), Fintraffic / Digitraffic (CC BY 4.0, sending `Digitraffic-User` + `Accept-Encoding: gzip`), and Mapbox/OpenStreetMap.
- **NFR-ATTR-2:** Clear advisory safety disclaimer.

### 4.5 Environments, Runtime & Developer Tooling

- **NFR-ENV-1:** Dedicated AWS account in **`eu-north-1` (Stockholm)** + `us-east-1` ACM certificate for CloudFront.
- **NFR-ENV-2:** Single environment initially (`dev` = `prod`), parameterized in **AWS CDK v2 (TypeScript 7)**.
- **NFR-ENV-3 (Runtime & Compiler):**
  - **Node.js 26** (`nodejs26.x` / `Runtime.NODEJS_26_X`) for all AWS Lambdas, local dev (`.node-version` for `fnm`), and CI/CD runners.
  - **TypeScript 7** (`typescript@^7.0.0`, native Go compiler) across all workspace packages and AWS CDK.
- **NFR-DEV-1 (Authoritative CI Fail-Fast Gates):**
  - Because committer environments cannot be trusted to have local hooks installed or configured correctly, **GitHub Actions CI authoritatively enforces all fast-fail checks** on every PR and push to `main`: **Biome** lint & format → **Gitleaks** secret scan & `pnpm audit` → **TypeScript 7** typecheck & **Knip** dead-code detection → **Vitest (`--bail=1`)** + **`cdk-nag`** → **Build & `cdk synth`** → **Playwright WebKit** smoke tests.
  - Local **Lefthook** hooks mirror Biome + Gitleaks for fast developer feedback, while CI remains the final source of truth.
  - Runtime schema validation (**Zod**) for environment variables and upstream API payloads, plus offline winter-storm mock fixtures (`USE_MOCK_PROVIDERS=true`).

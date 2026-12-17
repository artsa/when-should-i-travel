# System & AWS Serverless Architecture — When Should I Travel?

**Document status:** Draft for review  
**Primary AWS Region:** `eu-north-1` (Stockholm)  
**Global Edge / Certificate Region:** `us-east-1` (ACM certificate for CloudFront)  
**Custom Domain:** `https://when-should-i-travel.ajama.io`  
**IaC:** AWS CDK v2 (TypeScript 7 + Node.js 26)

---

## 1. High-Level Architecture

The application is a 100% serverless TypeScript 7 / Node.js 26 monorepo designed for **near-zero idle cost** at ≤20 monthly active users while keeping strict cost, throttling, and authentication guardrails in place.

```mermaid
flowchart TB
    subgraph Client["User Devices (iPhone / iPad / MacBook)"]
        SPA["React + Vite PWA<br/>(Mapbox GL JS + Open Sans + Calcite)"]
    end

    subgraph DNS["Existing AWS Account (ajama.io)"]
        R53["Route 53 Hosted Zone: ajama.io<br/>CNAME when-should-i-travel -> CloudFront<br/>CNAME _acme -> ACM Validation"]
    end

    subgraph AWS["Dedicated App AWS Account (eu-north-1 + CloudFront/ACM)"]
        CF["CloudFront Distribution<br/>(HTTPS via us-east-1 ACM)"]
        S3["S3 Static Bucket<br/>(Private OAC)"]
        COG["Amazon Cognito User Pool<br/>(Essentials/Lite, Invite-Only)"]
        PRE["Lambda: Pre Sign-Up Trigger<br/>(Invite Allowlist + Account Link)"]
        APIGW["API Gateway HTTP API<br/>(JWT Authorizer + Rate/Burst Throttle)"]

        subgraph Lambdas["Backend Lambdas (TypeScript 7 / Node.js 26)"]
            L_PLAN["plan-trip<br/>(Route + Safety Scoring Engine)"]
            L_GEO["geocode<br/>(Address Autocomplete Proxy)"]
            L_USER["user-data<br/>(Preferences & Favorite Routes)"]
        end

        DDB["DynamoDB (On-Demand)<br/>Single-Table: Invites, Users,<br/>Favorites, API Cache, Daily Quotas"]
        SSM["SSM Parameter Store<br/>(Mapbox & Google OAuth Secrets)"]
        BUD["AWS Budgets ($5–$10/mo)<br/>+ SNS Email Alerts"]
    end

    subgraph External["External Services & Open Data"]
        GOOG["Google OAuth 2.0<br/>(Free Web Client)"]
        MB["Mapbox APIs<br/>(Directions + Search/Geocoding)"]
        FMI["FMI Open Data<br/>(HARMONIE Forecast + Warnings)"]
        DIGI["Fintraffic Digitraffic<br/>(Road Weather, Stations,<br/>Traffic Messages, Cameras)"]
    end

    R53 -.-> CF
    SPA --> CF
    CF --> S3
    SPA <--> COG
    COG <--> GOOG
    COG --> PRE
    PRE --> DDB
    SPA -->|"Bearer JWT"| APIGW
    APIGW --> L_PLAN
    APIGW --> L_GEO
    APIGW --> L_USER
    L_PLAN --> DDB
    L_GEO --> DDB
    L_USER --> DDB
    L_PLAN --> SSM
    L_GEO --> SSM
    L_PLAN --> MB
    L_GEO --> MB
    L_PLAN --> FMI
    L_PLAN --> DIGI
```

---

## 2. Authentication & Invite-Only Google Sign-In (\$0/month)

### 2.1 Feasibility & Cost Analysis

Yes — invited users can sign in with their **Google Accounts** at **\$0/month** with **no paid service contracts**:

- **Amazon Cognito (Lite or Essentials tier):** Includes **10,000 free MAUs/month indefinitely** for both **direct sign-in** and **social identity providers (Google)**. (Note: this 10,000 free MAU tier applies to built-in social providers like Google, whereas enterprise SAML/OIDC federation is capped at 50 free MAUs — even 50 would cover 20 users, and Google social IdP gets the full 10,000 free.)
- **Google Cloud OAuth 2.0 Web Client:** Completely **free** via Google Cloud Console (Google Auth Platform). Requires no Google Workspace subscription, no billing account, and no service contract. Using only standard non-sensitive scopes (`openid`, `email`, `profile`) avoids Google's paid security assessment.

### 2.2 Invite-Only Flow & Account Linking

To guarantee that **only invited users** can log in (even with Google Sign-In enabled):

1. Administrator adds the invited person's email address to the `INVITE#<email>` record in DynamoDB (via a small admin CLI script in the repo, e.g., `pnpm admin:invite user@gmail.com`).
2. Self-service public sign-up is disabled on the Cognito User Pool; Cognito's Managed Login / Hosted UI exposes **Continue with Google** alongside email sign-in for invited users.
3. When a user signs in with Google for the first time, Cognito invokes the **Pre Sign-Up Lambda Trigger** _before_ creating a Cognito user:
   - Normalizes the verified email from Google (`email.toLowerCase()`).
   - Looks up `INVITE#<email>` in DynamoDB.
   - **If not invited:** Throws `AccessDenied: Invite required` — Cognito aborts creation immediately and returns an error to the UI. No user record or JWT is ever issued.
   - **If invited:** Checks if a local Cognito user with that email already exists. If so, links the Google provider to the existing local profile via `AdminLinkProviderForUser` so the user keeps a single `sub` (and their saved routes/settings). Marks the invite as accepted and allows login.

```mermaid
sequenceDiagram
    actor User
    participant SPA as React PWA
    participant Cognito as AWS Cognito
    participant Google as Google OAuth 2.0
    participant PreSignUp as Pre Sign-Up Lambda
    participant DDB as DynamoDB

    User->>SPA: Tap "Sign in with Google"
    SPA->>Cognito: OAuth2 PKCE Authorize (identity_provider=Google)
    Cognito->>Google: Redirect to Google consent
    User->>Google: Authenticate & approve (openid, email, profile)
    Google-->>Cognito: Authorization code / verified email
    Cognito->>PreSignUp: Invoke Pre Sign-Up Trigger (first sign-in)
    PreSignUp->>DDB: GetItem PK="INVITE#<email>"
    alt Not in allowlist
        DDB-->>PreSignUp: Not found
        PreSignUp-->>Cognito: Throw "Invite required"
        Cognito-->>SPA: Redirect with access denied error
    else Invited
        DDB-->>PreSignUp: Valid invite found
        PreSignUp-->>Cognito: Allow (link to local user if present)
        Cognito-->>SPA: Auth code -> exchange for JWT (ID/Access/Refresh)
    end
```

---

## 3. Clean Abstraction Layers

### 3.1 Routing & Geocoding Provider Abstraction

To ensure Mapbox can be replaced later (e.g., with Google Maps, HERE, OpenRouteService, or AWS Location Service) without touching the safety engine or frontend UI, all routing and geocoding calls go through backend TypeScript interfaces:

```typescript
export interface LatLon {
  lat: number;
  lon: number;
}

export interface GeocodeSuggestion {
  id: string;
  label: string;
  secondaryLabel?: string;
  coordinates: LatLon;
  countryCode: string; // Filtered to "FI" in v1
}

export interface RouteLeg {
  distanceMeters: number;
  durationSeconds: number;
  geometry: GeoJSON.LineString;
  summary: string;
}

export interface GeocodingProvider {
  autocomplete(query: string, lang: 'en' | 'fi', proximity?: LatLon): Promise<GeocodeSuggestion[]>;
  reverseGeocode(coords: LatLon, lang: 'en' | 'fi'): Promise<GeocodeSuggestion | null>;
}

export interface RoutingProvider {
  getPrimaryDrivingRoute(origin: LatLon, destination: LatLon): Promise<RouteLeg>;
}
```

- **v1 implementation:** `MapboxGeocodingProvider` + `MapboxRoutingProvider`, selected via a single factory (`PROVIDER=mapbox`).
- **Frontend Map Adapter:** Wrap Mapbox GL JS inside a dedicated `<RouteMap />` component accepting provider-agnostic props (`routeGeoJson`, `hazardSegments`, `cameras`, `selectedHazardId`, `theme`). Replacing the map renderer later (e.g., with MapLibre GL JS or Google Maps JS) is isolated to that single component.
- **Mapbox Token Safety:**
  - Backend Directions & Geocoding calls use a Mapbox secret/restricted server token stored in SSM Parameter Store (`SecureString`).
  - Frontend map tiles use a URL-restricted Mapbox public token locked exclusively to `https://when-should-i-travel.ajama.io/*` (and `http://localhost:*` during local development).

### 3.2 Safety Data Provider Abstraction (Nordic Extensibility)

Weather and road-condition adapters also sit behind clean interfaces (`WeatherProvider`, `RoadConditionProvider`) so Sweden (SMHI / Trafikverket) or Norway (MET Norway / Statens vegvesen) can be added cleanly in future versions:

- **v1 Weather:** `FmiWeatherProvider` — FMI Open Data WFS/SmartMet (`fmi::forecast::harmonie::surface::point::multipointcoverage` or grid/location queries + FMI CAP weather & traffic-weather warnings).
- **v1 Road & Traffic:** `DigitrafficRoadProvider` — Fintraffic Digitraffic REST API (`https://tie.digitraffic.fi/api/...`):
  - Road weather forecasts (`/weather/v1/forecast-sections` & `/forecasts`)
  - Road weather stations (`/weather/v1/stations` & `/data`)
  - Traffic messages (`/traffic-message/v1/messages`)
  - Weather cameras (`/weathercam/v1/stations` + preset image URLs `https://weathercam.digitraffic.fi/<presetId>.jpg`)
  - Always sends `Digitraffic-User: when-should-i-travel/1.0 (ajama.io)` and `Accept-Encoding: gzip`.
- **Natural Lighting:** `SolarLightingService` — pure TypeScript local calculation (e.g., `suncalc`) computing solar elevation angle $\alpha(\text{lat}, \text{lon}, t)$ at each sampled waypoint and timestamp, classifying `daylight` ($\alpha > 0^\circ$), `civil_twilight` ($-6^\circ < \alpha \le 0^\circ$), `nautical_twilight` ($-12^\circ < \alpha \le -6^\circ$), and `dark` ($\alpha \le -12^\circ$).

---

## 4. Safety Evaluation Pipeline (`plan-trip` Lambda)

1. **Validate, Active-User & Quota Check:** Verify Cognito `sub` & email from JWT; confirm user is not `DISABLED` in DynamoDB (enforcing immediate revocation even before JWT expiry); check per-user daily quota counter in DynamoDB (e.g., 60 trip plans/user/day).
2. **Fetch Route (Primary or Main-Road Substitute):** Call `RoutingProvider.getPrimaryDrivingRoute(origin, destination, { preferMainRoads })`. When `preferMainRoads: true` is requested by the user from route details, the provider requests alternative routes / highway-biased routing and selects the candidate with the strongest Digitraffic main-road coverage.
3. **Sample Route Waypoints:** Resample the polyline into $N$ ordered checkpoints spaced every ~12 km (clamped to $N \in [5, 25]$) and evaluate Digitraffic spatial coverage (`roadDataCoveragePct` and `uncoveredSegments`). If smaller roads lack Digitraffic road-condition coverage, flag `roadDataIncomplete: true` so the UI alerts the user and offers the main-road substitute option.
4. **Parallel Upstream Fetch (with DynamoDB TTL Cache):**
   - **Digitraffic forecast sections & latest forecasts** (cached 5 min in DynamoDB).
   - **Digitraffic traffic messages** (cached 3 min).
   - **Digitraffic road weather station metadata & latest readings** (cached 5 min, spatially filtered to route corridor ~15 km buffer).
   - **Digitraffic weathercam station metadata** (cached 6 hours; preset image URLs matched for segments flagged with hazards).
   - **FMI HARMONIE weather forecast** for route waypoints (cached 15 min) + **FMI active warnings** (cached 5 min).
5. **Prune & Evaluate 30-Minute Departure Slots:**
   - Generate candidate slots $t_0 \in \{ \text{now}, \text{now}+30\text{m}, \dots, \text{now}+H \}$ where $H \in \{12\text{h}, 24\text{h}\}$.
   - **Apply user time bounds (`earliestStartTime`, `latestArrivalTime`):** Filter out slots where local departure time is earlier than `earliestStartTime` (e.g., `07:00`) or estimated arrival time `t_0 + duration` exceeds `latestArrivalTime` (e.g., `23:00`). This cuts impractical middle-of-the-night evaluations and trims response size.
   - For each valid slot $t_0$ and each waypoint $i$:
     - Compute arrival time $t_i = t_0 + \text{cumulativeDuration}_i$.
     - Compute solar elevation & light state at `(lat_i, lon_i, t_i)`.
     - Interpolate FMI weather at `(lat_i, lon_i, t_i)`.
     - Match Digitraffic road weather forecast ($t_i \le \text{now} + 12\text{h}$), station observations ($t_i \le \text{now} + 3\text{h}$), and active traffic disruptions.
     - Compute segment hazard penalties adjusted by user toggles (`avoidDark`, `strictIceSnow`, `includeMinorDisruptions`).
   - Aggregate into a **0–100 slot Safety Score** and merge adjacent hazardous waypoints into contiguous **Hazard Intervals** with matched Digitraffic camera snapshots.
6. **Return Structured Plan:** Return route GeoJSON, road-data coverage metadata (`roadDataIncomplete`, `roadDataCoveragePct`, `isMainRoadSubstitute`), filtered 30-min slots, recommended optimal slot (departure + ETA), and per-slot hazard details for instant client-side inspection and toggle re-scoring.

---

## 5. Data Model (DynamoDB Single-Table Design)

Using a single **DynamoDB On-Demand** table (`WhenShouldITravelTable`) with `ttl` enabled keeps operational overhead and cost near \$0.

| Entity                      | PK                         | SK              | Attributes                                                                                                                                                                                                                                                   | TTL   |
| --------------------------- | -------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| **Invite / Access Control** | `INVITE#<email_lower>`     | `META`          | `invitedBy`, `invitedAt`, `status` (`PENDING` \| `ACCEPTED` \| `DISABLED`), `cognitoSub?`, `disabledAt?`, `disabledReason?`                                                                                                                                  | None  |
| **User Preferences**        | `USER#<sub>`               | `PREFS`         | `language` (`en` \| `fi`), `theme` (`system` \| `light` \| `dark`), `horizonHours` (`12` \| `24`), `earliestStartTime` (`"07:00"` \| `null`), `latestArrivalTime` (`"23:00"` \| `null`), `toggles` (`avoidDark`, `strictIceSnow`, `includeMinorDisruptions`) | None  |
| **Favorite Route**          | `USER#<sub>`               | `FAV#<routeId>` | `name`, `origin` (`label`, `lat`, `lon`), `destination` (`label`, `lat`, `lon`), `createdAt`, `updatedAt`                                                                                                                                                    | None  |
| **Daily Usage Quota**       | `QUOTA#<sub>#<YYYY-MM-DD>` | `PLAN` / `GEO`  | `count` (atomic increment)                                                                                                                                                                                                                                   | 48h   |
| **Upstream Feed Cache**     | `CACHE#<feedName>`         | `<key>`         | `payload` (compressed JSON), `fetchedAt`                                                                                                                                                                                                                     | 3m–6h |

---

## 6. Versioned REST API Design (API Gateway HTTP API — `/api/v1`)

Base URL: `https://when-should-i-travel.ajama.io/api/v1/*` (routed via CloudFront behavior to API Gateway HTTP API — eliminates CORS complexity and keeps everything on one origin).

All `/api/v1/*` endpoints require a valid Cognito JWT (`Authorization: Bearer <access_token>`) and an active (non-disabled) user record.

| Method & Path                                 | Lambda      | Purpose                                                                                                                                                |
| --------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/v1/geocode?q=...&lang=en\|fi`       | `geocode`   | Address autocomplete (Finland-scoped via `GeocodingProvider`)                                                                                          |
| `GET /api/v1/geocode/reverse?lat=...&lon=...` | `geocode`   | Reverse geocode for "Use current location"                                                                                                             |
| `POST /api/v1/plan`                           | `plan-trip` | Evaluate route across bounded 30-min slots (supports `earliestStartTime`, `latestArrivalTime`, `horizonHours`, and `preferMainRoads` substitute route) |
| `GET /api/v1/user/preferences`                | `user-data` | Fetch persisted safety toggles, time bounds, language, theme                                                                                           |
| `PUT /api/v1/user/preferences`                | `user-data` | Update user preferences                                                                                                                                |
| `GET /api/v1/user/favorites`                  | `user-data` | List saved favorite routes                                                                                                                             |
| `POST /api/v1/user/favorites`                 | `user-data` | Create a favorite route (max 25 per user)                                                                                                              |
| `DELETE /api/v1/user/favorites/{id}`          | `user-data` | Remove a favorite route                                                                                                                                |

---

## 7. Cross-Account Custom Domain (\$0 DNS Setup)

Because `ajama.io` is hosted in a separate AWS account, we avoid creating a second Route 53 hosted zone (\$0.50/mo) in the new account:

1. **Certificate Stack (`us-east-1`):** AWS CDK creates an **ACM Certificate** for `when-should-i-travel.ajama.io` using **DNS Validation**.
2. **One-Time DNS Step #1 (in `ajama.io` account):** Copy the ACM validation CNAME (`_xxxx.when-should-i-travel.ajama.io` → `_yyyy.acm-validations.aws.`) into the existing `ajama.io` Route 53 hosted zone. ACM automatically validates and renews the certificate thereafter for free.
3. **App Stack (`eu-north-1` + CloudFront):** CDK deploys the CloudFront distribution with alternate domain name (`CNAME`) `when-should-i-travel.ajama.io` attached to the `us-east-1` ACM certificate, outputting `dxxxxxxxxxxxx.cloudfront.net`.
4. **One-Time DNS Step #2 (in `ajama.io` account):** Add a CNAME record:
   - **Name:** `when-should-i-travel.ajama.io`
   - **Type:** `CNAME`
   - **Value:** `dxxxxxxxxxxxx.cloudfront.net`
5. **Cognito Domain:** Use the free Cognito prefix domain (`https://when-should-i-travel-auth.auth.eu-north-1.amazoncognito.com`) for OAuth redirects — avoids paying for a second custom domain/cert and is completely invisible/standard during Google Sign-In redirect.

---

## 8. AWS CDK Stack & Repository Layout

Single environment initially (`stage = "prod"` in the dedicated AWS account), cleanly parameterized via CDK context so adding a separate `dev` account/stage later is a one-line config change.

```text
when-should-i-travel/
├── docs/
│   ├── requirements.md
│   ├── architecture.md
│   └── design-system.md
├── packages/
│   ├── shared/              # Shared TypeScript types, safety scoring domain models, i18n keys
│   ├── backend/             # AWS Lambda handlers, provider adapters (Mapbox, FMI, Digitraffic), solar calc
│   ├── frontend/            # React + Vite + TypeScript PWA, Calcite tokens, Mapbox GL JS adapter
│   └── infra/               # AWS CDK v2 stacks:
│       ├── CertStack        # us-east-1: ACM certificate for when-should-i-travel.ajama.io
│       ├── AppStack         # eu-north-1: Cognito, DynamoDB, Lambdas, HTTP API, S3, CloudFront
│       └── GuardrailsStack  # eu-north-1: AWS Budgets ($5/$10), SNS alerts, CloudWatch alarms
└── scripts/
    └── invite-user.ts       # Simple admin CLI to add/revoke invited emails in DynamoDB
```

---

## 9. Cost Estimate & FinOps Guardrails (≤20 MAUs)

### 9.1 Estimated Monthly Cost

| Service                                                    | Expected Monthly Usage (20 MAUs)                | Monthly Cost                                                      |
| ---------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| **Amazon S3 + CloudFront**                                 | ~50 MB storage, < 5 GB transfer, < 50k requests | **\$0.00** (Always Free tier covers 1 TB transfer & 10M requests) |
| **Amazon Cognito (Lite/Essentials + Google IdP)**          | ≤20 MAUs                                        | **\$0.00** (10,000 free MAUs/month indefinitely)                  |
| **API Gateway HTTP API**                                   | < 10,000 requests/mo                            | **~\$0.01** (\$1.00 per million requests)                         |
| **AWS Lambda**                                             | < 15,000 invocations/mo, 256–512 MB             | **\$0.00** (Always Free tier: 1M requests + 400k GB-sec)          |
| **Amazon DynamoDB (On-Demand)**                            | < 100k reads/writes, < 50 MB                    | **~\$0.02** (well within 25 GB free storage)                      |
| **ACM Certificate & SSM Standard Parameters**              | 1 cert, 3–4 standard parameters                 | **\$0.00**                                                        |
| **CloudWatch Logs (7-day retention)**                      | < 100 MB/mo                                     | **\$0.00** (5 GB free ingestion)                                  |
| **Route 53 DNS (CNAME in `ajama.io` account)**             | 2 CNAME records in existing zone                | **\$0.00** incremental                                            |
| **External APIs (FMI, Digitraffic, Mapbox, Google OAuth)** | Open Data + Free Tiers                          | **\$0.00**                                                        |
| **Estimated Total**                                        |                                                 | **\$0.00 – \$0.10 / month**                                       |

### 9.2 Layered Cost & Abuse Protection

1. **Authentication Gate:** Every `/api/*` call requires a valid Cognito JWT; uninvited users cannot obtain a token.
2. **API Gateway Throttling:** Default stage throttle set conservatively (e.g., **5 req/sec steady rate, 10 burst**).
3. **Per-User Daily Quotas:** Lambda enforces soft/hard DynamoDB caps (e.g., max **60 trip plans/day** and **200 geocode queries/day** per user).
4. **Lambda Concurrency & Timeout Caps:** Low reserved concurrency (e.g., `reservedConcurrentExecutions: 5` per function, or account-level cap depending on new-account unreserved quota) and short timeouts (`10s` for `plan-trip`, `5s` for `geocode`/`user-data`).
5. **CloudWatch Log Retention:** Strictly capped at **7 days** (prevents silent log storage accumulation).
6. **AWS Budgets:** Monthly cost budget configured via CDK (`CfnBudget`) at **\$5/month** (adjustable via CDK parameter, e.g., \$5–\$10) with SNS email notifications at **50% (\$2.50), 80% (\$4.00), and 100% (\$5.00)** for both **Actual** and **Forecasted** spend.
7. **Mapbox Spend Safety:** Mapbox public token restricted by HTTP Referer (`https://when-should-i-travel.ajama.io/*`) and server-side Directions/Geocoding gated behind Cognito + per-user daily quotas.

---

## 10. Runtime, Developer Tooling & CI/CD

| Concern                             | Tool / Standard                                                 | Rationale                                                                                                                                                                                                                                       |
| ----------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Runtime (Local, CI & Lambda)**    | **Node.js 26** (`nodejs26.x` / `Runtime.NODEJS_26_X`)           | Pinned via `.node-version` (`26`) for `fnm` locally and `actions/setup-node` in CI; GA on AWS Lambda (Amazon Linux 2023, supported through Apr 2029); native TypeScript execution runs CDK apps directly (`node bin/app.ts`) without `ts-node`. |
| **Type Checking**                   | **TypeScript 7** (`typescript@^7.0.0`)                          | Native Go compiler (~10× faster type-checking); `erasableSyntaxOnly: true` ensures full compatibility with Node 26 native TS execution and AWS CDK.                                                                                             |
| **Package Manager**                 | **pnpm** workspaces (`pnpm-workspace.yaml`)                     | Fast content-addressable store, strict dependency isolation, native workspace filtering.                                                                                                                                                        |
| **Linting & Formatting**            | **Biome 2.6** (`biome.json`)                                    | Single Rust binary for lint, format, import organization, and type-aware checks that do not depend on legacy JS TypeScript compiler APIs.                                                                                                       |
| **Dead-Code Detection**             | **Knip 6** (`knip.json`)                                        | Detects unused files, exports, types, and workspace dependencies across all packages.                                                                                                                                                           |
| **Runtime Validation & Mocks**      | **Zod** + `.env.example` + offline fixture mode                 | Validates environment variables and external API payloads (FMI/Digitraffic/Mapbox) at runtime; supports deterministic local winter-storm fixtures (`USE_MOCK_PROVIDERS=true`) without live APIs.                                                |
| **Unit, Component & Infra Testing** | **Vitest 4** (`vitest.config.ts`) + **`cdk-nag`**               | Fastest ESM-native test runner covering shared/backend/infra (with `cdk-nag` AWS Solutions security checks) and frontend tests (`happy-dom`) with `v8` coverage.                                                                                |
| **Safari / WebKit E2E Testing**     | **Playwright WebKit** (`playwright.config.ts`)                  | Smoke-tests real WebKit rendering across **Desktop Safari (MacBook)**, **iPad**, and **iPhone** viewports against mock-mode builds.                                                                                                             |
| **Git Hooks & Secret Scanning**     | **Lefthook** (`lefthook.yml`) + **Gitleaks** (`.gitleaks.toml`) | Fast `pre-commit` Biome auto-format/lint + staged secret scan and `pre-push` strict Biome + secret verification before code leaves the machine.                                                                                                 |
| **CI/CD & Dependency Hygiene**      | **GitHub Actions** (`ci.yml`, `deploy.yml`) + **Dependabot**    | Fast-fail pipeline (Biome & Gitleaks/`pnpm audit` → TS 7 & Knip → Vitest/`cdk-nag` & Build/`cdk synth` → Playwright WebKit), keyless AWS OIDC deploy, and weekly grouped Dependabot PRs.                                                        |
| **Editor Consistency**              | `.vscode/settings.json` & `extensions.json`                     | Enforces Biome format-on-save and workspace TypeScript 7 SDK out of the box.                                                                                                                                                                    |

See [setup-aws-github.md](./setup-aws-github.md) for the one-time AWS CDK bootstrap, GitHub OIDC role, Google OAuth, and `$0` cross-account DNS setup runbook.

# When Should I Travel? — _Milloin liikkeelle_

A Nordic winter-aware trip safety planner that recommends the **safest departure time** for a car drive in Finland over the next **12–24 hours**, combining:

- **Weather forecasts & warnings** from the Finnish Meteorological Institute (**FMI Open Data**)
- **Road weather forecasts, road weather stations, traffic disruptions & inline road cameras** from **Fintraffic Digitraffic** (with automatic notification and a **substitute main-road route** option when smaller roads lack road-condition telemetry)
- **Natural lighting** calculated locally from solar elevation (treating conditions after **nautical dusk**, $-12^\circ$, as dark)
- **Practical departure windows** — set **earliest start time** (e.g., `07:00`) and **latest arrival time** (e.g., `23:00`) so impractical middle-of-the-night slots are skipped automatically

Built for modern **iPhone, iPad, and MacBook** (PWA-ready, bilingual **English / Finnish**, **Mantine 9** themed with the **Calcite** palette & **Open Sans**, automatic Light/Dark mode), deployed serverlessly on **AWS (`eu-north-1`)** at `https://when-should-i-travel.ajama.io` for **~\$0–\$1/month**.

---

## Repository Structure

```text
when-should-i-travel/
├── docs/                        # Requirements, architecture, design system & setup runbook
├── packages/
│   ├── shared/                  # Shared TS 7 types, Zod schemas, solar calc, safety scoring, EN/FI i18n
│   ├── backend/                 # Node 26 AWS Lambda handlers (/api/v1/*), Mapbox/FMI/Digitraffic & mock adapters
│   ├── frontend/                # React 19 + Vite + Mantine 9 PWA (Calcite theme, Mapbox GL JS adapter)
│   └── infra/                   # AWS CDK v2 (TS 7 + Node 26): CertStack, AppStack, GuardrailsStack + cdk-nag
├── e2e/                         # Playwright WebKit smoke tests (MacBook Safari, iPad, iPhone)
└── scripts/
    └── manage-users.ts          # Admin CLI to invite, disable, enable, and list users
```

---

## Local Development Setup

### Prerequisites

- **[fnm](https://github.com/Schniz/fnm)** (reads `.node-version` → **Node.js 26**)
- **pnpm** (`corepack enable`)
- Optional (recommended for local hooks): **[gitleaks](https://github.com/gitleaks/gitleaks)** (`brew install gitleaks`)

### 1. Install Node 26 & Dependencies

```bash
fnm install 26
fnm use
corepack enable
pnpm install          # Automatically installs Lefthook git hooks
cp .env.example .env.local
```

### 2. Run Locally in Offline Winter-Storm Mock Mode (No API Keys Needed)

By default, `.env.example` enables `VITE_USE_MOCK_DATA=true` and `USE_MOCK_PROVIDERS=true` with realistic Finnish winter scenarios (e.g., Helsinki → Tampere sleet & icy road evening, Helsinki → Jyväskylä clear morning window, small-road missing telemetry + main-road substitute):

```bash
pnpm --filter @when-should-i-travel/frontend run dev
```

Open the local Vite URL in Safari, Chrome, or Firefox. To test against live Mapbox/FMI/Digitraffic APIs locally, set `VITE_USE_MOCK_DATA=false` and `VITE_MAPBOX_PUBLIC_TOKEN` in `.env.local` and run the local backend dev server:

```bash
pnpm --filter @when-should-i-travel/backend run dev
```

### 3. Quality, Security & Test Commands

All fast-fail checks run both locally and authoritatively in GitHub Actions CI (`.github/workflows/ci.yml`):

```bash
pnpm run lint          # Biome lint + format + import sorting check
pnpm run lint:fix      # Auto-fix formatting & safe lint issues
pnpm run typecheck     # TypeScript 7 native type-checking across all workspaces
pnpm run deadcode      # Knip unused files, exports, types & dependency check
pnpm run test          # Vitest unit, component & CDK/cdk-nag infra tests
pnpm run test:e2e      # Playwright WebKit smoke tests (Desktop Safari, iPad, iPhone)
pnpm run validate      # Run full fast-fail validation suite
```

---

## Deploying to AWS (`eu-north-1` + `us-east-1` ACM)

Full step-by-step instructions (including OIDC IAM trust policy, free Google OAuth 2.0 client, and `$0` cross-account CNAME records in `ajama.io`) live in [docs/setup-aws-github.md](docs/setup-aws-github.md).

### Quick Deployment Overview

1. **One-time CDK bootstrap** in your dedicated AWS account:

   ```bash
   npx aws-cdk bootstrap aws://<ACCOUNT_ID>/eu-north-1
   npx aws-cdk bootstrap aws://<ACCOUNT_ID>/us-east-1
   ```
2. **Store secrets in SSM Parameter Store (`eu-north-1`, `SecureString`):**
   - `/when-should-i-travel/mapbox-secret-token`
   - `/when-should-i-travel/google-oauth-client-id`
   - `/when-should-i-travel/google-oauth-client-secret`
3. **Deploy Certificate Stack (`us-east-1`) & add ACM validation CNAME in `ajama.io` account:**

   ```bash
   pnpm --filter @when-should-i-travel/infra run deploy:cert
   ```
4. **Build & deploy Application + Cost Guardrails Stacks (`eu-north-1`):**

   ```bash
   pnpm run build
   pnpm run cdk:deploy
   ```

   Then add the CloudFront CNAME record (`when-should-i-travel.ajama.io` → `<distribution>.cloudfront.net`) in your `ajama.io` Route 53 zone.
5. **Automated CI/CD:** Set GitHub repository variable `AWS_DEPLOY_ROLE_ARN` (OIDC role) and push to `main`. `.github/workflows/deploy.yml` runs the full fast-fail CI suite before deploying.

### Managing Invited & Disabled Users

```bash
# Invite a user (allows Google Sign-In or direct Cognito sign-in)
pnpm run admin:users invite friend@gmail.com

# Immediately disable a user (marks DISABLED in DynamoDB, disables Cognito user & revokes tokens)
pnpm run admin:users disable friend@gmail.com --reason "No longer needed"

# Re-enable a disabled user
pnpm run admin:users enable friend@gmail.com

# List invited / active / disabled users
pnpm run admin:users list
```

---

## Documentation

1. [**Requirements Specification**](docs/requirements.md) — Functional requirements, Finnish data sources, earliest/latest bounds, small-road fallback, user disabling, and non-functional/cost guardrails.
2. [**System & AWS Serverless Architecture**](docs/architecture.md) — Serverless AWS topology, invite-only Google Sign-In (\$0/mo), provider-agnostic routing/geocoding interfaces, `/api/v1` API, DynamoDB single-table model, `$0` DNS setup, and FinOps guardrails.
3. [**Visual Design System & UX**](docs/design-system.md) — **Mantine 9**, **Calcite** palette (`#DDDCDB`, `#FD7B41`, `#EDBF9B`, `#3C4044`), **Open Sans**, playful Nordic voice & tone, and responsive iPhone/iPad/MacBook layouts.
4. [**One-Time AWS, GitHub & Local Dev Setup**](docs/setup-aws-github.md) — CDK bootstrap, keyless GitHub OIDC deploy role, free Google OAuth 2.0 client, `$0` DNS CNAMEs, and branch protection.

---

## Open Data & Attribution

- Weather data & warnings: **Finnish Meteorological Institute (FMI)** — CC BY 4.0
- Road weather, traffic messages & camera imagery: **Fintraffic / Digitraffic** (`tie.digitraffic.fi`) — CC BY 4.0
- Maps, routing & geocoding (v1): **Mapbox** / OpenStreetMap (abstracted behind swappable provider interfaces)

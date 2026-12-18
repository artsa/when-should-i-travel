# One-Time AWS, GitHub & Local Dev Setup Runbook

This guide covers the one-time setup required for the dedicated AWS account, cross-account `$0` DNS in `ajama.io`, free Google Sign-In OAuth client, GitHub Actions OIDC deployment, and local developer tools.

---

## 1. Local Machine Setup (macOS / Linux)

1. **Node.js 26 via `fnm`:**

   ```bash
   fnm install 26
   fnm use
   node -v # v26.x.x
   ```
2. **pnpm & Lefthook git hooks:**

   ```bash
   corepack enable
   pnpm install # Automatically runs `lefthook install` via `prepare`
   ```
3. **Gitleaks (local secret scanning in pre-commit/pre-push hooks):**

   ```bash
   brew install gitleaks
   ```
4. **Local environment file:**

   ```bash
   cp .env.example .env.local
   ```

   With `USE_MOCK_PROVIDERS=true` and `VITE_USE_MOCK_DATA=true`, you can run and test realistic Finnish winter-storm scenarios offline without API keys or live weather.

---

## 2. Dedicated AWS Account Setup (`eu-north-1` & `us-east-1`)

1. **Bootstrap AWS CDK in both required regions** (run once with an admin profile for the new account):

   ```bash
   npx aws-cdk bootstrap aws://<ACCOUNT_ID>/eu-north-1
   npx aws-cdk bootstrap aws://<ACCOUNT_ID>/us-east-1
   ```

   > `us-east-1` is required solely for CloudFront's ACM TLS certificate (`CertStack`). All application resources live in `eu-north-1` (Stockholm).

2. **Create Keyless GitHub OIDC Identity Provider & Deploy Role:**
   - In IAM → **Identity providers**, add OpenID Connect provider:
     - **Provider URL:** `https://token.actions.githubusercontent.com`
     - **Audience:** `sts.amazonaws.com`
   - Create an IAM Role (e.g., `github-actions-when-should-i-travel-deploy`) with trust policy restricted strictly to this repository's `main` branch (`repo:artsa/when-should-i-travel:ref:refs/heads/main`) and `production` environment (`repo:artsa/when-should-i-travel:environment:production`).
   - Grant the role permission to assume CDK bootstrap roles (`arn:aws:iam::<ACCOUNT_ID>:role/cdk-hnb659fds-*`).
   - Copy the role ARN (`arn:aws:iam::<ACCOUNT_ID>:role/github-actions-when-should-i-travel-deploy`).

3. **Store Secrets in SSM Parameter Store (`eu-north-1`, `SecureString` — \$0/mo):**
   - `/when-should-i-travel/mapbox-secret-token` — Your Mapbox **Default public token (`pk.*`)** works here directly with **no credit card required** (Directions v5 & Geocoding v6 use `pk.*` tokens, not `sk.*` tokens). You only need a second `pk.*` token if you later add browser URL restrictions to your frontend token, because Lambda server-to-server requests do not send a `Referer` header and would get `403` against a URL-restricted token.
   - `/when-should-i-travel/google-oauth-client-id` — Google OAuth 2.0 Web Client ID
   - `/when-should-i-travel/google-oauth-client-secret` — Google OAuth 2.0 Web Client Secret

---

## 3. Free Google OAuth 2.0 Client (No Paid Contract)

1. Open [Google Cloud Console → Google Auth Platform](https://console.cloud.google.com/auth/overview) under a free personal Google account (no billing account or Google Workspace needed).
2. Configure **Branding / Consent Screen**:
   - **App name:** `When Should I Travel?`
   - **Authorized domain:** `ajama.io` (and `amazoncognito.com`)
   - **Scopes:** Non-sensitive only — `openid`, `email`, `profile` (avoids paid Google security verification).
3. Create **OAuth 2.0 Client ID → Web application**:
   - **Authorized JavaScript origins:** `https://when-should-i-travel.ajama.io`
   - **Authorized redirect URI:** `https://when-should-i-travel-auth.auth.eu-north-1.amazoncognito.com/oauth2/idpresponse`
4. Store the Client ID & Client Secret in SSM Parameter Store (Step 2.3).

---

## 4. Cross-Account `$0` Custom Domain DNS (`ajama.io` AWS Account)

No Route 53 hosted zone is created in the new account (saving \$0.50/month). Instead, add two CNAME records in the existing `ajama.io` hosted zone:

1. **ACM DNS Validation CNAME** (output by deploying `CertStack` in `us-east-1`):
   - `_<hash>.when-should-i-travel.ajama.io` → `_<hash>.acm-validations.aws.`
2. **CloudFront Target CNAME** (output by deploying `AppStack` in `eu-north-1`):
   - `when-should-i-travel.ajama.io` → `dxxxxxxxxxxxx.cloudfront.net`

---

## 5. GitHub Repository Settings

1. **Repository Variables** (`Settings → Secrets and variables → Actions → Variables`):
   - `AWS_DEPLOY_ROLE_ARN`: `arn:aws:iam::<ACCOUNT_ID>:role/github-actions-when-should-i-travel-deploy`
   - `AWS_REGION`: `eu-north-1`
2. **Environment** (`Settings → Environments`):
   - Create environment `production` (optionally require manual reviewer approval before `CD — Deploy to AWS` runs).
3. **Branch Protection / Ruleset for `main`:**
   - Require pull request before merging (optional for solo dev, recommended once live).
   - Require status checks to pass before merging:
     - `Lint & Format (Biome)`
     - `Secrets (Gitleaks) & Audit`
     - `Typecheck (TS 7) & Dead Code (Knip)`
     - `Test (Vitest + cdk-nag)`
     - `Build & CDK Synth`
   - Enable GitHub **Secret Scanning** & **Push Protection** (free for public repos; Dependabot alerts enabled via `.github/dependabot.yml`).

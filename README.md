# CodeSage AI

CodeSage AI is a full-stack workspace for analyzing repositories, asking codebase questions, exploring APIs and database schemas, generating engineering artifacts, and managing a team. The web app is Next.js + TypeScript. The API is an ASP.NET Core modular monolith with JWT authentication and EF Core backed exclusively by PostgreSQL.

## Run locally

Terminal 1:

```powershell
npm install
npm run dev
```

Terminal 2:

```powershell
dotnet restore backend/CodeSage.Api/CodeSage.Api.csproj --source https://api.nuget.org/v3/index.json
$env:ASPNETCORE_ENVIRONMENT='Development'
dotnet run --project backend/CodeSage.Api --urls http://localhost:5200
```

The API seeds a development workspace on first launch. Use **Continue with demo workspace** on the sign-in screen. The demo-token endpoint is disabled outside Development. Local repository uploads and persistent ASP.NET Data Protection keys are stored in `backend/CodeSage.Api/data/`; PostgreSQL is the application database.

Set `NEXT_PUBLIC_API_URL` if the API is hosted elsewhere (default `http://localhost:5200/api`). The backend reads local values from the ignored `backend/CodeSage.Api/.env`; copy `stripe-env.example` to `.env` in that folder and set `ConnectionStrings__Postgres` to your PostgreSQL host, database, user, and password. In Development, EF migrations apply on API startup. In production, run `dotnet ef database update` as a deployment step before starting the API. Schema changes are tracked under `backend/CodeSage.Api/Migrations`; create later migrations with `dotnet ef migrations add <Name>` from `backend/CodeSage.Api`. Choose `AI__Provider=OpenAI` with `AI__OpenAIKey`, or `AI__Provider=Anthropic` with `AI__AnthropicKey`; without a provider key, AI requests use a local retrieval-based fallback. Set a strong `Jwt__SigningKey` before deployment and serve behind HTTPS.

### Google and GitHub sign-in

Social authentication is optional and uses OAuth apps owned by your team. Put their credentials only in the ignored API `.env` file (`Google__ClientId`, `Google__ClientSecret`, `GitHub__ClientId`, and `GitHub__ClientSecret`); set `Frontend__Origin` to the frontend origin. Configure these exact callback URLs in the provider consoles:

- Google authorized redirect URI: `http://localhost:5200/signin-google`
- GitHub OAuth callback URL: `http://localhost:5200/signin-github`

For production, use the public HTTPS API URLs as callbacks and set `Frontend__Origin` to the production frontend origin. GitHub OAuth requests `read:user`, `user:email`, and `repo` scopes so users can list private repositories and clone selected repositories for analysis. The GitHub access token is encrypted with ASP.NET Data Protection before being stored in PostgreSQL; keep the ignored `data/protection-keys` directory persistent and shared across API instances. A connected account can be added from the repository setup dialog, which then loads a searchable repository list. The short-lived GitHub linking ticket is stored as a hash and atomically consumed from PostgreSQL.

Copy `.env.example` to `.env.local` to change the frontend API URL. In Development, the API generates an ephemeral JWT signing key when none is configured; existing local tokens are invalidated when the API restarts. Outside Development, configure a unique `Jwt__SigningKey` of at least 32 characters through the environment or a secret manager. Never store production signing keys or database passwords in `appsettings.json`.

## Stripe billing

Billing uses Stripe-hosted Checkout for subscriptions, the Stripe Customer Portal for self-service changes, and a signed webhook to synchronize subscription status to the user account. The backend never handles or stores card details. Use test mode until you have verified checkout, cancellation, and webhook updates.

1. In Stripe, create recurring prices for the Pro and Team plans. Copy each `price_...` ID into the API host's environment as `Stripe__PriceIds__Pro` and `Stripe__PriceIds__Team`. See `backend/CodeSage.Api/stripe-env.example` for the variable names.
2. Configure the API environment with `Stripe__SecretKey=sk_test_...` and `Stripe__WebhookSecret=whsec_...`. Do not put these secrets in frontend variables or commit them.
3. In Stripe's Customer Portal settings, enable the subscription and payment-method actions your customers may use.
4. For local development, install the Stripe CLI and run `stripe listen --forward-to http://localhost:5200/api/billing/webhook`; use the printed `whsec_...` as `Stripe__WebhookSecret`. Register these webhook events for a deployed API: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`.
5. Set `Stripe__ReturnBaseUrl` to the frontend origin for the environment. Optional overrides are `Stripe__SuccessUrl`, `Stripe__CancelUrl`, and `Stripe__PortalReturnUrl`.
6. Restart the API after changing environment variables. The billing page enables checkout only for plans with a configured Price ID; enterprise/custom plans remain contact-sales plans.

Example PowerShell variables for the API terminal (replace all values with your Stripe test-mode values):

```powershell
$env:Stripe__SecretKey = 'sk_test_...'
$env:Stripe__WebhookSecret = 'whsec_...'
$env:Stripe__PriceIds__Pro = 'price_...'
$env:Stripe__PriceIds__Team = 'price_...'
$env:Stripe__ReturnBaseUrl = 'http://localhost:3000'
dotnet run --project backend/CodeSage.Api --urls http://localhost:5200
```

## Verification

```powershell
npx tsc --noEmit --pretty false
dotnet build backend/CodeSage.Api/CodeSage.Api.csproj
.\scripts\qa-smoke.ps1 -BaseUrl http://localhost:5200
```

The smoke script requires the API to be running in Development because it uses the demo sign-in endpoint. It creates a reusable local-only fixture account on first run and creates/removes temporary repositories while checking stale clone cleanup, upload, analysis, chat, artifacts, deletion cleanup, rate limiting, and validation flows. There are currently no unit-test projects or code-coverage reports.

## Routes

- `/` — public product landing page
- `/dashboard` — product workspace
- `/login`, `/signup`, `/forgot-password`, `/auth/callback` — authentication

## Architecture

The API is organized as a modular monolith. Minimal API endpoints coordinate persistence through EF Core, source indexing through `CodebaseAnalyzer`, and model requests through `AiService`. Domain entities are persisted through `AppDbContext`. JWT claims scope repository, chat, artifact, team, and settings queries to the signed-in owner. Analysis currently runs synchronously in the API process; production deployments should move long-running jobs to a durable queue and use managed secrets and external object storage.

```text
src/app/                 Next.js routes and dashboard
src/components/          Reusable product, auth, and explorer UI
src/lib/api.ts           Typed API client and session helpers
backend/CodeSage.Api/    ASP.NET Core API, application, domain, infrastructure
```

## Integration status

Repository HTTPS clone and ZIP upload, analysis, chat, API/schema exploration, generated artifacts, pull-request diff review, team invitations, plan listing, and profile settings call the API. Stripe Checkout and portal flows are implemented; payment processing is disabled until API-host Stripe keys, webhook secret, and recurring price IDs are configured. Google/GitHub OAuth and authenticated GitHub repository browsing are implemented; provider credentials and callback setup are required to enable them. GitLab account linking and password-reset email delivery are not implemented. PostgreSQL is the only application database provider.

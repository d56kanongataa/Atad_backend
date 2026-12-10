# Kafa backend: Phase 2A MVP scaffold

Tri-modal dispatch engine and Open API Gateway for Philippine transport
cooperatives (TSCs). TypeScript on Node 22, Fastify, Prisma 7 + PostgreSQL,
hexagonal (ports and adapters) modular monolith.

**Status:** MVP scaffold. Every external system (Grab, Lalamove, ATAD, LTFRB,
OCR/vision) is a mock adapter: no real partner calls are made. The app runs on
in-memory repositories; the Prisma schema and first migration exist and apply
cleanly to Postgres 16, but Prisma-backed repositories are not written yet.

## Layout

```
src/
  domain/              Pure logic. No framework, DB or vendor imports.
    models.ts            Vehicle, Trip, Driver, Cooperative, MenuItem, MenuDraft, OrderDraft ...
    dispatch/            Tri-modal state machine + trip lifecycle
    fare/                PUV (fixed table), ride-hailing (dynamic), delivery fares
    order/extract.ts     Deterministic free-text extraction (English + Taglish)
    order/match.ts       Match to the APPROVED menu only; ask instead of guessing
    menu/review.ts       Decides how much human review a draft needs
    compliance/kyc.ts    KYC input checks + go-Live gate
    sutri/metrics.ts     SUTRI+ aggregates with small-count suppression
  ports/               Interfaces the core needs from the outside world
    fulfillment.ts       FulfillmentAdapter
    menu-agent.ts        MenuAgent (OCR/vision digitizer)
    ltfrb.ts             LtfrbVerifier + webhook signature contract
    repositories.ts      Persistence ports
  adapters/            Implementations of the ports (all mocks in the MVP)
    fulfillment/         InternalFleetAdapter, GrabAdapter, LalamoveAdapter, AtadAdapter
    ltfrb/               MockLtfrbVerifier (calls our signed webhook)
    menu-agent/          MockVisionMenuAgent
    persistence/         In-memory repositories
  application/         Use cases wiring domain + ports
  http/                Fastify routes, JWT auth, role checks
  app.ts               Composition root: the only file that picks adapters
prisma/                schema.prisma + migrations
openapi/openapi.yaml   OpenAPI 3.0.3 contract (passes Redocly lint)
test/                  node:test suites
```

## Key rules as implemented

- **Mode switching** (`domain/dispatch/state-machine.ts`): target mode must be
  enabled by the TSC; driver must be Live; no active trip; leaving PUV needs an
  empty vehicle; entering DELIVERY needs an empty vehicle **and** off the PUV route.
- **Trip lifecycle** is the same for every mode and frontend:
  REQUESTED → ASSIGNED → STARTED → COMPLETED, or CANCELLED before starting.
- **Free-text orders** (`POST /v1/orders/free-text`) return one of
  `matched` (an order draft that still needs `POST /v1/orders/{id}/confirm`),
  `needs_clarification` (with a question and options), or
  `needs_menu_preparation` (a preparation task is created). Exact name/alias
  matches only; partial matches become "which one did you mean?". Prices and
  allergens come only from the approved menu. Allergy mentions are passed to the
  merchant verbatim and never confirmed by the system. No OCR in this path.
- **Menu pipeline**: upload (image or public https URL) → background job →
  `MenuDraft` (status `draft`, per-field confidence, `requiresHumanReview`) →
  reviewer approves with confirmed names and prices → published. Approval by a
  reviewer is always required; `requiresHumanReview` marks drafts that need a
  full line-by-line check (first N menus, low confidence, missing prices, allergens).
- **KYC**: driver starts PENDING; the LTFRB (mock) result arrives on an
  HMAC-signed webhook; going Live needs VERIFIED and an unexpired PA.
- **Auth**: HS256 JWT with `role` (platform, regulator, tsc_admin, driver,
  reviewer) and `coop`. Platforms never reach driver endpoints; TSCs only see
  their own drivers and vehicles. Unknown request fields are rejected.
- **SUTRI+**: same anonymized aggregate for every authorised consumer; counts
  under 5 are returned as `"suppressed"`.

- **Auto-dispatch** (`POST /v1/trips/{id}/auto-assign`): `NEAREST` (closest
  ready vehicle, straight-line) or `BASE_FIRST` (base queue, longest-waiting
  first, then nearest). Drivers join the queue with `at_base: true`.
- **Dashcams**: vehicles record whether they have a rear-view-mirror dashcam
  (front/rear), its clock error and SD-card loop length. Flagging an incident
  (`POST /v1/vehicles/{id}/incidents`) returns the clip to keep, in the
  camera's own clock, and when the card will record over it. Footage never
  leaves the vehicle through this API; TSC roles only.

## Dispatcher board demo

`demo/dispatcher/` is a phone-friendly dispatcher screen that bundles the real
dispatch code into one HTML page with a fictional fleet:

```
node demo/dispatcher/build.mjs   # writes demo/dispatcher/dist/index.html
```

## Placeholders to replace before real use

- Fare rates in `src/config/fares.ts` (not official LTFRB rates).
- CO2e factors in `src/domain/sutri/metrics.ts` (need Kafa's methodology).
- Franchise / PA number formats in `src/domain/compliance/kyc.ts`.
- All adapters under `src/adapters/` except in-memory persistence.

## Run

```
npm install
cp .env.example .env          # set JWT_SECRET and LTFRB_WEBHOOK_SECRET (32+ chars each)
npm test                      # 71 tests
npm run typecheck
DEMO_SEED=true npm start      # demo coop, driver, vehicle and restaurant
npm run token -- platform     # dev JWT for curl
DATABASE_URL=... npx prisma migrate deploy
```

## Next steps

1. Prisma-backed repositories implementing `ports/repositories.ts`.
2. Durable job queue for the menu pipeline (e.g. pg-boss on the same Postgres).
3. Real partner adapters once official API access is granted.
4. Reviewer UI for menu drafts.

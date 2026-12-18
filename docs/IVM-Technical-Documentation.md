# Inventory Management System (IVM) — Technical Documentation (Day 1 – Day 3)

**Project:** Inventory Management Application (IVM)  
**Scope:** End-to-End Architecture, IAM Security, Polyglot Persistence, Caching & Real-Time Synchronization  
**Stack:** Angular 21 • NestJS 11 • PostgreSQL 17 • Keycloak (OIDC/PKCE) • Redis (`ioredis`) • Firebase RTDB / SSE  

---

## 1. Project Overview

### 1.1 Problem Statement
Inventory systems often fail in production due to three engineering gaps: (1) **concurrent stock race conditions** where simultaneous deductions overwrite each other and push inventory negative; (2) **coupled or unauthenticated endpoints** where frontend UI checks are treated as security boundaries; and (3) **performance vs. freshness trade-offs** where naive database polling slows down reads while unmanaged caching serves stale balances after transactions roll back.

### 1.2 Objectives
- Enforce an **authoritative ACID relational ledger** in PostgreSQL so product stock balances and audit movements always stay mathematically consistent.
- Isolate **identity management and RBAC** from application logic using stateless OAuth 2.0 / OpenID Connect (OIDC) JWT verification.
- Accelerate hot read endpoints via a **fail-open Redis cache-aside layer** without letting cache outages interrupt transactional operations.
- Push committed inventory updates to connected browser tabs in real time using **Firebase Realtime Database and Server-Sent Events (SSE)**.
- Expose live **API telemetry, request/response traces, and WCAG AA accessibility** for operational visibility and verification.

### 1.3 Implemented Features (Up to Day 3)
- **Product CRUD & Filtering:** Debounced search, category and stock-health filtering (`in_stock`, `low_stock`, `out_of_stock`), multi-column sorting, pagination, table/card layout toggle, and strict server DTO validation.
- **Category Management:** Aggregated product count, unit count, and inventory valuation per category, with PostgreSQL `ON DELETE RESTRICT` integrity enforcement (`409 Conflict` when linked products exist).
- **ACID Stock Adjustments & Audit Ledger:** Transactional `IN`, `OUT`, and `ADJUSTMENT` (cycle count) workflows using row-level locking (`SELECT ... FOR UPDATE`), paired with an immutable `stock_movements` history table.
- **Dashboard & Analytics:** Aggregated valuation, active SKU count, units on hand, low-stock priority queue with one-click restocking, and live category value bars.
- **Keycloak OIDC Authentication & RBAC:** Sign-in via Authorization Code Flow + PKCE (`S256`), RS256 JWKS verification in NestJS, and three role tiers (`Admin`, `Manager`, `Employee`) with dedicated `/profile`, `/manager`, and `/admin` views.
- **Redis Caching & Diagnostics:** Cache-aside read acceleration (`HIT`/`MISS`/`BYPASS`), non-blocking `SCAN` invalidation post-commit, cache statistics, manual invalidation (`Admin`/`Manager`), and a live DB-vs-Redis latency benchmark.
- **Real-Time Synchronization & Request Inspector:** Automatic cross-tab dashboard and catalog refresh via Firebase RTDB or backend SSE fallback, plus a global **Live Request Inspector Drawer** displaying correlation IDs, cache headers, and executed SQL transaction steps.

---

## 2. Technology Stack

| Layer | Technology / Library | Why It Was Chosen |
| :--- | :--- | :--- |
| **Frontend UI** | Angular 21 (Standalone Components, Signals), Tailwind CSS v4, RxJS | Signals provide fine-grained reactive UI state without heavy boilerplate; standalone components keep bundle size lean; Tailwind v4 delivers consistent utility tokens and WCAG-compliant contrast styling. |
| **Identity Client** | `keycloak-js` (`^26.2.5`) | Implements OAuth 2.0 Authorization Code Flow with PKCE (`S256`) and automatic token refresh directly in a public browser SPA without storing client secrets. |
| **Backend API** | NestJS 11 (`@nestjs/core`, TypeScript), `class-validator`, `class-transformer` | Modular monolith architecture maps cleanly to bounded domains (`Auth`, `Categories`, `Products`, `StockMovements`, `Dashboard`, `Redis`, `Firebase`) with a deterministic middleware → guard → pipe → interceptor → filter pipeline. |
| **Auth Verification** | `@nestjs/passport`, `passport-jwt`, `jwks-rsa` | Statelessly verifies Keycloak RS256 JWT signatures against cached public JWKS keys (`/certs`), avoiding shared secrets or database session lookups on every API request. |
| **Primary Database** | PostgreSQL 17, TypeORM 0.3, `pg` (`^8.13.3`) | Guarantees relational integrity (PK/FK/CHECK constraints), exact decimal currency (`NUMERIC(12,2)`), pessimistic row locking (`SELECT ... FOR UPDATE`), and WAL-backed ACID transactions. |
| **Read Cache** | Redis via `ioredis` (`^6.2.0`) | Sub-millisecond key-value caching with native TTL expiration, pipeline reads (`GET` + `TTL`), and cursor-based `SCAN` invalidation; supports `enableOfflineQueue: false` for fast fail-open fallback. |
| **Realtime Sync** | `firebase-admin` (`^14.7.0`) + Native `EventSource` SSE | Publishes denormalized post-commit inventory snapshots to Firebase RTDB for push sync across clients, backed by a built-in NestJS SSE stream (`/api/realtime/stream`) when RTDB is disabled or offline. |
| **Testing & Tooling** | Jest, Supertest, Vitest, `jsdom` | Jest validates NestJS services, guards, filters, and Redis/Firebase fallback logic; Vitest + `jsdom` validates Angular services, route guards, interceptors, and DOM accessibility (`a11y`). |

---

## 3. System Architecture

The application follows a **decoupled client-server architecture** backed by a **stateless modular monolith API**, an external **Identity Provider (Keycloak)**, and a **polyglot data tier** where each storage engine serves one explicit role.

```mermaid
flowchart TB
    User(["Browser User\n(Admin / Manager / Employee)"])

    subgraph IdP ["Identity Provider — Keycloak (:8080)"]
        KC["Realm: ivm-realm | Public Client: angular-client\nOIDC Auth/Token/JWKS (/certs)"]
    end

    subgraph FE ["Frontend — Angular 21 SPA (:4200)"]
        AuthSvc["AuthService (keycloak-js + Signals)\nauthGuard & roleGuard"]
        HttpPipe["HttpClient + authInterceptor\n+ requestInspectorInterceptor"]
        UI["Dashboard, Products, Categories, Ledger,\nProfile/Manager/Admin, Architecture & Data Lab"]
        RT["RealtimeSyncService (EventSource)"]
        AuthSvc --> UI --> HttpPipe
        RT -->|"Live Signal Refresh"| UI
    end

    subgraph BE ["Stateless Resource Server — NestJS API (:3000/api)"]
        Guards["Global Guards:\nJwtAuthGuard (JWKS RS256) -> RolesGuard"]
        PipeTrace["RequestTraceInterceptor (AsyncLocalStorage)\n+ ValidationPipe + AllExceptionsFilter"]
        CoreSvc["Domain Services:\nProducts, Categories, StockMovements, Dashboard"]
        RedisSvc["RedisService (ioredis)\nFail-open, 1.5s timeout"]
        FbSvc["FirebaseService (firebase-admin)\n2.5s timeout + SSE Subject"]
        Guards --> PipeTrace --> CoreSvc
        CoreSvc <-->|"Cache-Aside & Post-COMMIT Invalidate"| RedisSvc
        CoreSvc -->|"Post-COMMIT Snapshot Push"| FbSvc
    end

    subgraph Data ["Polyglot Data Tier"]
        PG[("PostgreSQL 17 (:5432 / ivm_db)\nAuthoritative ACID Store\npg Pool: min 2, max 20")]
        Redis[("Redis (:6379)\nDerived RAM Cache\nTTL: 30s lists / 60s items")]
        RTDB[("Firebase RTDB\nDenormalized Broadcast Tree\ninventory/products & lastEvent")]
    end

    User <-->|"1. PKCE Login Redirect"| KC
    User <-->|"2. SPA Interaction"| UI
    AuthSvc <-->|"3. Code Exchange / Refresh"| KC
    HttpPipe <-->|"4. REST JSON + Bearer JWT + Telemetry Headers"| Guards
    Guards -.->|"5. Cached JWKS Public Keys"| KC
    CoreSvc <-->|"Parameterized SQL + FOR UPDATE"| PG
    RedisSvc <-->|"RESP / TCP"| Redis
    FbSvc -->|"Admin SDK Write"| RTDB
    RTDB -.->|"REST SSE Stream"| RT
    FbSvc -.->|"SSE Fallback (/api/realtime/stream)"| RT
```

### Architectural Responsibilities
1. **Angular Client (`:4200`):** Renders UI state with Angular Signals, enforces UX-level route guards, attaches `Authorization: Bearer <token>` headers via `authInterceptor`, records every API exchange in `RequestTraceService`, and listens to real-time updates via `RealtimeSyncService`.
2. **Keycloak IdP (`:8080`):** Owns user credentials, realm roles (`Admin`, `Manager`, `Employee`), and RS256 token signing. Neither Angular nor NestJS handles passwords.
3. **NestJS API (`:3000/api`):** Remains completely stateless across requests. Global CORS restricts access to `CORS_ORIGIN` (`http://localhost:4200`) and exposes telemetry headers (`X-Request-Id`, `X-Response-Time-Ms`, `X-Cache`, `X-Data-Source`, `X-Cache-Key`, `X-Cache-Ttl-Remaining`, `X-Cache-Bypass-Reason`).
4. **PostgreSQL vs. Redis vs. Firebase:** PostgreSQL is the sole transactional source of truth (`503` if down); Redis accelerates repeated reads (`BYPASS` if down); Firebase RTDB/SSE pushes post-commit events (`degraded` non-fatally if down).

> *Suggested Presentation Screenshot 1:* **System Health & Architecture Lab (`/architecture`)** showing live PostgreSQL pool metrics, Redis hit/miss cards, and Firebase/SSE transport state.

---

## 4. Entity-Relationship (ER) Diagram

PostgreSQL enforces a normalized 3NF relational model across three tables: `categories`, `products`, and `stock_movements`.

```mermaid
erDiagram
    CATEGORIES ||--o{ PRODUCTS : "classifies (ON DELETE RESTRICT)"
    PRODUCTS ||--o{ STOCK_MOVEMENTS : "audits (ON DELETE CASCADE)"

    CATEGORIES {
        uuid id PK "gen_random_uuid()"
        varchar name UK "NOT NULL, max 80"
        varchar description "NULL, max 255"
        varchar color "NOT NULL, default #6366f1"
        timestamptz created_at "NOT NULL, NOW()"
        timestamptz updated_at "NOT NULL, NOW()"
    }

    PRODUCTS {
        uuid id PK "gen_random_uuid()"
        varchar sku UK "NOT NULL, max 50"
        varchar name "NOT NULL, max 140"
        text description "NULL"
        numeric price "NUMERIC(12,2), CHECK >= 0"
        integer quantity "DEFAULT 0, CHECK >= 0"
        integer low_stock_threshold "DEFAULT 10, CHECK >= 0"
        uuid category_id FK "NOT NULL -> categories.id"
        timestamptz created_at "NOT NULL, NOW()"
        timestamptz updated_at "NOT NULL, NOW()"
    }

    STOCK_MOVEMENTS {
        uuid id PK "gen_random_uuid()"
        uuid product_id FK "NOT NULL -> products.id"
        varchar type "IN | OUT | ADJUSTMENT"
        integer quantity_change "NOT NULL, CHECK <> 0"
        integer previous_quantity "NOT NULL, CHECK >= 0"
        integer new_quantity "NOT NULL, CHECK >= 0"
        varchar reason "NOT NULL, max 255"
        varchar reference_code "NULL, max 64"
        timestamptz created_at "NOT NULL, NOW()"
    }
```

### Relationships & Cardinality
- **`CATEGORIES` (1) → `PRODUCTS` (0..N):** Every product must belong to exactly one category (`category_id NOT NULL`). `ON DELETE RESTRICT` blocks deleting a category while any product still references it.
- **`PRODUCTS` (1) → `STOCK_MOVEMENTS` (0..N):** Each product accumulates an immutable chronological trail of stock changes. `ON DELETE CASCADE` removes child audit records automatically when an `Admin` deletes a product.

---

## 5. Database Design

### 5.1 Relational Tables, Types & Constraints
Defined explicitly in `docs/schema.sql` and mirrored by TypeORM entities (`category.entity.ts`, `product.entity.ts`, `stock-movement.entity.ts`):

- **`categories`**: Uses `UUID` primary keys (`pgcrypto` `gen_random_uuid()`), `UNIQUE (name)` to prevent duplicate categories, and hex `color` tags for charts/badges.
- **`products`**: Uses `UNIQUE (sku)`, `NUMERIC(12, 2)` for exact monetary arithmetic (mapped to JS numbers via `NumericTransformer` so `node-postgres` string decimals serialize cleanly), and three database-level `CHECK` constraints (`price >= 0`, `quantity >= 0`, `low_stock_threshold >= 0`) guaranteeing valid state even if application logic were bypassed.
- **`stock_movements`**: Append-only ledger storing `type` (`IN`, `OUT`, `ADJUSTMENT`), signed `quantity_change` (`CHECK (quantity_change <> 0)`), `previous_quantity`, `new_quantity`, `reason`, optional `reference_code`, and `created_at` (`TIMESTAMPTZ`).

### 5.2 Indexing Strategy & Connection Pooling
- **B-Tree Indexes:** `idx_products_category_id`, `idx_products_name`, `idx_products_quantity`, `idx_products_updated_at`, composite `idx_products_category_quantity` (accelerates category + low-stock filters), `idx_stock_movements_product_created` (composite `(product_id, created_at DESC)` for product detail history), `idx_stock_movements_created_at`, and `idx_stock_movements_type`.
- **Bounded Connection Pool (`DatabaseModule`):** Configured via `pg` `extra` options (`DB_POOL_MIN=2`, `DB_POOL_MAX=20`, `idleTimeoutMillis=30000`, `connectionTimeoutMillis=5000`, `statement_timeout=10000`), preventing connection exhaustion under burst traffic and exposing live pool telemetry (`totalCount`, `idleCount`, `waitingCount`) on `/api/health`.
- **Starter Seed (`SeedService`):** On bootstrap (`AUTO_SEED=true`), if `categories` is empty, seeds **5 categories**, **10 products**, and **20 initial stock movements** inside a single transaction.

### 5.3 Derived Stores (Redis & Firebase)
- **Redis Keyspace (`ivm:` prefix):** `products:item:<uuid>` (TTL `60s`), `products:list:<sha1_16>` (TTL `30s`), `categories:list` (TTL `30s`), and `dashboard:summary` (TTL `30s`).
- **Firebase RTDB Tree:** Controlled denormalization at `inventory/products/<id>` (includes `categoryName` and computed `stockStatus`) and `inventory/lastEvent` so clients render live updates without performing secondary SQL joins.

---

## 6. API Documentation

All endpoints are mounted under `/api`. Unless marked `@Public()`, every endpoint requires `Authorization: Bearer <Keycloak RS256 JWT>`.

| Domain | Method & Path | Roles | Request / Query Structure | Response & Status Codes |
| :--- | :--- | :--- | :--- | :--- |
| **Health** | `GET /api/health` | `@Public()` | None | `200 OK` (`ok`/`degraded` + PG pool, Redis, Firebase snapshots) or `503 Service Unavailable` if PostgreSQL fails |
| **Auth** | `GET /api/auth/profile` | `Admin`, `Manager`, `Employee` | Bearer JWT | `200 OK` (`authenticated`, `profile`, `appRoles`, `verifiedAt`); `401` if invalid/missing |
| **Auth** | `GET /api/auth/employee-area` | `Admin`, `Manager`, `Employee` | Bearer JWT | `200 OK` (`status`, `requiredRoles`, `capabilities`); `401` |
| **Auth** | `GET /api/auth/manager-area` | `Admin`, `Manager` | Bearer JWT | `200 OK` or `403 Forbidden` for `Employee` |
| **Auth** | `GET /api/auth/admin-only` | `Admin` | Bearer JWT | `200 OK` or `403 Forbidden` for `Manager`/`Employee` |
| **Dashboard** | `GET /api/dashboard/summary` | `Admin`, `Manager`, `Employee` | None (cached 30s) | `200 OK` (`metrics`, `categoryBreakdown`, `lowStockProducts`, `recentMovements`) + `X-Cache` |
| **Categories** | `GET /api/categories` | `Admin`, `Manager`, `Employee` | None (cached 30s) | `200 OK` (`CategoryWithStats[]` with `productCount`, `totalUnits`, `totalValue`) |
| **Categories** | `GET /api/categories/:id` | `Admin`, `Manager`, `Employee` | UUID param | `200 OK`; `400` bad UUID; `404` missing |
| **Categories** | `POST /api/categories` | `Admin`, `Manager` | `{ name, description?, color? }` | `201 Created`; `400` validation error; `409` duplicate name |
| **Categories** | `PATCH /api/categories/:id` | `Admin`, `Manager` | Partial category DTO | `200 OK`; `400`/`404`/`409` |
| **Categories** | `DELETE /api/categories/:id` | `Admin` | UUID param | `204 No Content`; `403` non-Admin; `409` if products reference it |
| **Products** | `GET /api/products` | `Admin`, `Manager`, `Employee` | `search`, `categoryId`, `stockStatus`, `sortBy`, `sortOrder`, `page`, `limit` | `200 OK` (`{ items, meta }`) + `X-Cache` headers |
| **Products** | `GET /api/products/:id` | `Admin`, `Manager`, `Employee` | UUID param (cached 60s) | `200 OK` (product + `category` + latest 10 `recentMovements`); `404` missing |
| **Products** | `POST /api/products` | `Admin`, `Manager` | `{ sku, name, description?, price, quantity?, lowStockThreshold?, categoryId }` | `201 Created`; `400` invalid DTO; `404` missing category; `409` duplicate SKU |
| **Products** | `PATCH /api/products/:id` | `Admin`, `Manager` | Metadata fields only (`quantity` rejected!) | `200 OK`; `400` if unknown/blocked field (`quantity`); `404`/`409` |
| **Products** | `DELETE /api/products/:id` | `Admin` | UUID param | `204 No Content` (cascades movements); `403` non-Admin; `404` |
| **Stock** | `POST /api/products/:id/stock-adjustments` | `Admin`, `Manager` | `{ type: IN\|OUT\|ADJUSTMENT, amount, reason, referenceCode? }` | `201 Created` (`{ product, movement, transactionTrace }`); `400` zero delta/invalid; `404`; `409` insufficient stock |
| **Stock** | `GET /api/stock-movements` | `Admin`, `Manager`, `Employee` | `productId?`, `type?`, `search?`, `page`, `limit` | `200 OK` (`{ items, meta }`) |
| **Cache** | `GET /api/cache/stats` | `Admin`, `Manager`, `Employee` | None | `200 OK` (`RedisHealthSnapshot`) |
| **Cache** | `POST /api/cache/invalidate` | `Admin`, `Manager` | None | `200 OK` (`{ invalidated, redisAvailable, timestamp }`) |
| **Cache** | `GET /api/cache/benchmark` | `Admin`, `Manager`, `Employee` | `productId?` | `200 OK` (`postgresqlDirectMs`, `redisColdMissMs`, `redisWarmHitMs`, `speedupFactor`) |
| **Realtime** | `GET /api/realtime/status` & `/stream` | `@Public()` | None / `EventSource` | `200 OK` status JSON or `text/event-stream` (`inventory-update`, `heartbeat`) |

### Uniform Error Contract
All errors normalize via `AllExceptionsFilter` to:
`{ statusCode, error, message, details?: [{ field, constraints }], path, method, timestamp, requestId }`.

---

## 7. Authentication & Authorization

### 7.1 OAuth 2.0 / OIDC Login Flow with PKCE
Because Angular runs in the user's browser and cannot safely store a confidential client secret, `AuthService` uses `keycloak-js` (`onLoad: 'check-sso'`, `pkceMethod: 'S256'`) against realm `ivm-realm` and client `angular-client`:
1. Angular generates a cryptographic `code_verifier` and SHA-256 `code_challenge`, redirecting unauthenticated users to Keycloak (`http://localhost:8080`).
2. Keycloak authenticates the user (`admin_user`, `manager_user`, or `employee_user`) and redirects back with a short-lived authorization `code`.
3. Angular exchanges `code + code_verifier` directly at Keycloak's `/token` endpoint for an **RS256 Access Token**, ID Token, and Refresh Token stored in memory.
4. Before every protected backend request, `authInterceptor` calls `authService.refreshToken(30)` if needed and attaches `Authorization: Bearer <token>`. On `401`, it surfaces an error toast and redirects to `/login?reason=unauthorized`.

### 7.2 Stateless JWT Verification & RBAC Enforcement
NestJS registers `JwtAuthGuard` and `RolesGuard` globally via `APP_GUARD` in `AuthModule`:
- **`JwtAuthGuard` + `JwtStrategy`:** Skips routes decorated with `@Public()`. Otherwise extracts the Bearer token, validates `iss` (`http://localhost:8080/realms/ivm-realm`), expiration (`ignoreExpiration: false`), and RS256 signature using `jwks-rsa` (`cache: true`, `rateLimit: true`, `jwksRequestsPerMinute: 10`), and merges `realm_access.roles` + `resource_access['angular-client'].roles` into `request.user`. Missing, tampered, or expired tokens return **`401 Unauthorized`**.
- **`RolesGuard`:** Evaluates `@Roles(...)` metadata against `request.user.roles`. Valid tokens lacking the required role return **`403 Forbidden`** with explicit required vs. assigned role details.
- **Defense in Depth:** Angular `authGuard`, `roleGuard('Admin', 'Manager')` (`/manager`), `roleGuard('Admin')` (`/admin`), and UI `[disabled]` bindings improve UX, while NestJS guards enforce authoritative API security.

> *Suggested Presentation Screenshot 2:* **Profile & JWT Inspector (`/profile`)** showing the decoded Header/Payload/Signature anatomy and live RBAC `200`/`403`/`401` test results.

---

## 8. Application Workflows

### 8.1 Authentication & Protected API Request Sequence

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant NG as Angular SPA + authInterceptor
    participant KC as Keycloak IdP (:8080)
    participant API as NestJS (JwtAuthGuard + RolesGuard)

    U->>NG: Open protected route (/products)
    NG->>KC: Redirect /auth (Auth Code + PKCE S256 challenge)
    U->>KC: Enter credentials (e.g. manager_user)
    KC-->>NG: Redirect with ?code=...
    NG->>KC: POST /token (code + code_verifier)
    KC-->>NG: RS256 Access Token + Refresh Token
    NG->>API: POST /api/products/:id/stock-adjustments (Bearer JWT)
    API->>KC: Fetch & cache JWKS public keys (/certs)
    API->>API: Verify RS256 signature, exp, iss -> check @Roles(Admin, Manager)
    alt Missing / Expired / Tampered JWT
        API-->>NG: 401 Unauthorized -> Redirect to /login
    else Valid JWT, Role = Employee
        API-->>NG: 403 Forbidden -> Toast feedback
    else Valid JWT, Role = Manager/Admin
        API-->>NG: Proceeds to ValidationPipe & StockMovementsService
    end
```

### 8.2 Cache-Aside Read & Transactional Write + Realtime Sync Workflow

```mermaid
sequenceDiagram
    autonumber
    actor M as Manager Browser
    actor V as Viewer Browser
    participant API as NestJS StockMovementsService
    participant PG as PostgreSQL 17
    participant R as Redis Cache
    participant FB as Firebase RTDB / SSE

    Note over V,R: Read Path (GET /api/products)
    V->>API: GET /api/products?page=1
    API->>R: Pipeline GET + TTL ivm:products:list:<hash>
    alt Redis HIT
        R-->>API: Cached JSON + TTL
        API-->>V: 200 OK (X-Cache: HIT, X-Data-Source: redis)
    else Redis MISS or Down (BYPASS)
        API->>PG: Parameterized SELECT + COUNT
        PG-->>API: Authoritative rows
        API->>R: SET EX 30 (skipped if Redis down)
        API-->>V: 200 OK (X-Cache: MISS/BYPASS, X-Data-Source: postgresql)
    end

    Note over M,V: Write Path (POST /api/products/:id/stock-adjustments)
    M->>API: Submit OUT 5 units
    API->>PG: BEGIN TRANSACTION (READ COMMITTED)
    API->>PG: SELECT * FROM products WHERE id = :id FOR UPDATE
    alt Available stock < 5
        API->>PG: ROLLBACK
        API-->>M: 409 Conflict (Cache & RTDB untouched)
    else Sufficient stock
        API->>PG: UPDATE products SET quantity = prev - 5
        API->>PG: INSERT INTO stock_movements (...)
        API->>PG: COMMIT (WAL durable)
        API->>R: DEL products:item:<id>, categories:list, dashboard:summary + SCAN products:list:*
        API->>FB: Write inventory/products/<id> & lastEvent (2.5s timeout)
        FB-->>V: Push live update -> Viewer Signals auto-refresh
        API-->>M: 201 Created + transactionTrace steps
    end
```

> *Suggested Presentation Screenshot 3:* **Products Catalog & Stock Adjustment Modal (`/products`)** alongside the **Live Request Inspector Drawer** displaying `X-Cache` headers and `BEGIN / FOR UPDATE / COMMIT` SQL steps.

---

## 9. Implementation Details

### 9.1 Backend Modules & Responsibilities (`backend/src/`)
- **`Common` (`common/`):** `RequestTraceInterceptor` wraps each request inside `CacheTraceContext.run(...)` (`AsyncLocalStorage`) to emit correlation, latency, and cache headers; `AllExceptionsFilter` formats HTTP, DTO, PostgreSQL driver, and pool errors uniformly; `NumericTransformer` parses PostgreSQL `NUMERIC` columns into JS numbers.
- **`AuthModule` (`auth/`):** Configures Passport `jwt` strategy (`JwtStrategy`), registers global `JwtAuthGuard` and `RolesGuard`, provides `@Public()`, `@Roles()`, and `@CurrentUser()` decorators, and exposes `/api/auth/*` diagnostics.
- **`DatabaseModule` (`database/`):** Configures TypeORM with bounded `pg` pool settings and runs idempotent `SeedService` on startup.
- **`CategoriesModule`, `ProductsModule`, `StockMovementsModule`, `DashboardModule`:** Implement business rules, QueryBuilder filters/aggregations, `QueryRunner` transactions (`create`, `update`, and `adjustStock` all use `READ COMMITTED` + `pessimistic_write` where mutating product rows), and strict `UpdateProductDto` whitelisting (`quantity` omitted so direct quantity overrides fail with `400`).
- **`RedisModule` (`redis/`):** `RedisService` wraps `ioredis` with non-blocking `SCAN` invalidation and fail-open health metrics; `CacheController` serves `/api/cache/stats`, `/invalidate`, and `/benchmark`.
- **`FirebaseModule` (`firebase/`):** `FirebaseService` initializes `firebase-admin` from JSON path, inline JSON, or individual credentials, pushes snapshots within a `2.5s` timeout, and emits to an RxJS `Subject` consumed by `RealtimeController` (`@Sse('stream')`).

### 9.2 Frontend Architecture (`frontend/src/app/`)
- **`Core` (`core/`):** `AuthService` manages Keycloak OIDC lifecycle and role-derived computed signals (`canManageInventory`, `canDeleteInventory`); `authInterceptor` attaches tokens and handles `401`/`403`; `requestInspectorInterceptor` captures live HTTP telemetry in `RequestTraceService`; `RealtimeSyncService` subscribes to Firebase RTDB REST SSE and/or `/api/realtime/stream` so `DashboardComponent`, `ProductsPageComponent`, and `MovementsPageComponent` auto-refresh on remote commits.
- **`Shared` (`shared/`):** `FocusTrapDialogDirective` traps `Tab`/`Shift+Tab`, moves initial focus, restores trigger focus on destroy, and closes on `Escape` across all modals/drawers (`ConfirmDialogComponent`, `ProductDrawerComponent`, `StockAdjustmentModalComponent`, `RequestInspectorDrawerComponent`, Category modal). `ToastContainerComponent` and `StatusBadgeComponent` provide accessible feedback.
- **`Features` (`features/`):** Dedicated standalone views for `Dashboard`, `Products`, `Categories`, `Movements`, `Login`, `Profile`, `Manager`, `Admin`, `Unauthorized`, and `Architecture & Data Lab`.

---

## 10. Testing & Validation

### 10.1 Input Validation & Error Handling Guardrails
- **Global `ValidationPipe` (`main.ts`):** Enforces `whitelist: true`, `forbidNonWhitelisted: true`, and `transform: true`, rejecting invalid UUIDs (`ParseUUIDPipe`), negative prices/quantities, missing reasons, or unauthorized `quantity` injection on `PATCH /api/products/:id` with structured field-level `400 Bad Request` details before reaching services.
- **PostgreSQL Error Mapping (`AllExceptionsFilter`):** Translates `23505` (unique SKU/category violation) → `409 Conflict`; `23503` (FK violation) → `409 Conflict`; `40P01`/`40001` (deadlock/serialization conflict) → `409 Conflict`; `22P02`/`23514` (invalid UUID / `CHECK` violation) → `400 Bad Request`; and `ECONNREFUSED`/`57P01`/`57P03`/`57014`/`08006` → `503 Service Unavailable`.

### 10.2 Verified Automated Test Evidence
All unit test suites were executed directly in this repository after the Day 3 + accessibility updates:

| Test Suite | Runner | Scope Verified | Result |
| :--- | :--- | :--- | :--- |
| `backend/src/auth/guards/auth-guards.spec.ts` | Jest | `@Public()` bypass, `RolesGuard` allow vs. `403`, `JwtAuthGuard` `401` on expired/missing token | Passed |
| `backend/src/common/filters/all-exceptions.filter.spec.ts` | Jest | PG `ECONNREFUSED` → `503`, PG deadlock `40P01` → `409` | Passed |
| `backend/src/redis/redis.service.spec.ts` | Jest | Fail-open when disabled/disconnected, `GET`+`TTL` hits, `SCAN` invalidation, error catching | Passed |
| `backend/src/firebase/firebase.service.spec.ts` | Jest | Disabled SSE fallback, non-fatal RTDB failure preserving commit, connected upsert/delete sync | Passed |
| `backend/src/categories/categories.service.spec.ts` | Jest | `409` when deleting category with products, `404` missing, clean delete when empty | Passed |
| `backend/src/products/products.service.spec.ts` | Jest | Transactional create + opening movement, `FOR UPDATE` metadata update, rollback, cache hit/miss & Firebase sync | Passed |
| `backend/src/stock-movements/stock-movements.service.spec.ts` | Jest | `FOR UPDATE` atomic commit, `409` rollback on over-deduction, `400` on zero `IN`/`OUT`, `ADJUSTMENT` to `0` | Passed |
| **Backend Unit Total** | **Jest** | **7 suites** | **28 / 28 passed** |
| `frontend/src/app/core/auth/auth.spec.ts` | Vitest | `authGuard` redirect, `roleGuard` allow/`/unauthorized`, skipping JWT on `/api/health` | Passed (3) |
| `frontend/src/app/core/services/api.service.spec.ts` | Vitest | `requestInspectorInterceptor` trace + server header capture, field error parsing | Passed (2) |
| `frontend/src/app/app.spec.ts` | Vitest | Root shell creation and branding render | Passed (2) |
| `frontend/src/app/a11y.spec.ts` | Vitest | Skip link/landmarks, zero orphaned inputs, zero unlabeled buttons/swatches, dialog ARIA & `Escape` | Passed (6) |
| **Frontend Unit Total** | **Vitest** | **4 files** | **13 / 13 passed** |

> *Note on E2E Integration Suite:* `backend/test/app.e2e-spec.ts` passed **6 / 6** live PostgreSQL tests on Day 1 prior to enabling global Keycloak `JwtAuthGuard`; under Day 3 global auth, running it unmocked requires a Keycloak bearer token or overriding `JwtAuthGuard` in test bootstrap.

---

## 11. Challenges & Solutions

1. **Race Conditions Between Stock Adjustments & Metadata Edits:** A slow metadata `PATCH` loading an older `quantity` before a concurrent stock `OUT` commit could overwrite stock via `save(product)`. **Solution:** Removed `quantity` from `UpdateProductDto` (`forbidNonWhitelisted` returns `400`) and acquired `pessimistic_write` (`SELECT ... FOR UPDATE`) inside `QueryRunner` in both `StockMovementsService.adjustStock` and `ProductsService.update`.
2. **PostgreSQL `NUMERIC(12,2)` Returning Strings in JSON:** `node-postgres` serializes `NUMERIC` as strings to avoid float rounding. **Solution:** Implemented `NumericTransformer` on `Product.price` so PostgreSQL keeps exact fixed-point storage while JSON APIs return clean numbers.
3. **Blocking `KEYS *` & Stale Cache Pollution:** Using `KEYS *` stalls Redis's single-threaded event loop, and invalidating cache before `COMMIT` risks caching rolled-back state. **Solution:** Enforced post-`COMMIT` invalidation using cursor-based `SCAN` (`delByPattern`) in `RedisService`.
4. **Propagating Cache Telemetry Without Polluting Service Signatures:** Services return domain objects, yet `RequestTraceInterceptor` needs `X-Cache` / `X-Data-Source` headers. **Solution:** Used Node.js `AsyncLocalStorage` (`CacheTraceContext`) scoped per request.
5. **Preventing Cache or Realtime Outages from Breaking Inventory Writes:** If Redis or Firebase hangs, checkout/stock updates must never fail or roll back. **Solution:** Configured Redis with `enableOfflineQueue: false` and `1.5s` `commandTimeout` (failing open to PostgreSQL), and wrapped Firebase RTDB writes in a `2.5s` non-fatal timeout with local SSE fallback.
6. **Accessibility Gaps in Modals, Forms & Dark/Light Contrast:** Initial templates lacked `label[for]` links, accessible names on color swatches, modal focus traps, and sufficient contrast on `slate-400`/`slate-500` text. **Solution:** Built `FocusTrapDialogDirective`, paired all inputs/labels, labeled swatches, strengthened WCAG AA contrast, and locked regressions via `a11y.spec.ts`.

---

## 12. Limitations & Future Improvements

### Current Limitations
- **Schema Management:** `DB_SYNCHRONIZE=true` is enabled for rapid development alongside `docs/schema.sql`; production deployments require versioned TypeORM SQL migrations (`synchronize: false`).
- **E2E Suite Auth Gap:** `backend/test/app.e2e-spec.ts` has not yet been updated to supply test JWT tokens or mock `JwtAuthGuard` for automated Day 2/Day 3 CI runs.
- **Single-SKU Stock Adjustments & Off-Site Channel Attribution:** Stock deductions currently target one product per request (`POST /api/products/:id/stock-adjustments`) without multi-item cart/order transactions, channel tags (online vs. in-store POS/WhatsApp), or external webhook idempotency keys.
- **Client Runtime Dependencies & Live Audits:** Full runtime sign-in requires external Keycloak (`:8080`), PostgreSQL (`:5432`), and optional Redis (`:6379`) services (no root `docker-compose.yml` is committed yet), and a live browser Lighthouse accessibility run was not executed because no Chrome DevTools MCP session was attached.

### Future Improvements
1. **Multi-Channel / Off-Site Stock Sync:** Add a sales channel field (`ONLINE`, `IN_STORE_POS`, `PHONE`, `EXTERNAL_WEBHOOK`), atomic multi-SKU order deduction (locking product UUIDs in sorted order to prevent deadlocks), and an API-key-protected webhook endpoint with PostgreSQL idempotency keys.
2. **Production Database Migrations & Container Orchestration:** Introduce TypeORM CLI migrations and a root `docker-compose.yml` provisioning PostgreSQL 17, Redis, and Keycloak (`ivm-realm` export) in one command.
3. **CI/CD & Authenticated E2E Pipeline:** Update `app.e2e-spec.ts` with signed test JWTs/mocked JWKS, integrate Lighthouse CI / `axe-core` browser audits, and enforce automated test gates on pull requests.

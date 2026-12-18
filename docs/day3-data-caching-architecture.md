# IVM — Day 3 Architecture: PostgreSQL, Redis Caching & Firebase Realtime Sync

This document explains how **PostgreSQL 17**, **Redis**, and **Firebase Realtime Database** divide responsibilities inside the Inventory Management System (IVM) to achieve **transactional consistency**, **low-latency reads**, and **real-time UI synchronization**.

---

## 1. Responsibility Matrix (Why Three Data Technologies?)

| Technology | Role in IVM | Data Model | Source of Truth? | Failure Mode |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL 17** | Authoritative ACID inventory ledger, catalog, categories, constraints | Normalized relational tables (`categories`, `products`, `stock_movements`) | **Yes (Primary)** | Fails fast with `503 Service Unavailable` |
| **Redis** | Sub-millisecond read cache for hot product lookups, lists, and dashboard metrics | Key-value JSON strings (`ivm:products:item:<id>`, `ivm:products:list:<hash>`, `ivm:dashboard:summary`) with TTL | **No (Derived)** | Fails open (`BYPASS`) directly to PostgreSQL |
| **Firebase Realtime Database** | Real-time push synchronization to connected Angular clients | Denormalized JSON tree (`inventory/products/<id>`, `inventory/lastEvent`) | **No (Broadcast)** | Non-fatal; SQL commit preserved, local SSE continues |

---

## 2. Polyglot Data Tier Architecture Diagram

```mermaid
flowchart TB
    subgraph Client ["Angular Standalone SPA (:4200)"]
        UI["Dashboard / Products / Architecture & Data Lab"]
        HTTP["HttpClient + RequestInspectorInterceptor"]
        RT["RealtimeSyncService (EventSource)"]
        UI --> HTTP
        RT -->|"Live Signal Refresh"| UI
    end

    subgraph API ["NestJS Backend (:3000/api)"]
        Trace["RequestTraceInterceptor\n(X-Request-Id, X-Cache, X-Data-Source)"]
        ProdSvc["ProductsService / DashboardService / CategoriesService"]
        StockSvc["StockMovementsService\n(READ COMMITTED + FOR UPDATE)"]
        RedisSvc["RedisService (ioredis)\nFail-open, 1.5s commandTimeout"]
        FbSvc["FirebaseService (firebase-admin)\n2.5s syncTimeout, non-fatal"]
        SSE["RealtimeController (/api/realtime/stream)"]
        Filter["AllExceptionsFilter\n(400 / 404 / 409 / 503)"]

        Trace --> ProdSvc
        Trace --> StockSvc
        ProdSvc <-->|"Cache-Aside GET / SET EX / SCAN"| RedisSvc
        StockSvc -->|"Post-COMMIT Invalidate"| RedisSvc
        ProdSvc -->|"Post-COMMIT Push"| FbSvc
        StockSvc -->|"Post-COMMIT Push"| FbSvc
        FbSvc --> SSE
    end

    subgraph PG ["PostgreSQL 17 (:5432 / ivm_db)"]
        Pool["pg Connection Pool (min 2, max 20)"]
        Tables[("categories, products, stock_movements\nPK/FK/CHECK + B-Tree Indexes")]
        Pool --> Tables
    end

    subgraph Redis ["Redis (:6379)"]
        Cache[("In-Memory RAM\nTTL 30s (lists) / 60s (items)")]
    end

    subgraph Firebase ["Firebase Realtime Database"]
        RTDB[("JSON Tree\ninventory/products/<id>\ninventory/lastEvent")]
    end

    HTTP <-->|"REST + JWT"| Trace
    ProdSvc <-->|"Parameterized SQL"| Pool
    StockSvc <-->|"BEGIN / FOR UPDATE / COMMIT"| Pool
    RedisSvc <-->|"RESP / TCP"| Cache
    FbSvc -->|"Admin SDK Write"| RTDB
    RTDB -.->|"REST SSE Streaming"| RT
    SSE -.->|"SSE Fallback Stream"| RT
```

---

## 3. Read, Write & Failure Flows

### A. Cache-Aside Read Flow (`GET /api/products`, `GET /api/products/:id`, `GET /api/dashboard/summary`)

```mermaid
sequenceDiagram
    autonumber
    participant UI as Angular Client
    participant API as NestJS Service
    participant R as Redis Cache
    participant PG as PostgreSQL 17

    UI->>API: GET /api/products/:id
    API->>R: GET + TTL ivm:products:item:<id>
    alt Redis Cache HIT
        R-->>API: Cached JSON + remaining TTL
        API-->>UI: 200 OK (X-Cache: HIT, X-Data-Source: redis)
    else Redis Cache MISS
        R-->>API: null
        API->>PG: SELECT product + recentMovements (indexed)
        PG-->>API: Authoritative rows
        API->>R: SET ivm:products:item:<id> EX 60
        API-->>UI: 200 OK (X-Cache: MISS, X-Data-Source: postgresql)
    else Redis Down / Timeout
        R--xAPI: ECONNREFUSED / ETIMEDOUT
        API->>PG: Fallback SELECT directly from pool
        PG-->>API: Authoritative rows
        API-->>UI: 200 OK (X-Cache: BYPASS, X-Data-Source: postgresql)
    end
```

### B. Transactional Write + Cache Invalidation + Realtime Sync Flow

```mermaid
sequenceDiagram
    autonumber
    participant U1 as Manager Tab 1
    participant API as NestJS StockMovementsService
    participant PG as PostgreSQL 17
    participant R as Redis
    participant FB as Firebase RTDB
    participant U2 as Viewer Tab 2

    U1->>API: POST /api/products/:id/stock-adjustments (OUT 3)
    API->>PG: BEGIN TRANSACTION (READ COMMITTED)
    API->>PG: SELECT * FROM products WHERE id = :id FOR UPDATE
    PG-->>API: Locked row (quantity = 10)
    API->>PG: UPDATE products SET quantity = 7
    API->>PG: INSERT INTO stock_movements (...)
    API->>PG: COMMIT (Durable in WAL)
    Note over API,R: Invalidate ONLY after COMMIT so rolled-back writes never pollute cache
    API->>R: DEL products:item:<id>, categories:list, dashboard:summary + SCAN products:list:*
    API->>FB: SET inventory/products/<id> & inventory/lastEvent (2.5s timeout)
    FB-->>U2: Push live stock update (quantity = 7)
    API-->>U1: 201 Created + transactionTrace
```

---

## 4. Day 3 Fundamental Concepts Revision

### 1. SQL vs. NoSQL Databases
- **SQL (Relational)**: Enforces a strict schema, normalized tables, joins, foreign-key integrity, and multi-row ACID transactions (ideal for financial ledgers, orders, and inventory balances).
- **NoSQL (Document / Key-Value / Realtime Tree)**: Trades cross-record relational joins and strict schemas for horizontal scalability, flexible JSON payloads, and ultra-fast key lookups or live push subscriptions.

### 2. Relational Fundamentals, PKs, FKs & Relationships
- **Primary Key (`id` UUID)**: Uniquely identifies every row in `categories`, `products`, and `stock_movements`.
- **Foreign Key (`category_id`, `product_id`)**: Enforces referential integrity at the storage layer (`ON DELETE RESTRICT` blocks deleting categories that still own products; `ON DELETE CASCADE` removes child audit movements when a product is deleted).

### 3. Normalization vs. Denormalization
- **Normalization (3NF in PostgreSQL)**: Category names/colors live once in `categories` and are referenced via `category_id`, eliminating update anomalies.
- **Controlled Denormalization (Redis & Firebase)**: Cached items and Firebase snapshots embed `categoryName` and `stockStatus` directly inside the product JSON so reads and live UI updates require zero client-side joins.

### 4. Database Indexing & Query Optimization
- B-tree indexes in [schema.sql](./schema.sql) (`idx_products_category_id`, `idx_products_name`, `idx_products_quantity`, `idx_products_updated_at`, composite `idx_products_category_quantity`, and `idx_stock_movements_product_created`, `idx_stock_movements_created_at`, `idx_stock_movements_type`) accelerate `WHERE` filtering, `JOIN` lookups, and `ORDER BY` sorting without full sequential table scans.

### 5. ACID Properties & Transactions
- **Atomicity**: Both `products.quantity` update and `stock_movements` insert commit together or roll back together.
- **Consistency**: `CHECK (quantity >= 0)` and `CHECK (price >= 0)` enforce domain invariants even under concurrent bugs.
- **Isolation**: `READ COMMITTED` paired with pessimistic row locking prevents dirty reads and lost updates.
- **Durability**: PostgreSQL Write-Ahead Log (WAL) persists committed stock changes across restarts.

### 6. Database Connection Pooling
- Opening a fresh TCP + TLS + Postgres backend process per HTTP request adds tens of milliseconds and exhausts DB limits under load.
- [database.module.ts](../backend/src/database/database.module.ts) configures a bounded `pg` pool (`DB_POOL_MIN=2`, `DB_POOL_MAX=20`, `idleTimeoutMillis=30000`, `connectionTimeoutMillis=5000`, `statement_timeout=10000`) and `/api/health` exposes live pool counts (`totalCount`, `idleCount`, `waitingCount`).

### 7. Concurrency & Race Conditions
- Without row locking, two concurrent `OUT` requests for 8 units when 10 remain would both read `10 >= 8` and overwrite stock to `2` (overselling by 6 units).
- Both `StockMovementsService.adjustStock` and `ProductsService.update` acquire `SELECT ... FOR UPDATE` (`pessimistic_write`), serializing concurrent writers on the exact product row so the second transaction sees the committed balance of the first.

### 8. Caching Patterns (Cache-Aside vs. Write-Through vs. Write-Behind)
- **Cache-Aside (Lazy Loading — used in IVM)**: Application checks Redis first; on `MISS`, queries PostgreSQL and stores the result with a TTL; on writes, commits to PostgreSQL and invalidates Redis. Keeps PostgreSQL authoritative and makes Redis failures non-fatal.
- **Write-Through**: Every write synchronously updates both cache and DB—higher write latency and tighter coupling to cache availability.
- **Write-Behind (Write-Back)**: Writes go to cache first and flush to DB asynchronously—fast writes, but risks data loss if cache crashes before flushing.

### 9. Redis Architecture, Data Structures & Non-Blocking Invalidation
- Redis executes commands on a single-threaded in-memory event loop (`O(1)` hash-table lookups), avoiding disk seek overhead.
- Keys in IVM are namespaced with `ivm:` (`products:item:<id>`, `products:list:<sha1>`, `categories:list`, `dashboard:summary`).
- Pattern invalidation uses cursor-based `SCAN` (`delByPattern`) rather than `KEYS *` so Redis never blocks concurrent readers.

### 10. TTL, Cache Invalidation & Stale Data
- **TTL (`REDIS_PRODUCT_TTL_SECONDS=60`, `REDIS_LIST_TTL_SECONDS=30`)** ensures bounded eventual freshness even if an external script modifies PostgreSQL directly.
- **Post-Commit Invalidation** immediately purges stale keys after `ProductsService`, `CategoriesService`, or `StockMovementsService` commits.

### 11. PostgreSQL vs. Firebase Realtime Database vs. Redis
- **PostgreSQL vs. Firebase RTDB**: PostgreSQL provides relational integrity, complex aggregations (`SUM(price * quantity)`), and `FOR UPDATE` locking; Firebase RTDB provides WebSocket/SSE live state synchronization across browsers.
- **Redis vs. Traditional Databases**: Redis optimizes sub-millisecond ephemeral RAM reads with TTL eviction; PostgreSQL optimizes durable disk-backed transactional storage.

### 12. Handling Database, Cache & Realtime Failures
- **Redis Unavailable**: `ioredis` uses `enableOfflineQueue: false` and `commandTimeout: 1500ms` so requests fail open immediately to PostgreSQL (`X-Cache: BYPASS`).
- **Firebase Unavailable / Timed Out**: `FirebaseService` wraps RTDB writes in a `2500ms` timeout and catches all errors after PostgreSQL `COMMIT` so inventory transactions never roll back due to notification failures.
- **PostgreSQL Unavailable**: `AllExceptionsFilter` maps connection/pool errors (`ECONNREFUSED`, `57P01`, `57P03`, `08006`, `57014`) to `503 Service Unavailable`, and `GET /api/health` reports per-service diagnostics.

---

## 5. Demonstrating DB vs. Redis Performance

1. Open **Architecture & Data Lab** (`/architecture`) in the Angular UI and click **Run DB vs Redis Benchmark** (or call `GET /api/cache/benchmark` directly).
2. Compare the three measured timings:
   - **Direct PostgreSQL Query** (`bypassCache: true`)
   - **Redis Cold Miss** (PostgreSQL query + `SET EX` population)
   - **Redis Warm Hit** (served from Redis memory)
3. Click **Flush Redis Cache** (`POST /api/cache/invalidate`) and watch the next `GET /api/products` trace in the **Request Inspector Drawer** show `X-Cache: MISS` followed by `X-Cache: HIT`.

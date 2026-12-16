# IVM — End-to-End Architecture & Day 1 Engineering Fundamentals

This document explains **why every component in this Inventory Management System exists**, **how data flows across the stack**, and **what happens behind the scenes** from the moment a user clicks a button in Angular until PostgreSQL commits a transaction.

---

## 1. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client ["Client Tier — User's Browser (http://localhost:4200)"]
        UI["Angular Standalone Components + Signals\n(Dashboard, Products, Categories, Ledger, Architecture Lab)"]
        Form["Reactive Forms + Client Validation"]
        Interceptor["HttpInterceptor\n(Captures X-Request-Id, Payload, Timing, Status)"]
        Trace["RequestTraceService & Live Inspector Drawer"]
        UI --> Form --> Interceptor
        Interceptor --> Trace
    end

    subgraph Transport ["Network & Protocol Layer"]
        HTTP["HTTP / JSON over TCP\n(DNS -> localhost / 127.0.0.1 -> Port 3000)\nCORS Preflight (OPTIONS) + Headers"]
    end

    subgraph Server ["Application Tier — NestJS Modular Monolith (http://localhost:3000/api)"]
        CORS["CORS & Global Prefix (/api)"]
        TraceInt["RequestTraceInterceptor\n(Assigns X-Request-Id & X-Response-Time-Ms)"]
        Pipe["Global ValidationPipe\n(whitelist, forbidNonWhitelisted, class-validator)"]
        Filter["AllExceptionsFilter\n(HttpException & PG Error Codes -> Uniform JSON)"]
        Ctrl["Controllers\n(Health, Dashboard, Categories, Products, StockMovements)"]
        Svc["Services & Business Rules\n(QueryRunner Transactions, Row Locking)"]
        ORM["TypeORM DataSource\n(Parameterized SQL & Entities)"]

        CORS --> TraceInt --> Pipe --> Ctrl --> Svc --> ORM
        Ctrl -.->|"On Error"| Filter
        Svc -.->|"On Error / Constraint Violation"| Filter
    end

    subgraph Data ["Data Tier — PostgreSQL 17 (localhost:5432 / ivm_db)"]
        Cat[("categories\nPK: id")]
        Prod[("products\nPK: id | FK: category_id (RESTRICT)")]
        Move[("stock_movements\nPK: id | FK: product_id (CASCADE)")]
        Cat -->|"1 : N"| Prod
        Prod -->|"1 : N"| Move
    end

    Interceptor <-->|"REST API Calls\n(GET, POST, PATCH, DELETE)"| HTTP
    HTTP <-->|"Request / Response"| CORS
    ORM <-->|"TCP + SQL\n(BEGIN / FOR UPDATE / COMMIT / ROLLBACK)"| Data
```

---

## 2. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    CATEGORIES ||--o{ PRODUCTS : "classifies (ON DELETE RESTRICT)"
    PRODUCTS ||--o{ STOCK_MOVEMENTS : "tracks changes (ON DELETE CASCADE)"

    CATEGORIES {
        uuid id PK
        varchar name UK
        varchar description
        varchar color
        timestamptz created_at
        timestamptz updated_at
    }

    PRODUCTS {
        uuid id PK
        varchar sku UK
        varchar name
        text description
        numeric price "CHECK >= 0"
        int quantity "CHECK >= 0"
        int low_stock_threshold "CHECK >= 0"
        uuid category_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    STOCK_MOVEMENTS {
        uuid id PK
        uuid product_id FK
        varchar type "IN | OUT | ADJUSTMENT"
        int quantity_change "CHECK <> 0"
        int previous_quantity "CHECK >= 0"
        int new_quantity "CHECK >= 0"
        varchar reason
        varchar reference_code
        timestamptz created_at
    }
```

---

## 3. Complete End-to-End Request Lifecycle (Example: Stock Out Adjustment)

When a user deducts 5 units from a product in the Angular UI:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Angular as Angular Modal & Service
    participant Inter as RequestInspectorInterceptor
    participant NestPipe as NestJS ValidationPipe
    participant Ctrl as StockMovementsController
    participant Svc as StockMovementsService
    participant QR as TypeORM QueryRunner
    participant PG as PostgreSQL 17

    User->>Angular: Click "Confirm Adjustment" (type=OUT, amount=5)
    Angular->>Inter: HttpClient.post('/api/products/:id/stock-adjustments', body)
    Note over Inter: Browser checks CORS if cross-origin (preflight OPTIONS if needed)
    Inter->>NestPipe: POST /api/products/:id/stock-adjustments (JSON)
    NestPipe->>NestPipe: Strip unknown keys & validate AdjustStockDto
    alt Invalid DTO (e.g., amount <= 0 or missing reason)
        NestPipe-->>Inter: 400 Bad Request { statusCode: 400, details: [...] }
    end
    NestPipe->>Ctrl: Validated DTO + ParseUUIDPipe(id)
    Ctrl->>Svc: adjustStock(id, dto)
    Svc->>QR: connect() + startTransaction('READ COMMITTED')
    QR->>PG: BEGIN
    QR->>PG: SELECT * FROM products WHERE id = $1 FOR UPDATE
    alt Product does not exist
        PG-->>QR: Empty result
        QR->>PG: ROLLBACK
        Svc-->>Inter: 404 Not Found
    else quantity - 5 < 0
        QR->>PG: ROLLBACK
        Svc-->>Inter: 409 Conflict ("Insufficient stock")
    else Sufficient stock
        QR->>PG: UPDATE products SET quantity = quantity - 5 WHERE id = $1
        QR->>PG: INSERT INTO stock_movements (...) VALUES (...)
        QR->>PG: COMMIT
        PG-->>QR: Committed rows
        Svc-->>Inter: 201 Created { product, movement, transactionTrace }
    end
    Inter->>Angular: Record live trace entry & update Signals / Toast
```

---

## 4. Day 1 Engineering Fundamentals Reference

### 4.1 Client-Server Architecture
- **Client (Angular SPA)**: Runs in the user's browser (`http://localhost:4200`). Responsible for rendering UI, managing temporary view state (Signals), client-side input feedback, and dispatching asynchronous HTTP calls. **Never trusted for security or data integrity.**
- **Server (NestJS API)**: Runs on Node.js (`http://localhost:3000`). Enforces validation, business rules, concurrency control, and error formatting, acting as the single gatekeeper to the database.
- **Database (PostgreSQL)**: Runs as an independent process (`localhost:5432`). Guarantees persistence, relational constraints, and concurrent transaction safety.
- **CORS (Cross-Origin Resource Sharing)**: Because port `4200` and port `3000` are different origins (`scheme + host + port`), the browser enforces the Same-Origin Policy unless NestJS explicitly responds with `Access-Control-Allow-Origin: http://localhost:4200`.

### 4.2 HTTP, HTTPS, DNS, and APIs
- **DNS (Domain Name System)**: Translates human-readable hostnames (`api.inventory.com` -> IP address, or `localhost` -> `127.0.0.1` via OS loopback/hosts) before a TCP connection can open.
- **HTTP vs HTTPS**: HTTP sends plain text over TCP; HTTPS wraps HTTP inside TLS (Transport Layer Security), encrypting payloads, verifying server identity via X.509 certificates, and preventing tampering. Locally we use HTTP for fast dev iteration; in production a reverse proxy (Nginx / ALB / Cloudflare) terminates HTTPS on port `443` and forwards to NestJS.
- **API (Application Programming Interface)**: A formal contract specifying endpoints, schemas, and error formats between client and server.

### 4.3 REST APIs and Request/Response Lifecycle
REST models domain concepts as **resources** identified by nouns (`/api/products`, `/api/categories`, `/api/stock-movements`) manipulated using standard HTTP verbs.
Inside NestJS, every request traverses a deterministic pipeline:
1. **CORS / Express Middleware** -> parses JSON body and headers.
2. **Interceptors (Inbound)** -> `RequestTraceInterceptor` generates `X-Request-Id` and starts a timer.
3. **Pipes** -> `ParseUUIDPipe` validates URL params; `ValidationPipe` validates & strips DTOs.
4. **Controller** -> extracts validated params/body and delegates to Service.
5. **Service + TypeORM** -> enforces business rules and executes SQL / ACID transactions.
6. **Interceptors (Outbound)** / **Exception Filter** -> attaches `X-Response-Time-Ms` or formats `4xx`/`5xx` errors consistently.

### 4.4 HTTP Methods and Status Codes in IVM
| Method | Endpoint | Purpose | Success Code | Error Codes |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/products` | List & filter products (safe, idempotent) | `200 OK` | `400` (bad query param) |
| `GET` | `/api/products/:id` | Fetch single product + recent movements | `200 OK` | `400` (bad UUID), `404` |
| `POST` | `/api/products` | Create product + opening movement | `201 Created` | `400`, `404` (category), `409` (dup SKU) |
| `PATCH` | `/api/products/:id` | Partial metadata update (`quantity` blocked) | `200 OK` | `400`, `404`, `409` |
| `DELETE` | `/api/products/:id` | Delete product (cascades movements) | `204 No Content` | `400`, `404` |
| `DELETE` | `/api/categories/:id` | Delete empty category | `204 No Content` | `404`, `409` (`ON DELETE RESTRICT`) |
| `POST` | `/api/products/:id/stock-adjustments` | Atomic stock `IN` / `OUT` / `ADJUSTMENT` | `201 Created` | `400`, `404`, `409` (insufficient stock) |

### 4.5 Monolith vs Microservices
- **IVM is a Modular Monolith**: One deployable NestJS process organized into cleanly isolated modules (`CategoriesModule`, `ProductsModule`, `StockMovementsModule`, `DashboardModule`).
- **Why start here?** Zero network latency between modules, simple local debugging, and **native ACID database transactions** across tables (`products` + `stock_movements`).
- **When move to Microservices?** Only when independent scaling, separate team ownership, or isolated failure domains outweigh distributed transaction complexity (Sagas/Outbox pattern) and operational overhead.

### 4.6 Stateless vs Stateful Applications
- **NestJS API is Stateless**: Each HTTP request carries all information needed to process it. No user inventory state is stored in Node.js memory—if you run 5 NestJS instances behind a load balancer, any instance can handle any request identically.
- **PostgreSQL is Stateful**: Durable state lives in PostgreSQL tables on disk (Write-Ahead Log + heap tables). Angular also holds ephemeral UI state (filters, modal open/close, live inspector trace log) in memory.

### 4.7 Database Fundamentals, Primary Keys & Foreign Keys
- **Primary Key (PK)**: Uniquely identifies every row (`id UUID`). Never reused.
- **Foreign Key (FK)**: Enforces referential integrity between tables so orphaned or broken references cannot exist:
  - `products.category_id -> categories.id ON DELETE RESTRICT`: PostgreSQL blocks deleting a category that still contains products (demonstrated live in the Categories UI -> `409 Conflict`).
  - `stock_movements.product_id -> products.id ON DELETE CASCADE`: Deleting a product cleanly removes its movement audit entries in the same SQL statement.
- **Check & Unique Constraints**: `CHECK (quantity >= 0)` guarantees negative stock is impossible even if application code had a bug; `UNIQUE (sku)` prevents duplicate SKU creation under concurrent requests.

### 4.8 Database Transactions and ACID Properties
Every stock adjustment in `StockMovementsService` wraps two dependent writes (`UPDATE products` + `INSERT INTO stock_movements`) inside one PostgreSQL transaction (`QueryRunner`):
- **Atomicity (All or Nothing)**: Either both the product's new `quantity` AND the `stock_movements` ledger entry commit together, or `ROLLBACK` undoes everything on failure.
- **Consistency (Valid State -> Valid State)**: `CHECK (quantity >= 0)`, FK constraints, and business rules (`newQuantity >= 0`) guarantee stock can never go negative or drift from the ledger.
- **Isolation (`SELECT ... FOR UPDATE`)**: Pessimistic row locking ensures two simultaneous `OUT` requests for the same SKU serialize cleanly on that product row instead of overwriting each other's balance (preventing lost updates / race conditions).
- **Durability (Committed = Permanent)**: Once PostgreSQL returns `COMMIT` (flushed to its Write-Ahead Log / WAL), the updated stock balance survives crashes and restarts.

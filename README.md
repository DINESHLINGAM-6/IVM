# IVM — Inventory Management System

A full-stack **Inventory Management System** built with **Angular**, **NestJS**, **PostgreSQL 17**, **Redis**, **Firebase Realtime Database**, **RabbitMQ**, and **Keycloak (OIDC/RBAC)** to demonstrate production-grade relational modeling, ACID transactions, read caching, real-time synchronization, identity management, and event-driven asynchronous order processing.

## Project Structure

```text
IVM/
├── backend/                # NestJS REST API, TypeORM, Redis cache-aside, Firebase RTDB sync, RabbitMQ, OIDC JWT/RBAC
│   ├── src/                # Modules: auth, categories, products, stock-movements, orders, consumers, messaging, dashboard, redis, firebase, health
│   └── test/               # E2E test suite
├── frontend/               # Angular 21 standalone SPA (Signals, Tailwind CSS, Orders & Event Pipeline, Live Sync)
├── docker/                 # Container definitions for supporting infrastructure
│   ├── keycloak/           # Keycloak Dockerfile
│   ├── rabbitmq/           # RabbitMQ (with Management UI) Dockerfile
│   └── redis/              # Redis Dockerfile
├── docs/
│   ├── architecture.md                   # Day 1: End-to-end architecture & relational fundamentals
│   ├── day2-iam-architecture.md          # Day 2: Keycloak OIDC + PKCE & NestJS RBAC flow
│   ├── day3-data-caching-architecture.md # Day 3: PostgreSQL + Redis + Firebase RTDB architecture
│   ├── day4-event-driven-architecture.md # Day 4: Orders, RabbitMQ, Outbox, Idempotency & DLQ
│   ├── IVM-Technical-Documentation.md    # Full technical reference
│   └── schema.sql                        # Explicit PostgreSQL 17 DDL (PKs, FKs, CHECK constraints, indexes)
└── docker-compose.yml      # Local Redis, Keycloak & RabbitMQ containers with persistent volumes
```

## Features

- **Product & Category Management**: Search, filter by category/stock health, sort, paginate, create, edit metadata (`SELECT ... FOR UPDATE` row locking), and delete with PostgreSQL `ON DELETE RESTRICT` / `ON DELETE CASCADE` integrity.
- **Atomic Stock Adjustments**: `IN`, `OUT`, and `ADJUSTMENT` workflows inside PostgreSQL `READ COMMITTED` transactions with immutable `stock_movements` audit records.
- **Asynchronous Order Processing (Event-Driven)**: Order creation writes `orders`, `order_items`, and `outbox_events` (`ORDER_PLACED`) in one atomic transaction. `OutboxRelayService` publishes to RabbitMQ topic exchange `ivm.events`, fanning out to independent **Inventory** and **Notification** consumers with idempotency (`processed_events`), TTL retry queues, Dead Letter Queues (`dead_letter_events`), consumer pause/resume, and duplicate replay demos.
- **Keycloak IAM & RBAC**: OIDC Authorization Code + PKCE login in Angular, RS256 JWKS verification in NestJS, and `Admin` / `Manager` / `Employee` role enforcement.
- **Redis Cache-Aside & Benchmark**: TTL-based read caching (`products:item:<id>`, `products:list:<hash>`, `categories:list`, `dashboard:summary`), post-commit `SCAN` invalidation, fail-open PostgreSQL fallback, and DB vs. Redis latency benchmarking (`GET /api/cache/benchmark`).
- **Firebase Realtime Database Sync**: Post-commit live inventory push to Firebase RTDB + SSE fallback (`/api/realtime/stream`) for multi-tab live updates.
- **Live Request Lifecycle & Architecture Lab**: In-app Request Inspector drawer (`X-Request-Id`, `X-Cache`, `X-Data-Source`, SQL transaction steps) and interactive Architecture & Data Lab.

## Quick Start

### 1. Infrastructure (PostgreSQL 17 + Redis + Keycloak + RabbitMQ)
Create the `ivm_db` database in PostgreSQL 17, configure `backend/.env` from `backend/.env.example`, and start Redis, Keycloak, and RabbitMQ:
```bash
docker compose up -d --build
```
- **Redis**: `localhost:6379`
- **Keycloak**: `http://localhost:8080` (`admin` / `admin`)
- **RabbitMQ AMQP**: `localhost:5672` | **Management UI**: `http://localhost:15672` (`guest` / `guest`)

### 2. Backend (NestJS on `http://localhost:3000/api`)
```bash
cd backend
npm install
npm run start:dev
```
Starter categories, products, and initial stock movements auto-seed when the database is empty (`AUTO_SEED=true`).

### 3. Frontend (Angular on `http://localhost:4200`)
```bash
cd frontend
npm install
npm start
```

## Documentation
- [End-to-End Architecture & Day 1 Fundamentals](./docs/architecture.md)
- [Day 2 IAM Architecture & Keycloak Flow](./docs/day2-iam-architecture.md)
- [Day 3 Data, Caching & Realtime Sync Architecture](./docs/day3-data-caching-architecture.md)
- [Day 4 Event-Driven Order Processing & RabbitMQ](./docs/day4-event-driven-architecture.md)
- [PostgreSQL Schema DDL](./docs/schema.sql)

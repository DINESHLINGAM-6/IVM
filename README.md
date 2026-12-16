# IVM — Inventory Management Application

A full-stack **Inventory Management System** built strictly with **Angular**, **NestJS**, and **PostgreSQL 17** to demonstrate end-to-end software architecture, relational database modeling, ACID transactions, and REST API design.

## Project Structure

```text
IVM/
├── backend/       # NestJS REST API, TypeORM entities, DTO validation, ACID stock transactions
├── frontend/      # Angular standalone SPA (Signals + Tailwind CSS + Live Request Inspector)
└── docs/
    ├── architecture.md   # End-to-end diagrams & Day 1 engineering fundamentals guide
    └── schema.sql        # Explicit PostgreSQL 17 DDL (PKs, FKs, CHECK constraints, indexes)
```

## Features

- **Product CRUD**: Search, filter by category/stock health, sort, paginate, create, edit metadata (with strict DTO validation), and delete.
- **Category Management**: Create, update, color-code, view aggregated stock metrics, and test PostgreSQL `ON DELETE RESTRICT` integrity (`409 Conflict` when products reference a category).
- **Atomic Stock Adjustments**: `IN`, `OUT`, and `ADJUSTMENT` (cycle count) workflows executed inside PostgreSQL transactions with `SELECT ... FOR UPDATE` row locking and immutable `stock_movements` audit records.
- **Live Request Lifecycle & Architecture Inspector**: Toggleable in-app drawer capturing real-time HTTP methods, URLs, status codes, timing, JSON payloads/errors, and executed SQL transaction steps, paired with an interactive Architecture Lab page.

## Quick Start

### 1. Database (PostgreSQL 17)
Create the `ivm_db` database (or run `docs/schema.sql`) and configure `backend/.env` from `backend/.env.example`:
```sql
CREATE DATABASE ivm_db;
```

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
- [PostgreSQL Schema DDL](./docs/schema.sql)

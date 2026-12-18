-- =============================================================================
-- Inventory Management Application (IVM) - PostgreSQL 17 Schema
-- =============================================================================
-- Demonstrates:
--   1. Primary Keys (UUID with gen_random_uuid())
--   2. Unique Constraints (categories.name, products.sku)
--   3. Foreign Keys with explicit referential actions:
--        - products.category_id -> categories.id ON DELETE RESTRICT
--        - stock_movements.product_id -> products.id ON DELETE CASCADE
--   4. Domain integrity CHECK constraints (non-negative price, stock, delta != 0)
--   5. Indexes for query & join performance
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Categories Table (Parent in 1:N relationship with products)
CREATE TABLE IF NOT EXISTS categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        VARCHAR(80)  NOT NULL UNIQUE,
    description VARCHAR(255) NULL,
    color       VARCHAR(20)  NOT NULL DEFAULT '#6366f1',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 2. Products Table (Child of categories, Parent of stock_movements)
CREATE TABLE IF NOT EXISTS products (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku                 VARCHAR(50)    NOT NULL UNIQUE,
    name                VARCHAR(140)   NOT NULL,
    description         TEXT           NULL,
    price               NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
    quantity            INTEGER        NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    low_stock_threshold INTEGER        NOT NULL DEFAULT 10 CHECK (low_stock_threshold >= 0),
    category_id         UUID           NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    created_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- 3. Stock Movements Table (Immutable ACID audit ledger for stock changes)
CREATE TABLE IF NOT EXISTS stock_movements (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id        UUID         NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    type              VARCHAR(20)  NOT NULL CHECK (type IN ('IN', 'OUT', 'ADJUSTMENT')),
    quantity_change   INTEGER      NOT NULL CHECK (quantity_change <> 0),
    previous_quantity INTEGER      NOT NULL CHECK (previous_quantity >= 0),
    new_quantity      INTEGER      NOT NULL CHECK (new_quantity >= 0),
    reason            VARCHAR(255) NOT NULL,
    reference_code    VARCHAR(64)  NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Indexes for fast filtering, sorting, and foreign-key lookups
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products (category_id);
CREATE INDEX IF NOT EXISTS idx_products_name ON products (name);
CREATE INDEX IF NOT EXISTS idx_products_quantity ON products (quantity);
CREATE INDEX IF NOT EXISTS idx_products_updated_at ON products (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_category_quantity ON products (category_id, quantity);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product_created
    ON stock_movements (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created_at
    ON stock_movements (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_type
    ON stock_movements (type);

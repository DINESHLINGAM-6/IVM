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

-- =============================================================================
-- Day 4: Asynchronous Order Processing & Event-Driven Architecture Tables
-- =============================================================================

-- 4. Orders Table (Aggregate Root for Order Processing)
CREATE TABLE IF NOT EXISTS orders (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number        VARCHAR(40)    NOT NULL UNIQUE,
    customer_name       VARCHAR(120)   NOT NULL,
    customer_email      VARCHAR(180)   NOT NULL,
    status              VARCHAR(30)    NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'CONFIRMED', 'INSUFFICIENT_STOCK', 'CANCELLED')),
    inventory_status    VARCHAR(30)    NOT NULL DEFAULT 'PENDING'
        CHECK (inventory_status IN ('PENDING', 'RESERVED', 'FAILED')),
    notification_status VARCHAR(30)    NOT NULL DEFAULT 'PENDING'
        CHECK (notification_status IN ('PENDING', 'SENT', 'FAILED')),
    total_amount        NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    notes               VARCHAR(255)   NULL,
    failure_reason      VARCHAR(255)   NULL,
    created_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- 5. Order Items Table (Line-item snapshots per order)
CREATE TABLE IF NOT EXISTS order_items (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id     UUID           NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id   UUID           NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    product_sku  VARCHAR(50)    NOT NULL,
    product_name VARCHAR(140)   NOT NULL,
    unit_price   NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    quantity     INTEGER        NOT NULL CHECK (quantity > 0),
    line_total   NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0)
);

-- 6. Transactional Outbox Table (Reliable Event Publishing)
CREATE TABLE IF NOT EXISTS outbox_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    aggregate_type  VARCHAR(50)  NOT NULL,
    aggregate_id    UUID         NOT NULL,
    event_type      VARCHAR(80)  NOT NULL,
    routing_key     VARCHAR(100) NOT NULL,
    payload         JSONB        NOT NULL,
    status          VARCHAR(20)  NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),
    attempts        INTEGER      NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts    INTEGER      NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    last_error      TEXT         NULL,
    next_attempt_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    published_at    TIMESTAMPTZ  NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 7. Processed Events Table (Consumer Idempotency Ledger)
CREATE TABLE IF NOT EXISTS processed_events (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    consumer_name VARCHAR(80)  NOT NULL,
    event_id      UUID         NOT NULL,
    event_type    VARCHAR(80)  NOT NULL,
    routing_key   VARCHAR(100) NOT NULL,
    outcome       VARCHAR(30)  NOT NULL DEFAULT 'PROCESSED',
    processed_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_processed_events_consumer_event UNIQUE (consumer_name, event_id)
);

-- 8. Order Notifications Table (Notification Consumer Output / Audit Log)
CREATE TABLE IF NOT EXISTS order_notifications (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id          UUID         NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    event_id          UUID         NOT NULL,
    recipient_email   VARCHAR(180) NOT NULL,
    recipient_name    VARCHAR(120) NOT NULL,
    notification_type VARCHAR(50)  NOT NULL,
    subject           VARCHAR(200) NOT NULL,
    message           TEXT         NOT NULL,
    status            VARCHAR(20)  NOT NULL DEFAULT 'SENT'
        CHECK (status IN ('SENT', 'FAILED')),
    attempt_count     INTEGER      NOT NULL DEFAULT 1 CHECK (attempt_count > 0),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_order_notifications_order_type UNIQUE (order_id, notification_type)
);

-- 9. Dead Letter Events Table (DLQ Persistence & Replay Audit)
CREATE TABLE IF NOT EXISTS dead_letter_events (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id      UUID         NOT NULL,
    queue_name    VARCHAR(120) NOT NULL,
    consumer_name VARCHAR(80)  NOT NULL,
    event_type    VARCHAR(80)  NOT NULL,
    routing_key   VARCHAR(100) NOT NULL,
    payload       JSONB        NOT NULL,
    error_message TEXT         NOT NULL,
    retry_count   INTEGER      NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    status        VARCHAR(20)  NOT NULL DEFAULT 'DEAD'
        CHECK (status IN ('DEAD', 'REQUEUED', 'RESOLVED')),
    failed_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    requeued_at   TIMESTAMPTZ  NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer_email ON orders (customer_email);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items (product_id);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox_events (status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS idx_processed_events_event_id ON processed_events (event_id);
CREATE INDEX IF NOT EXISTS idx_order_notifications_order_id ON order_notifications (order_id);
CREATE INDEX IF NOT EXISTS idx_dead_letter_events_status ON dead_letter_events (status, failed_at DESC);

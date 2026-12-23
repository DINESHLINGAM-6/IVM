# IVM — Day 4 Architecture: Event-Driven Order Processing (RabbitMQ + Transactional Outbox)

This document explains how **IVM** processes orders asynchronously using **NestJS**, **PostgreSQL 17**, **RabbitMQ**, **Redis**, **Firebase Realtime Database**, and **Angular**.

---

## 1. Complete Event-Driven Architecture Diagram

```mermaid
flowchart TB
    subgraph Client ["Angular SPA (:4200)"]
        UI["Orders & Async Processing UI\n(Order Form, Event Pipeline Tab, DLQ & Replay)"]
    end

    subgraph API ["Orders Service (NestJS :3000/api)"]
        OrdSvc["OrdersService.create()\n(Atomic READ COMMITTED Tx)"]
        Relay["OutboxRelayService\n(FOR UPDATE SKIP LOCKED poller)"]
    end

    subgraph PG ["PostgreSQL 17 (:5432 / ivm_db)"]
        Orders[("orders & order_items")]
        Outbox[("outbox_events\n(PENDING -> PUBLISHED)")]
        Processed[("processed_events\nUNIQUE(consumer, event_id)")]
        Products[("products & stock_movements")]
        NotifyDB[("order_notifications")]
        DlqDB[("dead_letter_events")]
    end

    subgraph RMQ ["RabbitMQ Broker (:5672 | UI :15672)"]
        EX{{"Topic Exchange:\nivm.events"}}
        DLX{{"Direct DLX:\nivm.dlx"}}

        InvQ["inventory.order-placed.q\n(bind: order.placed)"]
        InvRetry["inventory.order-placed.retry.q\n(TTL 5s -> retry.inventory.order-placed)"]
        InvDLQ["inventory.order-placed.dlq"]

        NotifQ["notification.order-events.q\n(bind: order.placed, order.confirmed, order.failed)"]
        NotifRetry["notification.order-events.retry.q\n(TTL 5s -> retry.notification.order-events)"]
        NotifDLQ["notification.order-events.dlq"]

        EX -->|"order.placed"| InvQ
        EX -->|"order.placed / confirmed / failed"| NotifQ
        InvRetry -.->|"TTL expire"| EX
        NotifRetry -.->|"TTL expire"| EX
        DLX --> InvDLQ
        DLX --> NotifDLQ
    end

    subgraph Consumers ["Independent Async Consumers"]
        InvC["InventoryEventConsumer\n(Stock deduction + FOR UPDATE)"]
        NotifC["NotificationEventConsumer\n(Order confirmation & failure alerts)"]
    end

    subgraph CacheRT ["Cache & Live Sync (Day 3)"]
        Redis["Redis (:6379)\nInvalidate after commit"]
        FB["Firebase RTDB\nPush live stock update"]
    end

    UI -->|"POST /api/orders"| OrdSvc
    OrdSvc -->|"1. Single ACID Tx"| Orders
    OrdSvc -->|"1. Single ACID Tx"| Outbox
    OrdSvc -->|"2. 201 Created (PENDING)"| UI
    Relay -->|"3. Claim PENDING rows"| Outbox
    Relay -->|"4. Publish w/ confirms"| EX
    InvQ -->|"manual ack"| InvC
    NotifQ -->|"manual ack"| NotifC
    InvC -->|"Idempotency check"| Processed
    InvC -->|"Deduct stock & emit follow-up event"| Products
    InvC -->|"ORDER_CONFIRMED / ORDER_FAILED"| Outbox
    InvC -->|"Invalidate"| Redis
    InvC -->|"Sync"| FB
    NotifC -->|"Idempotency check"| Processed
    NotifC -->|"Save confirmation"| NotifyDB
    InvC -.->|"Transient failure (< maxRetries)"| InvRetry
    NotifC -.->|"Transient failure (< maxRetries)"| NotifRetry
    InvC -.->|"Exhausted retries"| DLX
    NotifC -.->|"Exhausted retries"| DLX
    InvC -.->|"Audit"| DlqDB
    NotifC -.->|"Audit"| DlqDB
```

---

## 2. Transactional Outbox Pattern (Solving the Dual-Write Problem)

If `OrdersService` committed the order to PostgreSQL and then called `rabbitMq.publish()` directly:
- **Crash between DB commit and publish** → Order exists forever as `PENDING`, stock is never deducted!
- **Publish succeeds, DB commit rolls back** → Ghost event deducts stock for an order that does not exist!

**Our solution**: Write `orders`, `order_items`, and `outbox_events` inside **one** PostgreSQL transaction (`OrdersService.create`). `OutboxRelayService` polls `outbox_events` using `SELECT ... FOR UPDATE SKIP LOCKED`, publishes with RabbitMQ publisher confirms, and marks the row `PUBLISHED` only after the broker confirms receipt.

```mermaid
sequenceDiagram
    autonumber
    participant UI as Angular Client
    participant API as OrdersService
    participant PG as PostgreSQL
    participant Relay as OutboxRelayService
    participant RMQ as RabbitMQ

    UI->>API: POST /api/orders
    API->>PG: BEGIN TRANSACTION
    API->>PG: INSERT orders (PENDING) + order_items
    API->>PG: INSERT outbox_events (ORDER_PLACED, PENDING)
    API->>PG: COMMIT
    API-->>UI: 201 Created (Immediate, non-blocking)
    Relay->>PG: SELECT ... FROM outbox_events FOR UPDATE SKIP LOCKED
    Relay->>RMQ: PUBLISH order.placed (confirm)
    RMQ-->>Relay: Broker ACK
    Relay->>PG: UPDATE outbox_events SET status = 'PUBLISHED'
```

---

## 3. Idempotency & Duplicate Event Delivery

RabbitMQ provides **at-least-once delivery**: network drops or consumer restarts before `ack` can cause the same message to arrive twice.

Both consumers enforce **idempotency inside the same PostgreSQL transaction** as their business write using `processed_events`:
- Constraint: `UNIQUE (consumer_name, event_id)`
- If `event_id` already exists for that consumer → skip business logic, `commit`, and `ack`.
- Even if two workers race on the exact same `event_id`, PostgreSQL rejects the second insert with error `23505`, rolling back the duplicate stock deduction safely.

---

## 4. Retry Mechanism & Dead Letter Queue (DLQ)

1. Consumers run with `noAck: false` (manual acknowledgements).
2. On error, `RabbitMqService` inspects the `x-retry-count` header:
   - If `x-retry-count < RABBITMQ_MAX_RETRIES` (default `3`): publishes to that consumer's dedicated **retry queue** (`*.retry.q`) with `x-message-ttl: 5000ms` and `ack`s the original message. After 5s, RabbitMQ dead-letters the message back to **only the failed consumer's queue** via a unique retry routing key.
   - If retries are exhausted: publishes to `ivm.dlx` → `*.dlq`, writes an audit row in `dead_letter_events`, and `ack`s the original message so poison messages never stall the queue.
3. Operators can fix the root cause and click **Requeue to Consumer** (`POST /api/events/dlq/:id/requeue`).

---

## 5. Event Contracts

All messages use a versioned JSON envelope defined in [event-contracts.ts](../backend/src/messaging/event-contracts.ts):

| Event Type | Routing Key | Producer | Consumers |
| :--- | :--- | :--- | :--- |
| `ORDER_PLACED` | `order.placed` | `orders-service` | `inventory.order-consumer`, `notification.order-consumer` |
| `ORDER_CONFIRMED` | `order.confirmed` | `inventory.order-consumer` | `notification.order-consumer` |
| `ORDER_FAILED` | `order.failed` | `inventory.order-consumer` | `notification.order-consumer` |

---

## 6. Day 4 Fundamental Concepts Revision

- **Synchronous vs. Asynchronous**: Sync HTTP blocks the caller until every step finishes; async event publishing returns `201 Created` immediately while background consumers process work independently.
- **Blocking vs. Non-Blocking**: Order creation does not wait on email SMTP or multi-row inventory locking.
- **Events vs. Commands**: A **command** asks a specific service to do something (`ReserveStock`); an **event** records an immutable fact that happened (`ORDER_PLACED`) that zero or many consumers can react to.
- **Topic Exchange, Routing Keys & Bindings**: `ivm.events` routes `order.placed` to *both* `inventory.order-placed.q` and `notification.order-events.q` (Pub/Sub fan-out), while `order.confirmed` / `order.failed` route only to notifications.
- **At-most-once vs. At-least-once Delivery**: Publisher confirms + manual ACKs give **at-least-once** delivery; pairing with `processed_events` achieves **effectively-once** business outcomes.
- **Eventual Consistency**: An order begins as `PENDING` and converges to `CONFIRMED` (or `INSUFFICIENT_STOCK`) with `notificationStatus = SENT` shortly after commit.
- **Failure Isolation**: Pausing or breaking the Notification Consumer never prevents orders from being created or inventory from being updated.

---

## 7. Live Failure & Reliability Demonstrations

Open **Orders → Event Pipeline** (`http://localhost:4200/orders`):
1. **Consumer Offline Demo**: Click **Pause Consumer (Offline)** on *Inventory Consumer*, place an order → order stays `PENDING` and messages buffer inside `inventory.order-placed.q`. Click **Resume Consumer** → queue drains and order becomes `CONFIRMED`.
2. **Notification Failure → Retry → DLQ Demo**: Click **Simulate Failure** on *Email Outage*, place an order → order **still confirms** and stock **still deducts**, while the notification retries 3 times (5s TTL each) and lands in **Dead Letter Queue (DLQ)**. Click **Restore Notification Service**, then **Requeue to Consumer**.
3. **Idempotency / Duplicate Replay Demo**: Click **Replay Duplicate** on any `PUBLISHED` outbox event → broker delivers the exact same `eventId`, `InventoryEventConsumer` detects it in `processed_events`, and stock is **not** deducted twice.
4. **Broker Outage Demo**: Stop `ivm-rabbitmq`, place an order → API still returns `201 Created` and stores `ORDER_PLACED` as `PENDING` in `outbox_events`. Restart RabbitMQ → `OutboxRelayService` automatically publishes and drains all pending events.

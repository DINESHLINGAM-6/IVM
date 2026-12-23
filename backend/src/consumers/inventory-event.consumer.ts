import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { FirebaseService } from '../firebase/firebase.service';
import {
  CONSUMER_NAMES,
  DomainEvent,
  EVENT_ROUTING_KEYS,
  OrderConfirmedPayload,
  OrderEventType,
  OrderFailedPayload,
  OrderPlacedPayload,
  RABBITMQ_TOPOLOGY,
} from '../messaging/event-contracts';
import { OutboxEvent, OutboxStatus } from '../messaging/outbox-event.entity';
import { OutboxRelayService } from '../messaging/outbox-relay.service';
import { ProcessedEvent } from '../messaging/processed-event.entity';
import { RabbitMqService } from '../messaging/rabbitmq.service';
import { Order, OrderInventoryStatus, OrderStatus } from '../orders/order.entity';
import { Product } from '../products/product.entity';
import { RedisService } from '../redis/redis.service';
import {
  StockMovement,
  StockMovementType,
} from '../stock-movements/stock-movement.entity';

/**
 * Asynchronous Inventory Consumer.
 *
 * Consumes `ORDER_PLACED` events from RabbitMQ (`inventory.order-placed.q`)
 * and adjusts stock inside an atomic, idempotent PostgreSQL transaction:
 *  - Deduplicates via `processed_events` UNIQUE (consumer_name, event_id)
 *  - Locks product rows in sorted ID order to prevent deadlocks
 *  - Writes `stock_movements` audit rows + follow-up `ORDER_CONFIRMED` or
 *    `ORDER_FAILED` outbox events in the same commit
 */
@Injectable()
export class InventoryEventConsumer implements OnModuleInit {
  private readonly logger = new Logger(InventoryEventConsumer.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly rabbitMq: RabbitMqService,
    @Optional() private readonly outboxRelay?: OutboxRelayService,
    @Optional() private readonly redisService?: RedisService,
    @Optional() private readonly firebaseService?: FirebaseService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbitMq.registerConsumer({
      consumerName: CONSUMER_NAMES.INVENTORY,
      queueName: RABBITMQ_TOPOLOGY.INVENTORY_QUEUE,
      retryQueueName: RABBITMQ_TOPOLOGY.INVENTORY_RETRY_QUEUE,
      retryRoutingKey: RABBITMQ_TOPOLOGY.INVENTORY_RETRY_ROUTING_KEY,
      dlqName: RABBITMQ_TOPOLOGY.INVENTORY_DLQ,
      dlqRoutingKey: RABBITMQ_TOPOLOGY.INVENTORY_DLQ_ROUTING_KEY,
      handler: async (event, attempt) => {
        await this.processEvent(event, attempt);
      },
    });
  }

  async processEvent(
    rawEvent: DomainEvent,
    attempt = 1,
  ): Promise<{ outcome: string; duplicate?: boolean }> {
    if (rawEvent.eventType !== OrderEventType.ORDER_PLACED) {
      return { outcome: 'IGNORED_EVENT_TYPE' };
    }

    const event = rawEvent as DomainEvent<OrderPlacedPayload>;
    const payload = event.payload;
    const queryRunner = this.dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');

    const postCommitProducts: Array<{
      product: Product;
      previousQuantity: number;
      quantityChange: number;
    }> = [];
    let outcome = 'RESERVED';

    try {
      // 1. Idempotency check inside the transaction
      const existing = await queryRunner.manager.findOne(ProcessedEvent, {
        where: {
          consumerName: CONSUMER_NAMES.INVENTORY,
          eventId: event.eventId,
        },
      });
      if (existing) {
        await queryRunner.commitTransaction();
        this.logger.log(
          `[Idempotency] Skipped duplicate ORDER_PLACED event=${event.eventId} for order=${payload.orderNumber} (already ${existing.outcome})`,
        );
        return { outcome: existing.outcome, duplicate: true };
      }

      // 2. Load & lock order
      const order = await queryRunner.manager
        .createQueryBuilder(Order, 'o')
        .setLock('pessimistic_write')
        .where('o.id = :id', { id: payload.orderId })
        .getOne();

      if (!order) {
        throw new Error(`Order "${payload.orderId}" not found for ORDER_PLACED event.`);
      }

      if (order.status === OrderStatus.CANCELLED) {
        outcome = 'SKIPPED_CANCELLED';
        await queryRunner.manager.save(
          ProcessedEvent,
          queryRunner.manager.create(ProcessedEvent, {
            consumerName: CONSUMER_NAMES.INVENTORY,
            eventId: event.eventId,
            eventType: event.eventType,
            routingKey: event.routingKey,
            outcome,
          }),
        );
        await queryRunner.commitTransaction();
        return { outcome };
      }

      // 3. Sort items by productId so concurrent multi-item orders lock in the same order (deadlock prevention)
      const sortedItems = [...payload.items].sort((a, b) =>
        a.productId.localeCompare(b.productId),
      );

      const lockedProducts = new Map<string, Product>();
      for (const item of sortedItems) {
        const product = await queryRunner.manager
          .createQueryBuilder(Product, 'p')
          .setLock('pessimistic_write')
          .where('p.id = :id', { id: item.productId })
          .getOne();

        if (!product) {
          throw new Error(
            `Product "${item.productId}" (${item.sku}) missing while reserving order ${payload.orderNumber}.`,
          );
        }
        lockedProducts.set(item.productId, product);
      }

      // 4. Validate stock availability for EVERY line item before mutating any row
      const shortages: string[] = [];
      for (const item of sortedItems) {
        const product = lockedProducts.get(item.productId)!;
        if (product.quantity < item.quantity) {
          shortages.push(
            `${product.sku} (available ${product.quantity}, requested ${item.quantity})`,
          );
        }
      }

      if (shortages.length > 0) {
        outcome = 'INSUFFICIENT_STOCK';
        const reason = `Insufficient stock: ${shortages.join('; ')}`;
        order.status = OrderStatus.INSUFFICIENT_STOCK;
        order.inventoryStatus = OrderInventoryStatus.FAILED;
        order.failureReason = reason.slice(0, 255);
        await queryRunner.manager.save(Order, order);

        const failedEventId = randomUUID();
        const failedEnvelope: DomainEvent<OrderFailedPayload> = {
          eventId: failedEventId,
          eventType: OrderEventType.ORDER_FAILED,
          eventVersion: 1,
          routingKey: EVENT_ROUTING_KEYS.ORDER_FAILED,
          occurredAt: new Date().toISOString(),
          correlationId: event.correlationId,
          producer: CONSUMER_NAMES.INVENTORY,
          payload: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            customerEmail: order.customerEmail,
            totalAmount: Number(order.totalAmount),
            reason,
            failedAt: new Date().toISOString(),
          },
        };

        await queryRunner.manager.save(
          OutboxEvent,
          queryRunner.manager.create(OutboxEvent, {
            id: failedEventId,
            aggregateType: 'Order',
            aggregateId: order.id,
            eventType: OrderEventType.ORDER_FAILED,
            routingKey: EVENT_ROUTING_KEYS.ORDER_FAILED,
            payload: failedEnvelope,
            status: OutboxStatus.PENDING,
          }),
        );
      } else {
        const itemsReserved: OrderConfirmedPayload['itemsReserved'] = [];
        for (const item of sortedItems) {
          const product = lockedProducts.get(item.productId)!;
          const previousQuantity = product.quantity;
          const newQuantity = previousQuantity - item.quantity;

          product.quantity = newQuantity;
          await queryRunner.manager.save(Product, product);

          await queryRunner.manager.save(
            StockMovement,
            queryRunner.manager.create(StockMovement, {
              productId: product.id,
              type: StockMovementType.OUT,
              quantityChange: -item.quantity,
              previousQuantity,
              newQuantity,
              reason: `Async order reservation (${order.orderNumber})`,
              referenceCode: order.orderNumber,
            }),
          );

          itemsReserved.push({
            productId: product.id,
            sku: product.sku,
            productName: product.name,
            quantity: item.quantity,
            previousQuantity,
            newQuantity,
          });
          postCommitProducts.push({
            product: Object.assign({}, product),
            previousQuantity,
            quantityChange: -item.quantity,
          });
        }

        order.status = OrderStatus.CONFIRMED;
        order.inventoryStatus = OrderInventoryStatus.RESERVED;
        order.failureReason = null;
        await queryRunner.manager.save(Order, order);

        const confirmedEventId = randomUUID();
        const confirmedEnvelope: DomainEvent<OrderConfirmedPayload> = {
          eventId: confirmedEventId,
          eventType: OrderEventType.ORDER_CONFIRMED,
          eventVersion: 1,
          routingKey: EVENT_ROUTING_KEYS.ORDER_CONFIRMED,
          occurredAt: new Date().toISOString(),
          correlationId: event.correlationId,
          producer: CONSUMER_NAMES.INVENTORY,
          payload: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            customerEmail: order.customerEmail,
            totalAmount: Number(order.totalAmount),
            itemsReserved,
            confirmedAt: new Date().toISOString(),
          },
        };

        await queryRunner.manager.save(
          OutboxEvent,
          queryRunner.manager.create(OutboxEvent, {
            id: confirmedEventId,
            aggregateType: 'Order',
            aggregateId: order.id,
            eventType: OrderEventType.ORDER_CONFIRMED,
            routingKey: EVENT_ROUTING_KEYS.ORDER_CONFIRMED,
            payload: confirmedEnvelope,
            status: OutboxStatus.PENDING,
          }),
        );
      }

      // 5. Record idempotency receipt inside the SAME commit
      await queryRunner.manager.save(
        ProcessedEvent,
        queryRunner.manager.create(ProcessedEvent, {
          consumerName: CONSUMER_NAMES.INVENTORY,
          eventId: event.eventId,
          eventType: event.eventType,
          routingKey: event.routingKey,
          outcome,
        }),
      );

      await queryRunner.commitTransaction();
      this.logger.log(
        `[InventoryConsumer] Processed event=${event.eventId} order=${payload.orderNumber} attempt=${attempt} outcome=${outcome}`,
      );
    } catch (err) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      // Handle race where another worker inserted the exact same (consumerName, eventId)
      const pgCode = (err as { code?: string; driverError?: { code?: string } })
        ?.driverError?.code ?? (err as { code?: string })?.code;
      if (pgCode === '23505') {
        this.logger.log(
          `[Idempotency] Concurrent duplicate detected for event=${event.eventId}; safely ignored.`,
        );
        return { outcome: 'DUPLICATE_CONCURRENT', duplicate: true };
      }
      throw err;
    } finally {
      await queryRunner.release();
    }

    // 6. Post-commit side effects (cache invalidation, realtime sync, immediate outbox relay)
    if (postCommitProducts.length > 0) {
      for (const entry of postCommitProducts) {
        await this.redisService?.invalidateInventoryCaches({
          productId: entry.product.id,
        });
        await this.firebaseService?.syncProductUpsert('STOCK_ADJUSTED', entry.product, {
          previousQuantity: entry.previousQuantity,
          quantityChange: entry.quantityChange,
          reason: `Order ${payload.orderNumber}`,
        });
      }
    }

    if (this.outboxRelay) {
      setImmediate(() => {
        void this.outboxRelay?.dispatchPendingBatch();
      });
    }

    return { outcome };
  }
}

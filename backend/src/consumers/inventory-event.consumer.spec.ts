import {
  DomainEvent,
  EVENT_ROUTING_KEYS,
  OrderEventType,
  OrderPlacedPayload,
} from '../messaging/event-contracts';
import { OutboxEvent } from '../messaging/outbox-event.entity';
import { ProcessedEvent } from '../messaging/processed-event.entity';
import { Order, OrderInventoryStatus, OrderStatus } from '../orders/order.entity';
import { Product } from '../products/product.entity';
import { StockMovement, StockMovementType } from '../stock-movements/stock-movement.entity';
import { InventoryEventConsumer } from './inventory-event.consumer';

describe('InventoryEventConsumer', () => {
  const sampleEvent: DomainEvent<OrderPlacedPayload> = {
    eventId: 'evt-order-1',
    eventType: OrderEventType.ORDER_PLACED,
    eventVersion: 1,
    routingKey: EVENT_ROUTING_KEYS.ORDER_PLACED,
    occurredAt: new Date().toISOString(),
    correlationId: 'req_1',
    producer: 'orders-service',
    payload: {
      orderId: 'ord-1',
      orderNumber: 'ORD-2026-AAAAAA',
      customerName: 'Alice',
      customerEmail: 'alice@example.com',
      totalAmount: 200,
      items: [
        {
          productId: 'prod-1',
          sku: 'SKU-1',
          productName: 'Keyboard',
          quantity: 4,
          unitPrice: 50,
          lineTotal: 200,
        },
      ],
    },
  };

  const makeQueryRunner = (opts: {
    existingProcessed?: ProcessedEvent | null;
    order?: Partial<Order> | null;
    product?: Partial<Product> | null;
  }) => {
    const createQb = (target: unknown) => ({
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(target),
    });

    const saved: Array<{ entity: unknown; obj: Record<string, unknown> }> = [];
    const manager = {
      findOne: jest.fn().mockResolvedValue(opts.existingProcessed ?? null),
      createQueryBuilder: jest.fn().mockImplementation((entity) => {
        if (entity === Order) return createQb(opts.order ?? null);
        return createQb(opts.product ?? null);
      }),
      create: jest.fn().mockImplementation((_entity, obj) => obj),
      save: jest.fn().mockImplementation(async (entity, obj) => {
        saved.push({ entity, obj });
        return obj;
      }),
    };

    const qr = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      isTransactionActive: true,
      manager,
      saved,
    };

    return qr;
  };

  it('skips duplicate ORDER_PLACED event using processed_events idempotency ledger', async () => {
    const qr = makeQueryRunner({
      existingProcessed: {
        id: 'pe-1',
        consumerName: 'inventory.order-consumer',
        eventId: 'evt-order-1',
        outcome: 'RESERVED',
      } as ProcessedEvent,
    });

    const consumer = new InventoryEventConsumer(
      { createQueryRunner: jest.fn().mockReturnValue(qr) } as any,
      { registerConsumer: jest.fn() } as any,
    );

    const result = await consumer.processEvent(sampleEvent);
    expect(result).toEqual({ outcome: 'RESERVED', duplicate: true });
    expect(qr.manager.save).not.toHaveBeenCalled();
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('reserves stock, records OUT movement, confirms order, and emits ORDER_CONFIRMED outbox event', async () => {
    const order = {
      id: 'ord-1',
      orderNumber: 'ORD-2026-AAAAAA',
      customerName: 'Alice',
      customerEmail: 'alice@example.com',
      totalAmount: 200,
      status: OrderStatus.PENDING,
      inventoryStatus: OrderInventoryStatus.PENDING,
    };
    const product = { id: 'prod-1', sku: 'SKU-1', name: 'Keyboard', quantity: 10 };
    const qr = makeQueryRunner({ order, product });
    const redisService = { invalidateInventoryCaches: jest.fn().mockResolvedValue(undefined) };
    const firebaseService = { syncProductUpsert: jest.fn().mockResolvedValue({}) };

    const consumer = new InventoryEventConsumer(
      { createQueryRunner: jest.fn().mockReturnValue(qr) } as any,
      { registerConsumer: jest.fn() } as any,
      undefined,
      redisService as any,
      firebaseService as any,
    );

    const result = await consumer.processEvent(sampleEvent);
    expect(result.outcome).toBe('RESERVED');
    expect(product.quantity).toBe(6);
    expect(order.status).toBe(OrderStatus.CONFIRMED);
    expect(order.inventoryStatus).toBe(OrderInventoryStatus.RESERVED);

    expect(
      qr.saved.some(
        (s) =>
          s.entity === StockMovement &&
          s.obj.type === StockMovementType.OUT &&
          s.obj.quantityChange === -4,
      ),
    ).toBe(true);
    expect(
      qr.saved.some(
        (s) => s.entity === OutboxEvent && s.obj.eventType === OrderEventType.ORDER_CONFIRMED,
      ),
    ).toBe(true);
    expect(qr.saved.some((s) => s.entity === ProcessedEvent)).toBe(true);
    expect(redisService.invalidateInventoryCaches).toHaveBeenCalledWith({ productId: 'prod-1' });
    expect(firebaseService.syncProductUpsert).toHaveBeenCalledTimes(1);
  });

  it('marks order INSUFFICIENT_STOCK and emits ORDER_FAILED when quantity is too low', async () => {
    const order = {
      id: 'ord-1',
      orderNumber: 'ORD-2026-AAAAAA',
      customerName: 'Alice',
      customerEmail: 'alice@example.com',
      totalAmount: 200,
      status: OrderStatus.PENDING,
      inventoryStatus: OrderInventoryStatus.PENDING,
    };
    const product = { id: 'prod-1', sku: 'SKU-1', name: 'Keyboard', quantity: 2 };
    const qr = makeQueryRunner({ order, product });

    const consumer = new InventoryEventConsumer(
      { createQueryRunner: jest.fn().mockReturnValue(qr) } as any,
      { registerConsumer: jest.fn() } as any,
    );

    const result = await consumer.processEvent(sampleEvent);
    expect(result.outcome).toBe('INSUFFICIENT_STOCK');
    expect(product.quantity).toBe(2);
    expect(order.status).toBe(OrderStatus.INSUFFICIENT_STOCK);
    expect(order.inventoryStatus).toBe(OrderInventoryStatus.FAILED);
    expect(
      qr.saved.some(
        (s) => s.entity === OutboxEvent && s.obj.eventType === OrderEventType.ORDER_FAILED,
      ),
    ).toBe(true);
  });
});

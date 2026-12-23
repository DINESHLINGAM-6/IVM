import {
  DomainEvent,
  EVENT_ROUTING_KEYS,
  OrderConfirmedPayload,
  OrderEventType,
} from '../messaging/event-contracts';
import { ProcessedEvent } from '../messaging/processed-event.entity';
import { NotificationEventConsumer } from './notification-event.consumer';
import { NotificationType, OrderNotification } from './order-notification.entity';

describe('NotificationEventConsumer', () => {
  const confirmedEvent: DomainEvent<OrderConfirmedPayload> = {
    eventId: 'evt-conf-1',
    eventType: OrderEventType.ORDER_CONFIRMED,
    eventVersion: 1,
    routingKey: EVENT_ROUTING_KEYS.ORDER_CONFIRMED,
    occurredAt: new Date().toISOString(),
    correlationId: 'req_1',
    producer: 'inventory.order-consumer',
    payload: {
      orderId: 'ord-1',
      orderNumber: 'ORD-2026-BBBBBB',
      customerName: 'Alice',
      customerEmail: 'alice@example.com',
      totalAmount: 199.99,
      itemsReserved: [
        {
          productId: 'prod-1',
          sku: 'SKU-1',
          productName: 'Keyboard',
          quantity: 1,
          previousQuantity: 10,
          newQuantity: 9,
        },
      ],
      confirmedAt: new Date().toISOString(),
    },
  };

  const makeQueryRunner = (existingProcessed: ProcessedEvent | null = null) => {
    const saved: Array<{ entity: unknown; obj: Record<string, unknown> }> = [];
    const manager = {
      findOne: jest.fn().mockResolvedValue(existingProcessed),
      create: jest.fn().mockImplementation((_entity, obj) => obj),
      save: jest.fn().mockImplementation(async (entity, obj) => {
        saved.push({ entity, obj });
        return obj;
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    return {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      isTransactionActive: true,
      manager,
      saved,
    };
  };

  it('persists ORDER_CONFIRMATION notification and marks order notificationStatus SENT', async () => {
    const qr = makeQueryRunner();
    const consumer = new NotificationEventConsumer(
      { createQueryRunner: jest.fn().mockReturnValue(qr) } as any,
      { registerConsumer: jest.fn() } as any,
    );

    const res = await consumer.processEvent(confirmedEvent, 1);
    expect(res.outcome).toBe('CONFIRMATION_SENT');
    expect(
      qr.saved.some(
        (s) =>
          s.entity === OrderNotification &&
          s.obj.notificationType === NotificationType.ORDER_CONFIRMATION,
      ),
    ).toBe(true);
    expect(qr.manager.update).toHaveBeenCalledTimes(1);
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
  });

  it('skips duplicate notification events idempotently', async () => {
    const qr = makeQueryRunner({
      id: 'pe-2',
      consumerName: 'notification.order-consumer',
      eventId: 'evt-conf-1',
      outcome: 'CONFIRMATION_SENT',
    } as ProcessedEvent);

    const consumer = new NotificationEventConsumer(
      { createQueryRunner: jest.fn().mockReturnValue(qr) } as any,
      { registerConsumer: jest.fn() } as any,
    );

    const res = await consumer.processEvent(confirmedEvent, 1);
    expect(res).toEqual({ outcome: 'CONFIRMATION_SENT', duplicate: true });
    expect(qr.manager.save).not.toHaveBeenCalled();
  });

  it('throws when failure simulation is enabled so RabbitMQ triggers retries and DLQ', async () => {
    const dataSource = { createQueryRunner: jest.fn() } as any;
    const consumer = new NotificationEventConsumer(
      dataSource,
      { registerConsumer: jest.fn() } as any,
    );
    consumer.setSimulateFailure(true);

    await expect(consumer.processEvent(confirmedEvent, 2)).rejects.toThrow(
      /Simulated SMTP/,
    );
    expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
  });
});

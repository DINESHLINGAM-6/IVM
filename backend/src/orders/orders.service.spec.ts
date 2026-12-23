import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { OutboxEvent, OutboxStatus } from '../messaging/outbox-event.entity';
import { Order, OrderStatus } from './order.entity';
import { OrderItem } from './order-item.entity';
import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  const makeQueryRunner = () => {
    const manager = {
      create: jest.fn().mockImplementation((_entity, obj) => obj),
      save: jest.fn().mockImplementation(async (entity, obj) => {
        if (Array.isArray(obj)) {
          return obj.map((item, idx) => ({ id: `item-${idx + 1}`, ...item }));
        }
        if (entity === Order) {
          return { id: 'order-1', ...obj };
        }
        if (entity === OutboxEvent) {
          return { id: obj.id ?? 'evt-1', ...obj };
        }
        return obj;
      }),
    };

    return {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      isTransactionActive: true,
      manager,
    };
  };

  it('creates Order, OrderItems, and ORDER_PLACED OutboxEvent in ONE transaction', async () => {
    const qr = makeQueryRunner();
    const dataSource = { createQueryRunner: jest.fn().mockReturnValue(qr) } as any;
    const productRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 'prod-1', sku: 'SKU-1', name: 'Keyboard', price: 100, quantity: 10 },
      ]),
    } as any;
    const outboxRelay = { dispatchPendingBatch: jest.fn().mockResolvedValue({}) } as any;

    const service = new OrdersService(
      {} as any,
      productRepo,
      {} as any,
      {} as any,
      dataSource,
      outboxRelay,
    );

    const res = await service.create(
      {
        customerName: 'Alice Mercer',
        customerEmail: 'ALICE@example.com',
        items: [
          { productId: 'prod-1', quantity: 2 },
          { productId: 'prod-1', quantity: 1 },
        ],
      },
      'req_test',
    );

    expect(qr.startTransaction).toHaveBeenCalledWith('READ COMMITTED');
    expect(qr.commitTransaction).toHaveBeenCalledTimes(1);
    expect(qr.rollbackTransaction).not.toHaveBeenCalled();
    expect(qr.release).toHaveBeenCalledTimes(1);

    expect(res.order.status).toBe(OrderStatus.PENDING);
    expect(res.order.customerEmail).toBe('alice@example.com');
    expect(res.order.totalAmount).toBe(300);
    expect(res.outboxEvent.eventType).toBe('ORDER_PLACED');
    expect(res.outboxEvent.status).toBe(OutboxStatus.PENDING);
    expect(qr.manager.create).toHaveBeenCalledWith(
      OrderItem,
      expect.objectContaining({ productId: 'prod-1', quantity: 3, lineTotal: 300 }),
    );
  });

  it('rejects order creation when referenced product does not exist', async () => {
    const dataSource = { createQueryRunner: jest.fn() } as any;
    const productRepo = { find: jest.fn().mockResolvedValue([]) } as any;

    const service = new OrdersService(
      {} as any,
      productRepo,
      {} as any,
      {} as any,
      dataSource,
    );

    await expect(
      service.create({
        customerName: 'Bob',
        customerEmail: 'bob@example.com',
        items: [{ productId: 'missing-prod', quantity: 1 }],
      }),
    ).rejects.toThrow(BadRequestException);

    expect(dataSource.createQueryRunner).not.toHaveBeenCalled();
  });

  it('blocks cancelling a non-PENDING order', async () => {
    const orderRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'order-1',
        status: OrderStatus.CONFIRMED,
      }),
    } as any;

    const service = new OrdersService(
      orderRepo,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(service.cancel('order-1')).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when cancelling missing order', async () => {
    const orderRepo = { findOne: jest.fn().mockResolvedValue(null) } as any;
    const service = new OrdersService(
      orderRepo,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(service.cancel('missing')).rejects.toThrow(NotFoundException);
  });
});

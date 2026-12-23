import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, In, Repository } from 'typeorm';
import { OrderNotification } from '../consumers/order-notification.entity';
import {
  DomainEvent,
  EVENT_ROUTING_KEYS,
  OrderEventType,
  OrderPlacedPayload,
} from '../messaging/event-contracts';
import { OutboxEvent, OutboxStatus } from '../messaging/outbox-event.entity';
import { OutboxRelayService } from '../messaging/outbox-relay.service';
import { Product } from '../products/product.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { QueryOrdersDto } from './dto/query-orders.dto';
import { OrderItem } from './order-item.entity';
import {
  Order,
  OrderInventoryStatus,
  OrderNotificationStatus,
  OrderStatus,
} from './order.entity';

export interface PaginatedOrders {
  items: Order[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface OrderDetailResponse extends Order {
  outboxEvents: OutboxEvent[];
  notifications: OrderNotification[];
}

export interface CreateOrderResult {
  order: Order;
  outboxEvent: {
    id: string;
    eventType: string;
    routingKey: string;
    status: OutboxStatus;
  };
  transactionTrace: {
    isolationLevel: string;
    steps: string[];
  };
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(OutboxEvent)
    private readonly outboxRepo: Repository<OutboxEvent>,
    @InjectRepository(OrderNotification)
    private readonly notificationRepo: Repository<OrderNotification>,
    private readonly dataSource: DataSource,
    @Optional() private readonly outboxRelay?: OutboxRelayService,
  ) {}

  async findAll(query: QueryOrdersDto): Promise<PaginatedOrders> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const qb = this.orderRepo
      .createQueryBuilder('o')
      .leftJoinAndSelect('o.items', 'items');

    if (query.status) {
      qb.andWhere('o.status = :status', { status: query.status });
    }

    if (query.search && query.search.trim().length > 0) {
      const term = `%${query.search.trim()}%`;
      qb.andWhere(
        '(o.orderNumber ILIKE :term OR o.customerName ILIKE :term OR o.customerEmail ILIKE :term)',
        { term },
      );
    }

    qb.orderBy('o.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findOne(id: string): Promise<OrderDetailResponse> {
    const order = await this.orderRepo.findOne({
      where: { id },
      relations: ['items'],
    });
    if (!order) {
      throw new NotFoundException(`Order with id "${id}" not found.`);
    }

    const [outboxEvents, notifications] = await Promise.all([
      this.outboxRepo.find({
        where: { aggregateId: id },
        order: { createdAt: 'DESC' },
      }),
      this.notificationRepo.find({
        where: { orderId: id },
        order: { createdAt: 'DESC' },
      }),
    ]);

    return Object.assign(order, { outboxEvents, notifications });
  }

  /**
   * Creates an order and writes its ORDER_PLACED event into `outbox_events`
   * within ONE atomic PostgreSQL transaction (Transactional Outbox Pattern).
   *
   * Stock deduction and order confirmation notifications happen asynchronously
   * through RabbitMQ consumers — so API response latency stays low and a
   * notification or broker outage NEVER fails order creation.
   */
  async create(
    dto: CreateOrderDto,
    correlationId = `req_${randomUUID().slice(0, 8)}`,
  ): Promise<CreateOrderResult> {
    // Merge duplicate productIds inside one order request cleanly
    const mergedQuantities = new Map<string, number>();
    for (const item of dto.items) {
      mergedQuantities.set(
        item.productId,
        (mergedQuantities.get(item.productId) ?? 0) + item.quantity,
      );
    }

    const productIds = Array.from(mergedQuantities.keys());
    const products = await this.productRepo.find({
      where: { id: In(productIds) },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    for (const pid of productIds) {
      if (!productMap.has(pid)) {
        throw new BadRequestException(
          `Product with id "${pid}" does not exist.`,
        );
      }
    }

    const eventId = randomUUID();
    const orderNumber = `ORD-${new Date().getFullYear()}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const steps: string[] = ['BEGIN TRANSACTION (ISOLATION: READ COMMITTED)'];

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');

    try {
      let totalAmount = 0;
      const itemsToCreate: Partial<OrderItem>[] = [];
      const eventItems: OrderPlacedPayload['items'] = [];

      for (const [productId, quantity] of mergedQuantities.entries()) {
        const product = productMap.get(productId)!;
        const unitPrice = Number(product.price);
        const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
        totalAmount = Math.round((totalAmount + lineTotal) * 100) / 100;

        itemsToCreate.push({
          productId,
          productSku: product.sku,
          productName: product.name,
          unitPrice,
          quantity,
          lineTotal,
        });

        eventItems.push({
          productId,
          sku: product.sku,
          productName: product.name,
          quantity,
          unitPrice,
          lineTotal,
        });
      }

      const orderEntity = queryRunner.manager.create(Order, {
        orderNumber,
        customerName: dto.customerName.trim(),
        customerEmail: dto.customerEmail.trim().toLowerCase(),
        status: OrderStatus.PENDING,
        inventoryStatus: OrderInventoryStatus.PENDING,
        notificationStatus: OrderNotificationStatus.PENDING,
        totalAmount,
        notes: dto.notes?.trim() || null,
      });

      const savedOrder = await queryRunner.manager.save(Order, orderEntity);
      steps.push(`INSERT INTO orders (order_number='${orderNumber}', status='PENDING', total=${totalAmount})`);

      const savedItems = await queryRunner.manager.save(
        OrderItem,
        itemsToCreate.map((item) =>
          queryRunner.manager.create(OrderItem, {
            ...item,
            orderId: savedOrder.id,
          }),
        ),
      );
      steps.push(`INSERT INTO order_items (${savedItems.length} line item(s))`);

      const eventEnvelope: DomainEvent<OrderPlacedPayload> = {
        eventId,
        eventType: OrderEventType.ORDER_PLACED,
        eventVersion: 1,
        routingKey: EVENT_ROUTING_KEYS.ORDER_PLACED,
        occurredAt: new Date().toISOString(),
        correlationId,
        producer: 'orders-service',
        payload: {
          orderId: savedOrder.id,
          orderNumber: savedOrder.orderNumber,
          customerName: savedOrder.customerName,
          customerEmail: savedOrder.customerEmail,
          totalAmount,
          items: eventItems,
          notes: savedOrder.notes,
        },
      };

      const outboxEntity = queryRunner.manager.create(OutboxEvent, {
        id: eventId,
        aggregateType: 'Order',
        aggregateId: savedOrder.id,
        eventType: OrderEventType.ORDER_PLACED,
        routingKey: EVENT_ROUTING_KEYS.ORDER_PLACED,
        payload: eventEnvelope,
        status: OutboxStatus.PENDING,
        attempts: 0,
        maxAttempts: 5,
      });

      const savedOutbox = await queryRunner.manager.save(OutboxEvent, outboxEntity);
      steps.push(
        `INSERT INTO outbox_events (id='${savedOutbox.id}', type='ORDER_PLACED', status='PENDING')`,
      );

      await queryRunner.commitTransaction();
      steps.push('COMMIT (Order + ORDER_PLACED Outbox Event persisted atomically)');

      this.logger.log(
        `Order ${savedOrder.orderNumber} created (PENDING). Outbox event ${savedOutbox.id} queued for RabbitMQ.`,
      );

      // Fire-and-forget immediate relay so users see sub-second async processing
      // when RabbitMQ is up (scheduled polling handles retries if broker is down).
      if (this.outboxRelay) {
        setImmediate(() => {
          void this.outboxRelay?.dispatchPendingBatch();
        });
      }

      savedOrder.items = savedItems;
      return {
        order: savedOrder,
        outboxEvent: {
          id: savedOutbox.id,
          eventType: savedOutbox.eventType,
          routingKey: savedOutbox.routingKey,
          status: savedOutbox.status,
        },
        transactionTrace: {
          isolationLevel: 'READ COMMITTED',
          steps,
        },
      };
    } catch (err) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async cancel(id: string): Promise<Order> {
    const order = await this.orderRepo.findOne({
      where: { id },
      relations: ['items'],
    });
    if (!order) {
      throw new NotFoundException(`Order with id "${id}" not found.`);
    }
    if (order.status !== OrderStatus.PENDING) {
      throw new ConflictException(
        `Only PENDING orders can be cancelled (current status: ${order.status}).`,
      );
    }
    order.status = OrderStatus.CANCELLED;
    order.failureReason = 'Cancelled before inventory reservation completed';
    return this.orderRepo.save(order);
  }
}

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CONSUMER_NAMES,
  DomainEvent,
  OrderConfirmedPayload,
  OrderEventType,
  OrderFailedPayload,
  RABBITMQ_TOPOLOGY,
} from '../messaging/event-contracts';
import { ProcessedEvent } from '../messaging/processed-event.entity';
import { RabbitMqService } from '../messaging/rabbitmq.service';
import { Order, OrderNotificationStatus } from '../orders/order.entity';
import {
  NotificationRecordStatus,
  NotificationType,
  OrderNotification,
} from './order-notification.entity';

/**
 * Separate asynchronous Notification Consumer.
 *
 * Subscribes to `notification.order-events.q` (`order.placed`, `order.confirmed`, `order.failed`).
 * Deliberately decoupled from order creation and inventory deduction so a notification
 * outage or failure triggers retries -> DLQ WITHOUT blocking orders or stock updates.
 */
@Injectable()
export class NotificationEventConsumer implements OnModuleInit {
  private readonly logger = new Logger(NotificationEventConsumer.name);
  private simulateFailure = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly rabbitMq: RabbitMqService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbitMq.registerConsumer({
      consumerName: CONSUMER_NAMES.NOTIFICATION,
      queueName: RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE,
      retryQueueName: RABBITMQ_TOPOLOGY.NOTIFICATION_RETRY_QUEUE,
      retryRoutingKey: RABBITMQ_TOPOLOGY.NOTIFICATION_RETRY_ROUTING_KEY,
      dlqName: RABBITMQ_TOPOLOGY.NOTIFICATION_DLQ,
      dlqRoutingKey: RABBITMQ_TOPOLOGY.NOTIFICATION_DLQ_ROUTING_KEY,
      handler: async (event, attempt) => {
        await this.processEvent(event, attempt);
      },
    });
  }

  isFailureSimulated(): boolean {
    return this.simulateFailure;
  }

  setSimulateFailure(enabled: boolean): { simulateFailure: boolean } {
    this.simulateFailure = enabled;
    this.logger.warn(
      `Notification failure simulation ${enabled ? 'ENABLED (events will retry -> DLQ)' : 'DISABLED (normal processing restored)'}`,
    );
    return { simulateFailure: this.simulateFailure };
  }

  async processEvent(
    event: DomainEvent,
    attempt = 1,
  ): Promise<{ outcome: string; duplicate?: boolean }> {
    // Allow live demo of retry backoff -> Dead Letter Queue without affecting Orders/Inventory
    if (
      this.simulateFailure &&
      (event.eventType === OrderEventType.ORDER_CONFIRMED ||
        event.eventType === OrderEventType.ORDER_FAILED)
    ) {
      throw new Error(
        `Simulated SMTP/notification provider outage (attempt ${attempt})`,
      );
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction('READ COMMITTED');

    try {
      // Idempotency check
      const existing = await queryRunner.manager.findOne(ProcessedEvent, {
        where: {
          consumerName: CONSUMER_NAMES.NOTIFICATION,
          eventId: event.eventId,
        },
      });
      if (existing) {
        await queryRunner.commitTransaction();
        this.logger.log(
          `[Idempotency] Skipped duplicate ${event.eventType} event=${event.eventId} in NotificationConsumer`,
        );
        return { outcome: existing.outcome, duplicate: true };
      }

      let outcome = 'ACKNOWLEDGED_PLACED';

      if (event.eventType === OrderEventType.ORDER_CONFIRMED) {
        const p = event.payload as OrderConfirmedPayload;
        const subject = `Order Confirmed: ${p.orderNumber}`;
        const itemsSummary = p.itemsReserved
          .map((i) => `${i.quantity}x ${i.sku} (${i.productName})`)
          .join(', ');
        const message = `Hello ${p.customerName}, your order ${p.orderNumber} totaling $${p.totalAmount.toFixed(2)} is confirmed and stock has been reserved (${itemsSummary}).`;

        await queryRunner.manager.save(
          OrderNotification,
          queryRunner.manager.create(OrderNotification, {
            orderId: p.orderId,
            eventId: event.eventId,
            recipientEmail: p.customerEmail,
            recipientName: p.customerName,
            notificationType: NotificationType.ORDER_CONFIRMATION,
            subject,
            message,
            status: NotificationRecordStatus.SENT,
            attemptCount: attempt,
          }),
        );

        await queryRunner.manager.update(
          Order,
          { id: p.orderId },
          { notificationStatus: OrderNotificationStatus.SENT },
        );
        outcome = 'CONFIRMATION_SENT';
        this.logger.log(
          `[NotificationConsumer] Sent ORDER_CONFIRMATION to ${p.customerEmail} for ${p.orderNumber} (attempt ${attempt})`,
        );
      } else if (event.eventType === OrderEventType.ORDER_FAILED) {
        const p = event.payload as OrderFailedPayload;
        const subject = `Order Update Needed: ${p.orderNumber}`;
        const message = `Hello ${p.customerName}, we could not fulfill order ${p.orderNumber}: ${p.reason}.`;

        await queryRunner.manager.save(
          OrderNotification,
          queryRunner.manager.create(OrderNotification, {
            orderId: p.orderId,
            eventId: event.eventId,
            recipientEmail: p.customerEmail,
            recipientName: p.customerName,
            notificationType: NotificationType.ORDER_FAILED_ALERT,
            subject,
            message,
            status: NotificationRecordStatus.SENT,
            attemptCount: attempt,
          }),
        );

        await queryRunner.manager.update(
          Order,
          { id: p.orderId },
          { notificationStatus: OrderNotificationStatus.SENT },
        );
        outcome = 'FAILURE_ALERT_SENT';
        this.logger.log(
          `[NotificationConsumer] Sent ORDER_FAILED_ALERT to ${p.customerEmail} for ${p.orderNumber} (attempt ${attempt})`,
        );
      } else {
        this.logger.log(
          `[NotificationConsumer] Observed ${event.eventType} event=${event.eventId} (fan-out receipt recorded)`,
        );
      }

      await queryRunner.manager.save(
        ProcessedEvent,
        queryRunner.manager.create(ProcessedEvent, {
          consumerName: CONSUMER_NAMES.NOTIFICATION,
          eventId: event.eventId,
          eventType: event.eventType,
          routingKey: event.routingKey,
          outcome,
        }),
      );

      await queryRunner.commitTransaction();
      return { outcome };
    } catch (err) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      const pgCode =
        (err as { code?: string; driverError?: { code?: string } })?.driverError
          ?.code ?? (err as { code?: string })?.code;
      if (pgCode === '23505') {
        this.logger.log(
          `[Idempotency] Duplicate notification prevented by DB unique constraint for event=${event.eventId}`,
        );
        return { outcome: 'DUPLICATE_CONCURRENT', duplicate: true };
      }
      throw err;
    } finally {
      await queryRunner.release();
    }
  }
}

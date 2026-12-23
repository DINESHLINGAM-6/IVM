import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as amqp from 'amqplib';
import { Repository } from 'typeorm';
import { DeadLetterEvent, DeadLetterStatus } from './dead-letter-event.entity';
import {
  ConsumerName,
  DomainEvent,
  EVENT_ROUTING_KEYS,
  RABBITMQ_TOPOLOGY,
} from './event-contracts';

export interface RegisteredConsumer {
  consumerName: ConsumerName;
  queueName: string;
  retryQueueName: string;
  retryRoutingKey: string;
  dlqName: string;
  dlqRoutingKey: string;
  handler: (event: DomainEvent, attempt: number) => Promise<void>;
  consumerTag: string | null;
  paused: boolean;
}

export interface QueueDepthSnapshot {
  queue: string;
  messageCount: number;
  consumerCount: number;
}

export interface RabbitMqHealthSnapshot {
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'disabled';
  exchange: string;
  dlx: string;
  maxRetries: number;
  retryDelayMs: number;
  lastError: string | null;
  queues: QueueDepthSnapshot[];
  consumers: Array<{
    consumerName: ConsumerName;
    queueName: string;
    paused: boolean;
    active: boolean;
  }>;
  metrics: {
    publishedCount: number;
    consumedCount: number;
    retriedCount: number;
    dlqCount: number;
  };
}

/**
 * Production-style RabbitMQ broker wrapper supporting:
 *  - Durable topic exchange + direct DLX
 *  - Dedicated per-consumer queues, TTL retry queues, and Dead Letter Queues
 *  - Publisher confirms (at-least-once publishing)
 *  - Manual acknowledgements & x-retry-count tracking
 *  - Runtime consumer pause/resume (actually cancels/re-subscribes AMQP tag)
 */
@Injectable()
export class RabbitMqService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RabbitMqService.name);
  private readonly enabled: boolean;
  private readonly url: string;
  readonly exchange: string;
  readonly dlx: string;
  readonly maxRetries: number;
  readonly retryDelayMs: number;
  private readonly prefetchCount: number;

  private connection: amqp.ChannelModel | null = null;
  private publishChannel: amqp.ConfirmChannel | null = null;
  private consumeChannel: amqp.Channel | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private shuttingDown = false;
  private lastError: string | null = null;

  private publishedCount = 0;
  private consumedCount = 0;
  private retriedCount = 0;
  private dlqCount = 0;

  private readonly consumers = new Map<ConsumerName, RegisteredConsumer>();

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(DeadLetterEvent)
    private readonly dlqRepo: Repository<DeadLetterEvent>,
  ) {
    this.enabled =
      this.configService
        .get<string>('RABBITMQ_ENABLED', 'true')
        .toLowerCase() === 'true';
    this.url = this.configService.get<string>(
      'RABBITMQ_URL',
      'amqp://guest:guest@localhost:5672',
    );
    this.exchange = this.configService.get<string>(
      'RABBITMQ_EXCHANGE',
      'ivm.events',
    );
    this.dlx = this.configService.get<string>('RABBITMQ_DLX', 'ivm.dlx');
    this.maxRetries = Number(
      this.configService.get<string>('RABBITMQ_MAX_RETRIES', '3'),
    );
    this.retryDelayMs = Number(
      this.configService.get<string>('RABBITMQ_RETRY_DELAY_MS', '5000'),
    );
    this.prefetchCount = Number(
      this.configService.get<string>('RABBITMQ_PREFETCH', '10'),
    );
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      this.logger.warn('RabbitMQ integration is disabled (RABBITMQ_ENABLED=false).');
      return;
    }
    await this.connect();
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.closeHandles();
  }

  isReady(): boolean {
    return Boolean(this.enabled && this.publishChannel && this.consumeChannel);
  }

  private async closeHandles(): Promise<void> {
    for (const c of this.consumers.values()) {
      c.consumerTag = null;
    }
    try {
      await this.consumeChannel?.close();
    } catch {
      // ignore close errors
    }
    try {
      await this.publishChannel?.close();
    } catch {
      // ignore close errors
    }
    try {
      await this.connection?.close();
    } catch {
      // ignore close errors
    }
    this.consumeChannel = null;
    this.publishChannel = null;
    this.connection = null;
  }

  private scheduleReconnect(): void {
    if (this.shuttingDown || !this.enabled || this.reconnectTimer) {
      return;
    }
    const delayMs = Math.min(2000 * Math.pow(2, this.reconnectAttempt), 15_000);
    this.reconnectAttempt += 1;
    this.logger.warn(`Scheduling RabbitMQ reconnect in ${delayMs}ms...`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delayMs);
  }

  private async connect(): Promise<void> {
    if (this.shuttingDown || !this.enabled) {
      return;
    }

    try {
      const conn = await amqp.connect(this.url, { timeout: 3000 });
      this.connection = conn;
      this.reconnectAttempt = 0;
      this.lastError = null;

      conn.on('error', (err: Error) => {
        this.lastError = err.message || 'RabbitMQ connection error';
        this.logger.warn(`RabbitMQ connection error: ${this.lastError}`);
      });

      conn.on('close', () => {
        if (!this.shuttingDown) {
          this.lastError = 'RabbitMQ connection closed';
          this.logger.warn('RabbitMQ connection closed. Reconnecting...');
          this.publishChannel = null;
          this.consumeChannel = null;
          for (const c of this.consumers.values()) {
            c.consumerTag = null;
          }
          this.scheduleReconnect();
        }
      });

      const pubCh = await conn.createConfirmChannel();
      const subCh = await conn.createChannel();
      await subCh.prefetch(this.prefetchCount);

      this.publishChannel = pubCh;
      this.consumeChannel = subCh;

      await this.assertTopology(subCh);
      this.logger.log(
        `RabbitMQ connected (${this.exchange} topic exchange ready, maxRetries=${this.maxRetries}, retryDelay=${this.retryDelayMs}ms)`,
      );

      // Activate any consumers registered before connection succeeded
      for (const consumer of this.consumers.values()) {
        if (!consumer.paused) {
          await this.startConsuming(consumer);
        }
      }
    } catch (err) {
      this.lastError = (err as Error).message || 'RabbitMQ connection failed';
      this.logger.warn(
        `RabbitMQ unavailable (${this.lastError}). Outbox events will stay PENDING in PostgreSQL until broker recovers.`,
      );
      await this.closeHandles();
      this.scheduleReconnect();
    }
  }

  private async assertTopology(ch: amqp.Channel): Promise<void> {
    await ch.assertExchange(this.exchange, 'topic', { durable: true });
    await ch.assertExchange(this.dlx, 'direct', { durable: true });

    // --- Inventory Consumer Queue Topology ---
    await ch.assertQueue(RABBITMQ_TOPOLOGY.INVENTORY_DLQ, { durable: true });
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.INVENTORY_DLQ,
      this.dlx,
      RABBITMQ_TOPOLOGY.INVENTORY_DLQ_ROUTING_KEY,
    );

    await ch.assertQueue(RABBITMQ_TOPOLOGY.INVENTORY_QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': this.dlx,
        'x-dead-letter-routing-key': RABBITMQ_TOPOLOGY.INVENTORY_DLQ_ROUTING_KEY,
      },
    });
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.INVENTORY_QUEUE,
      this.exchange,
      EVENT_ROUTING_KEYS.ORDER_PLACED,
    );
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.INVENTORY_QUEUE,
      this.exchange,
      RABBITMQ_TOPOLOGY.INVENTORY_RETRY_ROUTING_KEY,
    );

    await ch.assertQueue(RABBITMQ_TOPOLOGY.INVENTORY_RETRY_QUEUE, {
      durable: true,
      arguments: {
        'x-message-ttl': this.retryDelayMs,
        'x-dead-letter-exchange': this.exchange,
        'x-dead-letter-routing-key': RABBITMQ_TOPOLOGY.INVENTORY_RETRY_ROUTING_KEY,
      },
    });

    // --- Notification Consumer Queue Topology ---
    await ch.assertQueue(RABBITMQ_TOPOLOGY.NOTIFICATION_DLQ, { durable: true });
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.NOTIFICATION_DLQ,
      this.dlx,
      RABBITMQ_TOPOLOGY.NOTIFICATION_DLQ_ROUTING_KEY,
    );

    await ch.assertQueue(RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': this.dlx,
        'x-dead-letter-routing-key': RABBITMQ_TOPOLOGY.NOTIFICATION_DLQ_ROUTING_KEY,
      },
    });
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE,
      this.exchange,
      EVENT_ROUTING_KEYS.ORDER_PLACED,
    );
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE,
      this.exchange,
      EVENT_ROUTING_KEYS.ORDER_CONFIRMED,
    );
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE,
      this.exchange,
      EVENT_ROUTING_KEYS.ORDER_FAILED,
    );
    await ch.bindQueue(
      RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE,
      this.exchange,
      RABBITMQ_TOPOLOGY.NOTIFICATION_RETRY_ROUTING_KEY,
    );

    await ch.assertQueue(RABBITMQ_TOPOLOGY.NOTIFICATION_RETRY_QUEUE, {
      durable: true,
      arguments: {
        'x-message-ttl': this.retryDelayMs,
        'x-dead-letter-exchange': this.exchange,
        'x-dead-letter-routing-key': RABBITMQ_TOPOLOGY.NOTIFICATION_RETRY_ROUTING_KEY,
      },
    });
  }

  /**
   * Publishes a domain event with RabbitMQ publisher confirms (persistent deliveryMode: 2).
   */
  async publishEvent(
    routingKey: string,
    event: DomainEvent,
    headers?: Record<string, unknown>,
  ): Promise<boolean> {
    if (!this.publishChannel) {
      throw new Error('RabbitMQ publish channel is not available.');
    }

    const body = Buffer.from(JSON.stringify(event), 'utf8');
    await new Promise<void>((resolve, reject) => {
      this.publishChannel!.publish(
        this.exchange,
        routingKey,
        body,
        {
          persistent: true,
          contentType: 'application/json',
          messageId: event.eventId,
          correlationId: event.correlationId,
          type: event.eventType,
          timestamp: Date.now(),
          headers: {
            'x-retry-count': 0,
            ...(headers ?? {}),
          },
        },
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        },
      );
    });

    this.publishedCount += 1;
    return true;
  }

  /**
   * Publishes a message directly to a specific consumer's queue (used for DLQ requeue).
   */
  async sendToQueue(queueName: string, event: DomainEvent): Promise<void> {
    if (!this.publishChannel) {
      throw new Error('RabbitMQ publish channel is not available.');
    }

    const body = Buffer.from(JSON.stringify(event), 'utf8');
    await new Promise<void>((resolve, reject) => {
      this.publishChannel!.sendToQueue(
        queueName,
        body,
        {
          persistent: true,
          contentType: 'application/json',
          messageId: event.eventId,
          correlationId: event.correlationId,
          type: event.eventType,
          timestamp: Date.now(),
          headers: {
            'x-retry-count': 0,
            'x-requeued-from-dlq': true,
          },
        },
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        },
      );
    });
  }

  async registerConsumer(config: {
    consumerName: ConsumerName;
    queueName: string;
    retryQueueName: string;
    retryRoutingKey: string;
    dlqName: string;
    dlqRoutingKey: string;
    handler: (event: DomainEvent, attempt: number) => Promise<void>;
  }): Promise<void> {
    const entry: RegisteredConsumer = {
      ...config,
      consumerTag: null,
      paused: false,
    };
    this.consumers.set(config.consumerName, entry);

    if (this.consumeChannel) {
      await this.startConsuming(entry);
    }
  }

  private async startConsuming(entry: RegisteredConsumer): Promise<void> {
    const ch = this.consumeChannel;
    if (!ch || entry.consumerTag) {
      return;
    }

    const { consumerTag } = await ch.consume(
      entry.queueName,
      (msg) => {
        if (!msg) return;
        void this.handleDelivery(entry, msg);
      },
      { noAck: false },
    );

    entry.consumerTag = consumerTag;
    this.logger.log(
      `Consumer "${entry.consumerName}" listening on queue "${entry.queueName}" (tag=${consumerTag})`,
    );
  }

  async setConsumerPaused(
    consumerName: ConsumerName,
    paused: boolean,
  ): Promise<{ consumerName: ConsumerName; paused: boolean; active: boolean }> {
    const entry = this.consumers.get(consumerName);
    if (!entry) {
      throw new Error(`Unknown consumer "${consumerName}".`);
    }

    entry.paused = paused;
    if (paused && entry.consumerTag && this.consumeChannel) {
      await this.consumeChannel.cancel(entry.consumerTag);
      entry.consumerTag = null;
      this.logger.warn(
        `Consumer "${consumerName}" PAUSED — incoming messages will buffer inside "${entry.queueName}".`,
      );
    } else if (!paused && !entry.consumerTag && this.consumeChannel) {
      await this.startConsuming(entry);
      this.logger.log(
        `Consumer "${consumerName}" RESUMED — draining buffered messages from "${entry.queueName}".`,
      );
    }

    return {
      consumerName,
      paused: entry.paused,
      active: Boolean(entry.consumerTag),
    };
  }

  private async handleDelivery(
    entry: RegisteredConsumer,
    msg: amqp.ConsumeMessage,
  ): Promise<void> {
    const ch = this.consumeChannel;
    if (!ch) return;

    let event: DomainEvent;
    try {
      event = JSON.parse(msg.content.toString('utf8')) as DomainEvent;
    } catch (parseErr) {
      this.logger.error(
        `Malformed JSON on ${entry.queueName}; routing directly to DLQ`,
        parseErr as Error,
      );
      await this.sendToDlq(
        entry,
        {
          eventId: msg.properties.messageId ?? '00000000-0000-0000-0000-000000000000',
          eventType: (msg.properties.type as DomainEvent['eventType']) ?? 'ORDER_PLACED',
          eventVersion: 1,
          routingKey: msg.fields.routingKey,
          occurredAt: new Date().toISOString(),
          correlationId: msg.properties.correlationId ?? 'unknown',
          producer: 'unknown',
          payload: { raw: msg.content.toString('utf8') } as never,
        },
        `Malformed JSON payload: ${(parseErr as Error).message}`,
        0,
      );
      ch.ack(msg);
      return;
    }

    const currentRetry = Number(msg.properties.headers?.['x-retry-count'] ?? 0);
    const attemptNumber = currentRetry + 1;

    try {
      await entry.handler(event, attemptNumber);
      this.consumedCount += 1;
      ch.ack(msg);
    } catch (err) {
      const errorMessage = (err as Error).message || 'Consumer processing error';
      if (currentRetry < this.maxRetries && this.publishChannel) {
        const nextRetry = currentRetry + 1;
        this.retriedCount += 1;
        this.logger.warn(
          `[${entry.consumerName}] event=${event.eventId} (${event.eventType}) failed (attempt ${attemptNumber}/${this.maxRetries + 1}): ${errorMessage}. Scheduling retry #${nextRetry} in ${this.retryDelayMs}ms.`,
        );

        await new Promise<void>((resolve, reject) => {
          this.publishChannel!.sendToQueue(
            entry.retryQueueName,
            msg.content,
            {
              persistent: true,
              contentType: 'application/json',
              messageId: event.eventId,
              correlationId: event.correlationId,
              type: event.eventType,
              timestamp: Date.now(),
              headers: {
                ...(msg.properties.headers ?? {}),
                'x-retry-count': nextRetry,
                'x-last-error': errorMessage,
              },
            },
            (pubErr) => (pubErr ? reject(pubErr) : resolve()),
          );
        });
        ch.ack(msg);
      } else {
        this.logger.error(
          `[${entry.consumerName}] event=${event.eventId} exhausted ${this.maxRetries} retries. Sending to DLQ "${entry.dlqName}": ${errorMessage}`,
        );
        await this.sendToDlq(entry, event, errorMessage, currentRetry);
        ch.ack(msg);
      }
    }
  }

  private async sendToDlq(
    entry: RegisteredConsumer,
    event: DomainEvent,
    errorMessage: string,
    retryCount: number,
  ): Promise<void> {
    this.dlqCount += 1;

    if (this.publishChannel) {
      try {
        await new Promise<void>((resolve, reject) => {
          this.publishChannel!.publish(
            this.dlx,
            entry.dlqRoutingKey,
            Buffer.from(JSON.stringify(event), 'utf8'),
            {
              persistent: true,
              contentType: 'application/json',
              messageId: event.eventId,
              correlationId: event.correlationId,
              type: event.eventType,
              timestamp: Date.now(),
              headers: {
                'x-retry-count': retryCount,
                'x-error-message': errorMessage,
                'x-origin-queue': entry.queueName,
                'x-consumer-name': entry.consumerName,
              },
            },
            (err) => (err ? reject(err) : resolve()),
          );
        });
      } catch (pubErr) {
        this.logger.error(`Failed to publish to DLX ${this.dlx}`, pubErr as Error);
      }
    }

    try {
      await this.dlqRepo.save(
        this.dlqRepo.create({
          eventId: event.eventId,
          queueName: entry.dlqName,
          consumerName: entry.consumerName,
          eventType: event.eventType,
          routingKey: event.routingKey,
          payload: event,
          errorMessage,
          retryCount,
          status: DeadLetterStatus.DEAD,
        }),
      );
    } catch (dbErr) {
      this.logger.error('Failed to persist dead letter audit record', dbErr as Error);
    }
  }

  async getHealthSnapshot(): Promise<RabbitMqHealthSnapshot> {
    const queueNames = [
      RABBITMQ_TOPOLOGY.INVENTORY_QUEUE,
      RABBITMQ_TOPOLOGY.INVENTORY_RETRY_QUEUE,
      RABBITMQ_TOPOLOGY.INVENTORY_DLQ,
      RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE,
      RABBITMQ_TOPOLOGY.NOTIFICATION_RETRY_QUEUE,
      RABBITMQ_TOPOLOGY.NOTIFICATION_DLQ,
    ];

    const queues: QueueDepthSnapshot[] = [];
    if (this.consumeChannel) {
      for (const name of queueNames) {
        try {
          const info = await this.consumeChannel.checkQueue(name);
          queues.push({
            queue: name,
            messageCount: info.messageCount,
            consumerCount: info.consumerCount,
          });
        } catch {
          queues.push({ queue: name, messageCount: 0, consumerCount: 0 });
        }
      }
    }

    return {
      enabled: this.enabled,
      status: !this.enabled
        ? 'disabled'
        : this.isReady()
          ? 'connected'
          : 'disconnected',
      exchange: this.exchange,
      dlx: this.dlx,
      maxRetries: this.maxRetries,
      retryDelayMs: this.retryDelayMs,
      lastError: this.lastError,
      queues,
      consumers: Array.from(this.consumers.values()).map((c) => ({
        consumerName: c.consumerName,
        queueName: c.queueName,
        paused: c.paused,
        active: Boolean(c.consumerTag),
      })),
      metrics: {
        publishedCount: this.publishedCount,
        consumedCount: this.consumedCount,
        retriedCount: this.retriedCount,
        dlqCount: this.dlqCount,
      },
    };
  }
}

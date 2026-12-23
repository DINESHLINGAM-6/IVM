import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/roles.enum';
import { DeadLetterEvent, DeadLetterStatus } from './dead-letter-event.entity';
import { CONSUMER_NAMES, ConsumerName, RABBITMQ_TOPOLOGY } from './event-contracts';
import { OutboxEvent, OutboxStatus } from './outbox-event.entity';
import { OutboxRelayService } from './outbox-relay.service';
import { ProcessedEvent } from './processed-event.entity';
import { RabbitMqService } from './rabbitmq.service';

@Controller('events')
export class EventsController {
  constructor(
    private readonly rabbitMq: RabbitMqService,
    private readonly outboxRelay: OutboxRelayService,
    @InjectRepository(OutboxEvent)
    private readonly outboxRepo: Repository<OutboxEvent>,
    @InjectRepository(ProcessedEvent)
    private readonly processedRepo: Repository<ProcessedEvent>,
    @InjectRepository(DeadLetterEvent)
    private readonly dlqRepo: Repository<DeadLetterEvent>,
  ) {}

  @Get('overview')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  async getOverview() {
    const [broker, outboxPending, outboxPublished, outboxFailed, dlqDead, processedTotal] =
      await Promise.all([
        this.rabbitMq.getHealthSnapshot(),
        this.outboxRepo.count({ where: { status: OutboxStatus.PENDING } }),
        this.outboxRepo.count({ where: { status: OutboxStatus.PUBLISHED } }),
        this.outboxRepo.count({ where: { status: OutboxStatus.FAILED } }),
        this.dlqRepo.count({ where: { status: DeadLetterStatus.DEAD } }),
        this.processedRepo.count(),
      ]);

    return {
      broker,
      outbox: {
        pending: outboxPending,
        published: outboxPublished,
        failed: outboxFailed,
      },
      dlq: {
        dead: dlqDead,
      },
      processedTotal,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('outbox')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  getOutbox(): Promise<OutboxEvent[]> {
    return this.outboxRepo.find({
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  @Get('processed')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  getProcessed(): Promise<ProcessedEvent[]> {
    return this.processedRepo.find({
      order: { processedAt: 'DESC' },
      take: 50,
    });
  }

  @Get('dlq')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  getDlq(): Promise<DeadLetterEvent[]> {
    return this.dlqRepo.find({
      order: { failedAt: 'DESC' },
      take: 50,
    });
  }

  @Post('outbox/dispatch')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  @HttpCode(HttpStatus.OK)
  dispatchOutbox() {
    return this.outboxRelay.dispatchPendingBatch();
  }

  /**
   * Intentionally republishes an existing outbox event with the EXACT same eventId
   * so reviewers can verify idempotent duplicate handling in `processed_events`.
   */
  @Post('outbox/:id/replay')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  @HttpCode(HttpStatus.OK)
  async replayOutboxEvent(@Param('id', new ParseUUIDPipe()) id: string) {
    const outbox = await this.outboxRepo.findOne({ where: { id } });
    if (!outbox) {
      throw new NotFoundException(`Outbox event "${id}" not found.`);
    }
    if (!this.rabbitMq.isReady()) {
      throw new ConflictException(
        'RabbitMQ broker is currently disconnected. Start RabbitMQ to replay events.',
      );
    }

    await this.rabbitMq.publishEvent(outbox.routingKey, outbox.payload, {
      'x-replayed-duplicate': true,
    });

    return {
      replayed: true,
      eventId: outbox.id,
      eventType: outbox.eventType,
      routingKey: outbox.routingKey,
      message:
        'Duplicate event republished with the same eventId — consumers will deduplicate via processed_events.',
    };
  }

  @Post('dlq/:id/requeue')
  @Roles(Role.Admin, Role.Manager)
  @HttpCode(HttpStatus.OK)
  async requeueDlq(@Param('id', new ParseUUIDPipe()) id: string) {
    const entry = await this.dlqRepo.findOne({ where: { id } });
    if (!entry) {
      throw new NotFoundException(`Dead letter event "${id}" not found.`);
    }
    if (!this.rabbitMq.isReady()) {
      throw new ConflictException('RabbitMQ broker is currently disconnected.');
    }

    const targetQueue =
      entry.consumerName === CONSUMER_NAMES.INVENTORY
        ? RABBITMQ_TOPOLOGY.INVENTORY_QUEUE
        : RABBITMQ_TOPOLOGY.NOTIFICATION_QUEUE;

    await this.rabbitMq.sendToQueue(targetQueue, entry.payload);
    entry.status = DeadLetterStatus.REQUEUED;
    entry.requeuedAt = new Date();
    await this.dlqRepo.save(entry);

    return {
      requeued: true,
      id: entry.id,
      eventId: entry.eventId,
      targetQueue,
    };
  }

  @Post('consumers/:consumer/state')
  @Roles(Role.Admin, Role.Manager)
  @HttpCode(HttpStatus.OK)
  async toggleConsumer(
    @Param('consumer') consumerParam: string,
    @Body() body: { paused: boolean },
  ) {
    let consumerName: ConsumerName;
    if (consumerParam === 'inventory' || consumerParam === CONSUMER_NAMES.INVENTORY) {
      consumerName = CONSUMER_NAMES.INVENTORY;
    } else if (
      consumerParam === 'notification' ||
      consumerParam === CONSUMER_NAMES.NOTIFICATION
    ) {
      consumerName = CONSUMER_NAMES.NOTIFICATION;
    } else {
      throw new BadRequestException(
        'Invalid consumer name. Use "inventory" or "notification".',
      );
    }

    return this.rabbitMq.setConsumerPaused(consumerName, Boolean(body?.paused));
  }
}

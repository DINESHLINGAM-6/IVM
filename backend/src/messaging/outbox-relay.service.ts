import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { OutboxEvent, OutboxStatus } from './outbox-event.entity';
import { RabbitMqService } from './rabbitmq.service';

/**
 * Transactional Outbox Relay Worker.
 *
 * Polls PostgreSQL `outbox_events` with `SELECT ... FOR UPDATE SKIP LOCKED`
 * so multiple NestJS instances can safely relay events without double-claiming rows.
 * If RabbitMQ is down, rows remain PENDING and are automatically published with
 * exponential backoff once the broker recovers.
 */
@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayService.name);
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly rabbitMq: RabbitMqService,
    private readonly configService: ConfigService,
  ) {
    this.pollIntervalMs = Number(
      this.configService.get<string>('OUTBOX_POLL_INTERVAL_MS', '2000'),
    );
    this.batchSize = Number(
      this.configService.get<string>('OUTBOX_BATCH_SIZE', '25'),
    );
  }

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.dispatchPendingBatch();
    }, this.pollIntervalMs);
    this.logger.log(
      `Outbox relay started (pollInterval=${this.pollIntervalMs}ms, batchSize=${this.batchSize})`,
    );
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async dispatchPendingBatch(): Promise<{
    claimed: number;
    published: number;
    failed: number;
  }> {
    if (this.running || !this.rabbitMq.isReady()) {
      return { claimed: 0, published: 0, failed: 0 };
    }

    this.running = true;
    const queryRunner = this.dataSource.createQueryRunner();
    let published = 0;
    let failed = 0;

    try {
      await queryRunner.connect();
      await queryRunner.startTransaction('READ COMMITTED');

      const pendingEvents = await queryRunner.manager
        .createQueryBuilder(OutboxEvent, 'e')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .where('e.status = :status', { status: OutboxStatus.PENDING })
        .andWhere('e.nextAttemptAt <= NOW()')
        .orderBy('e.createdAt', 'ASC')
        .take(this.batchSize)
        .getMany();

      if (pendingEvents.length === 0) {
        await queryRunner.commitTransaction();
        return { claimed: 0, published: 0, failed: 0 };
      }

      for (const row of pendingEvents) {
        try {
          await this.rabbitMq.publishEvent(row.routingKey, row.payload);
          row.status = OutboxStatus.PUBLISHED;
          row.attempts += 1;
          row.publishedAt = new Date();
          row.lastError = null;
          await queryRunner.manager.save(OutboxEvent, row);
          published += 1;
          this.logger.log(
            `Outbox PUBLISHED event=${row.id} type=${row.eventType} key=${row.routingKey}`,
          );
        } catch (err) {
          failed += 1;
          row.attempts += 1;
          row.lastError = (err as Error).message || 'Broker publish failed';

          if (row.attempts >= row.maxAttempts) {
            row.status = OutboxStatus.FAILED;
            this.logger.error(
              `Outbox event=${row.id} exceeded max attempts (${row.maxAttempts}): ${row.lastError}`,
            );
          } else {
            const backoffMs = Math.min(2000 * Math.pow(2, row.attempts - 1), 60_000);
            row.nextAttemptAt = new Date(Date.now() + backoffMs);
            this.logger.warn(
              `Outbox event=${row.id} publish failed (attempt ${row.attempts}/${row.maxAttempts}), retrying in ${backoffMs}ms`,
            );
          }
          await queryRunner.manager.save(OutboxEvent, row);
        }
      }

      await queryRunner.commitTransaction();
      return { claimed: pendingEvents.length, published, failed };
    } catch (err) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      this.logger.warn(
        `Outbox relay tick failed: ${(err as Error).message}`,
      );
      return { claimed: 0, published: 0, failed: 0 };
    } finally {
      await queryRunner.release();
      this.running = false;
    }
  }
}

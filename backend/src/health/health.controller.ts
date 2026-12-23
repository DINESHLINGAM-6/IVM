import { Controller, Get, HttpStatus, Optional, Res } from '@nestjs/common';
import { Response } from 'express';
import { DataSource } from 'typeorm';
import { Public } from '../auth/decorators/public.decorator';
import { FirebaseService } from '../firebase/firebase.service';
import { RabbitMqService } from '../messaging/rabbitmq.service';
import { RedisService } from '../redis/redis.service';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    @Optional() private readonly redisService?: RedisService,
    @Optional() private readonly firebaseService?: FirebaseService,
    @Optional() private readonly rabbitMqService?: RabbitMqService,
  ) {}

  @Get()
  async check(@Res({ passthrough: true }) res?: Response) {
    const dbStart = performance.now();
    let dbConnected = false;
    let dbError: string | null = null;

    try {
      await this.dataSource.query('SELECT 1');
      dbConnected = true;
    } catch (err) {
      dbError = (err as Error).message || 'PostgreSQL connection check failed.';
    }

    const dbLatencyMs = Math.round((performance.now() - dbStart) * 100) / 100;
    const pool = (
      this.dataSource.driver as {
        master?: {
          totalCount?: number;
          idleCount?: number;
          waitingCount?: number;
          options?: { max?: number; min?: number };
        };
      }
    )?.master;

    const redis = this.redisService
      ? await this.redisService.getHealthSnapshot()
      : undefined;
    const firebase = this.firebaseService
      ? this.firebaseService.getHealthSnapshot()
      : undefined;
    const rabbitmq = this.rabbitMqService
      ? await this.rabbitMqService.getHealthSnapshot()
      : undefined;

    const redisDegraded = Boolean(redis && redis.enabled && redis.status !== 'connected');
    const firebaseDegraded = Boolean(
      firebase && firebase.enabled && firebase.status !== 'connected',
    );
    const rabbitmqDegraded = Boolean(
      rabbitmq && rabbitmq.enabled && rabbitmq.status !== 'connected',
    );

    const payload = {
      status: !dbConnected
        ? 'unavailable'
        : redisDegraded || firebaseDegraded || rabbitmqDegraded
          ? 'degraded'
          : 'ok',
      database: dbConnected ? 'connected' : 'unavailable',
      driver: 'postgresql',
      postgresql: {
        status: dbConnected ? 'connected' : 'unavailable',
        latencyMs: dbLatencyMs,
        error: dbError,
        pool: pool
          ? {
              max: pool.options?.max ?? null,
              min: pool.options?.min ?? null,
              totalCount: pool.totalCount ?? 0,
              idleCount: pool.idleCount ?? 0,
              waitingCount: pool.waitingCount ?? 0,
            }
          : undefined,
      },
      pool: pool
        ? {
            max: pool.options?.max ?? null,
            min: pool.options?.min ?? null,
            totalCount: pool.totalCount ?? 0,
            idleCount: pool.idleCount ?? 0,
            waitingCount: pool.waitingCount ?? 0,
          }
        : undefined,
      redis,
      firebase,
      rabbitmq,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    if (!dbConnected && res) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return payload;
  }
}

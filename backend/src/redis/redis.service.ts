import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export interface CacheReadResult<T> {
  hit: boolean;
  value?: T;
  ttlRemainingSeconds?: number | null;
  bypassReason?: string;
}

export interface RedisHealthSnapshot {
  enabled: boolean;
  status: 'connected' | 'disconnected' | 'disabled';
  host: string;
  port: number;
  latencyMs: number | null;
  lastError: string | null;
  defaultProductTtlSeconds: number;
  defaultListTtlSeconds: number;
  metrics: {
    hits: number;
    misses: number;
    hitRatePercent: number;
    invalidations: number;
    errors: number;
  };
}

/**
 * Fail-open Redis client wrapper.
 * If Redis is disabled, slow, or unreachable, every cache read/write/invalidation
 * degrades cleanly so PostgreSQL continues serving authoritative data.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private readonly enabled: boolean;
  private readonly host: string;
  private readonly port: number;
  private readonly password?: string;
  private readonly db: number;
  private readonly keyPrefix: string;
  readonly productTtlSeconds: number;
  readonly listTtlSeconds: number;
  private readonly connectTimeoutMs: number;
  private readonly commandTimeoutMs: number;

  private lastError: string | null = null;
  private hits = 0;
  private misses = 0;
  private invalidations = 0;
  private errors = 0;

  constructor(private readonly configService: ConfigService) {
    this.enabled =
      this.configService.get<string>('REDIS_ENABLED', 'true').toLowerCase() ===
      'true';
    this.host = this.configService.get<string>('REDIS_HOST', 'localhost');
    this.port = Number(this.configService.get<string>('REDIS_PORT', '6379'));
    const rawPassword = this.configService.get<string>('REDIS_PASSWORD', '');
    this.password = rawPassword.trim().length > 0 ? rawPassword : undefined;
    this.db = Number(this.configService.get<string>('REDIS_DB', '0'));
    this.keyPrefix = this.configService.get<string>('REDIS_KEY_PREFIX', 'ivm:');
    this.productTtlSeconds = Number(
      this.configService.get<string>('REDIS_PRODUCT_TTL_SECONDS', '60'),
    );
    this.listTtlSeconds = Number(
      this.configService.get<string>('REDIS_LIST_TTL_SECONDS', '30'),
    );
    this.connectTimeoutMs = Number(
      this.configService.get<string>('REDIS_CONNECT_TIMEOUT_MS', '2000'),
    );
    this.commandTimeoutMs = Number(
      this.configService.get<string>('REDIS_COMMAND_TIMEOUT_MS', '1500'),
    );
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      this.logger.warn('Redis caching is disabled via REDIS_ENABLED=false.');
      return;
    }

    this.client = new Redis({
      host: this.host,
      port: this.port,
      password: this.password,
      db: this.db,
      keyPrefix: this.keyPrefix,
      lazyConnect: true,
      connectTimeout: this.connectTimeoutMs,
      commandTimeout: this.commandTimeoutMs,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => Math.min(times * 500, 10_000),
    });

    this.client.on('ready', () => {
      this.lastError = null;
      this.logger.log(`Redis connected at ${this.host}:${this.port} (db ${this.db})`);
    });

    this.client.on('error', (err: Error) => {
      this.lastError = err.message || 'Redis connection error';
      this.errors += 1;
      this.logger.warn(`Redis error (falling back to PostgreSQL): ${this.lastError}`);
    });

    this.client.on('close', () => {
      this.logger.warn('Redis connection closed.');
    });

    try {
      await this.client.connect();
    } catch (err) {
      this.lastError = (err as Error).message || 'Initial Redis connection failed';
      this.logger.warn(
        `Redis unavailable at startup (${this.lastError}). API will serve reads from PostgreSQL until Redis recovers.`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
      this.client = null;
    }
  }

  isReady(): boolean {
    return Boolean(this.enabled && this.client && this.client.status === 'ready');
  }

  async getJson<T>(key: string): Promise<CacheReadResult<T>> {
    if (!this.enabled) {
      return { hit: false, bypassReason: 'redis_disabled' };
    }
    if (!this.isReady() || !this.client) {
      this.misses += 1;
      return { hit: false, bypassReason: 'redis_unavailable' };
    }

    try {
      const pipeline = this.client.pipeline();
      pipeline.get(key);
      pipeline.ttl(key);
      const results = await pipeline.exec();

      const raw = results?.[0]?.[1] as string | null | undefined;
      const ttl = results?.[1]?.[1] as number | undefined;

      if (!raw) {
        this.misses += 1;
        return { hit: false };
      }

      const parsed = JSON.parse(raw) as T;
      this.hits += 1;
      return {
        hit: true,
        value: parsed,
        ttlRemainingSeconds: typeof ttl === 'number' && ttl >= 0 ? ttl : null,
      };
    } catch (err) {
      this.errors += 1;
      this.misses += 1;
      this.lastError = (err as Error).message;
      this.logger.warn(`Redis GET failed for "${key}": ${this.lastError}`);
      return { hit: false, bypassReason: 'redis_error' };
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    if (!this.isReady() || !this.client) {
      return false;
    }

    try {
      const serialized = JSON.stringify(value);
      if (ttlSeconds > 0) {
        await this.client.set(key, serialized, 'EX', ttlSeconds);
      } else {
        await this.client.set(key, serialized);
      }
      return true;
    } catch (err) {
      this.errors += 1;
      this.lastError = (err as Error).message;
      this.logger.warn(`Redis SET failed for "${key}": ${this.lastError}`);
      return false;
    }
  }

  async del(...keys: string[]): Promise<number> {
    if (!this.isReady() || !this.client || keys.length === 0) {
      return 0;
    }

    try {
      const deleted = await this.client.del(...keys);
      this.invalidations += deleted;
      return deleted;
    } catch (err) {
      this.errors += 1;
      this.lastError = (err as Error).message;
      this.logger.warn(`Redis DEL failed: ${this.lastError}`);
      return 0;
    }
  }

  /**
   * Non-blocking prefix invalidation using SCAN instead of KEYS *.
   */
  async delByPattern(pattern: string): Promise<number> {
    if (!this.isReady() || !this.client) {
      return 0;
    }

    const fullPattern = `${this.keyPrefix}${pattern}`;
    let cursor = '0';
    let deletedTotal = 0;

    try {
      do {
        const [nextCursor, matchedKeys] = await this.client.scan(
          cursor,
          'MATCH',
          fullPattern,
          'COUNT',
          100,
        );
        cursor = nextCursor;

        if (matchedKeys.length > 0) {
          // Strip keyPrefix because ioredis automatically prepends it on del().
          const unprefixed = matchedKeys.map((k) =>
            k.startsWith(this.keyPrefix) ? k.slice(this.keyPrefix.length) : k,
          );
          const count = await this.client.del(...unprefixed);
          deletedTotal += count;
        }
      } while (cursor !== '0');

      this.invalidations += deletedTotal;
      return deletedTotal;
    } catch (err) {
      this.errors += 1;
      this.lastError = (err as Error).message;
      this.logger.warn(`Redis SCAN/DEL failed for "${pattern}": ${this.lastError}`);
      return 0;
    }
  }

  /**
   * Invalidates derived inventory read caches after an authoritative PostgreSQL commit.
   */
  async invalidateInventoryCaches(options?: {
    productId?: string;
    includeAllProducts?: boolean;
  }): Promise<void> {
    if (!this.isReady()) {
      return;
    }

    const directKeys = ['categories:list', 'dashboard:summary'];
    if (options?.productId) {
      directKeys.push(`products:item:${options.productId}`);
    }

    await Promise.all([
      this.del(...directKeys),
      this.delByPattern('products:list:*'),
      options?.includeAllProducts
        ? this.delByPattern('products:item:*')
        : Promise.resolve(0),
    ]);
  }

  async getHealthSnapshot(): Promise<RedisHealthSnapshot> {
    let latencyMs: number | null = null;
    if (this.isReady() && this.client) {
      const start = performance.now();
      try {
        await this.client.ping();
        latencyMs = Math.round((performance.now() - start) * 100) / 100;
        this.lastError = null;
      } catch (err) {
        this.errors += 1;
        this.lastError = (err as Error).message;
      }
    }

    const totalLookups = this.hits + this.misses;
    const hitRatePercent =
      totalLookups > 0 ? Math.round((this.hits / totalLookups) * 1000) / 10 : 0;

    return {
      enabled: this.enabled,
      status: !this.enabled
        ? 'disabled'
        : this.isReady()
          ? 'connected'
          : 'disconnected',
      host: this.host,
      port: this.port,
      latencyMs,
      lastError: this.lastError,
      defaultProductTtlSeconds: this.productTtlSeconds,
      defaultListTtlSeconds: this.listTtlSeconds,
      metrics: {
        hits: this.hits,
        misses: this.misses,
        hitRatePercent,
        invalidations: this.invalidations,
        errors: this.errors,
      },
    };
  }
}

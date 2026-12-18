import { existsSync, readFileSync } from 'fs';
import * as path from 'path';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  App,
  Credential,
  ServiceAccount,
  cert,
  deleteApp,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { Database, getDatabase } from 'firebase-admin/database';
import { Subject } from 'rxjs';
import { Product } from '../products/product.entity';

export type InventoryRealtimeEventType =
  | 'PRODUCT_CREATED'
  | 'PRODUCT_UPDATED'
  | 'PRODUCT_DELETED'
  | 'STOCK_ADJUSTED';

export interface FirebaseProductSnapshot {
  id: string;
  sku: string;
  name: string;
  price: number;
  quantity: number;
  lowStockThreshold: number;
  categoryId: string;
  categoryName: string | null;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  updatedAt: string;
}

export interface InventoryRealtimeEvent {
  eventId: string;
  type: InventoryRealtimeEventType;
  productId: string;
  sku?: string;
  productName?: string;
  previousQuantity?: number;
  newQuantity?: number;
  quantityChange?: number;
  reason?: string;
  source: 'firebase_rtdb' | 'backend_sse';
  firebaseSynced: boolean;
  timestamp: string;
  product?: FirebaseProductSnapshot;
}

export interface FirebaseHealthSnapshot {
  enabled: boolean;
  status: 'connected' | 'unconfigured' | 'degraded' | 'disabled';
  databaseUrl: string | null;
  emulatorHost: string | null;
  lastError: string | null;
  lastSyncAt: string | null;
  metrics: {
    syncSuccessCount: number;
    syncFailureCount: number;
  };
}

/**
 * Publishes committed PostgreSQL inventory changes to Firebase Realtime Database.
 * PostgreSQL remains the authoritative source of truth; Firebase RTDB handles
 * real-time client synchronization and degrades non-fatally when unavailable.
 */
@Injectable()
export class FirebaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FirebaseService.name);
  private readonly enabled: boolean;
  private readonly databaseUrl: string | null;
  private readonly emulatorHost: string | null;
  private readonly syncTimeoutMs: number;

  private app: App | null = null;
  private db: Database | null = null;
  private lastError: string | null = null;
  private lastSyncAt: string | null = null;
  private syncSuccessCount = 0;
  private syncFailureCount = 0;

  readonly events$ = new Subject<InventoryRealtimeEvent>();

  constructor(private readonly configService: ConfigService) {
    this.enabled =
      this.configService.get<string>('FIREBASE_ENABLED', 'false').toLowerCase() ===
      'true';
    const rawUrl = this.configService.get<string>('FIREBASE_DATABASE_URL', '').trim();
    this.databaseUrl = rawUrl.length > 0 ? rawUrl.replace(/\/+$/, '') : null;
    const rawEmulator = this.configService
      .get<string>('FIREBASE_DATABASE_EMULATOR_HOST', '')
      .trim();
    this.emulatorHost = rawEmulator.length > 0 ? rawEmulator : null;
    this.syncTimeoutMs = Number(
      this.configService.get<string>('FIREBASE_SYNC_TIMEOUT_MS', '2500'),
    );
  }

  onModuleInit(): void {
    if (!this.enabled) {
      this.logger.log('Firebase Realtime Database sync is disabled (FIREBASE_ENABLED=false).');
      return;
    }

    if (!this.databaseUrl) {
      this.lastError = 'FIREBASE_DATABASE_URL is not configured.';
      this.logger.warn(this.lastError);
      return;
    }

    try {
      if (this.emulatorHost && !process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
        process.env.FIREBASE_DATABASE_EMULATOR_HOST = this.emulatorHost;
      }

      const credential = this.resolveCredential();
      const existingApp = getApps().find((a) => a.name === 'ivm-rtdb');
      this.app =
        existingApp ??
        initializeApp(
          {
            ...(credential ? { credential } : {}),
            databaseURL: this.databaseUrl,
          },
          'ivm-rtdb',
        );

      this.db = getDatabase(this.app);
      this.lastError = null;
      this.logger.log(
        `Firebase Realtime Database initialized (${this.databaseUrl}${this.emulatorHost ? ` via emulator ${this.emulatorHost}` : ''})`,
      );
    } catch (err) {
      this.lastError = (err as Error).message || 'Firebase initialization failed';
      this.logger.warn(
        `Firebase RTDB unavailable (${this.lastError}). PostgreSQL writes will proceed without live RTDB push.`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.events$.complete();
    if (this.app) {
      try {
        await deleteApp(this.app);
      } catch {
        // Ignore shutdown cleanup errors
      }
      this.app = null;
      this.db = null;
    }
  }

  isReady(): boolean {
    return Boolean(this.enabled && this.db);
  }

  async syncProductUpsert(
    type: Exclude<InventoryRealtimeEventType, 'PRODUCT_DELETED'>,
    product: Product,
    meta?: {
      previousQuantity?: number;
      quantityChange?: number;
      reason?: string;
    },
  ): Promise<InventoryRealtimeEvent> {
    const snapshot = this.toSnapshot(product);
    const event: InventoryRealtimeEvent = {
      eventId: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type,
      productId: product.id,
      sku: product.sku,
      productName: product.name,
      previousQuantity: meta?.previousQuantity,
      newQuantity: product.quantity,
      quantityChange: meta?.quantityChange,
      reason: meta?.reason,
      source: 'backend_sse',
      firebaseSynced: false,
      timestamp: new Date().toISOString(),
      product: snapshot,
    };

    if (this.isReady() && this.db) {
      const synced = await this.writeWithTimeout(async () => {
        await this.db!.ref(`inventory/products/${product.id}`).set(snapshot);
        await this.db!.ref('inventory/lastEvent').set({
          ...event,
          source: 'firebase_rtdb',
          firebaseSynced: true,
        });
      });
      event.firebaseSynced = synced;
      if (synced) {
        event.source = 'firebase_rtdb';
      }
    }

    this.events$.next(event);
    return event;
  }

  async syncProductDelete(
    productId: string,
    sku?: string,
    productName?: string,
  ): Promise<InventoryRealtimeEvent> {
    const event: InventoryRealtimeEvent = {
      eventId: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'PRODUCT_DELETED',
      productId,
      sku,
      productName,
      source: 'backend_sse',
      firebaseSynced: false,
      timestamp: new Date().toISOString(),
    };

    if (this.isReady() && this.db) {
      const synced = await this.writeWithTimeout(async () => {
        await this.db!.ref(`inventory/products/${productId}`).remove();
        await this.db!.ref('inventory/lastEvent').set({
          ...event,
          source: 'firebase_rtdb',
          firebaseSynced: true,
        });
      });
      event.firebaseSynced = synced;
      if (synced) {
        event.source = 'firebase_rtdb';
      }
    }

    this.events$.next(event);
    return event;
  }

  getHealthSnapshot(): FirebaseHealthSnapshot {
    let status: FirebaseHealthSnapshot['status'] = 'disabled';
    if (this.enabled) {
      if (!this.databaseUrl) {
        status = 'unconfigured';
      } else if (this.db && !this.lastError) {
        status = 'connected';
      } else {
        status = 'degraded';
      }
    }

    return {
      enabled: this.enabled,
      status,
      databaseUrl: this.databaseUrl,
      emulatorHost: this.emulatorHost,
      lastError: this.lastError,
      lastSyncAt: this.lastSyncAt,
      metrics: {
        syncSuccessCount: this.syncSuccessCount,
        syncFailureCount: this.syncFailureCount,
      },
    };
  }

  private toSnapshot(product: Product): FirebaseProductSnapshot {
    let stockStatus: FirebaseProductSnapshot['stockStatus'] = 'in_stock';
    if (product.quantity === 0) {
      stockStatus = 'out_of_stock';
    } else if (product.quantity <= product.lowStockThreshold) {
      stockStatus = 'low_stock';
    }

    return {
      id: product.id,
      sku: product.sku,
      name: product.name,
      price: Number(product.price),
      quantity: product.quantity,
      lowStockThreshold: product.lowStockThreshold,
      categoryId: product.categoryId,
      categoryName: product.category?.name ?? null,
      stockStatus,
      updatedAt:
        product.updatedAt instanceof Date
          ? product.updatedAt.toISOString()
          : String(product.updatedAt ?? new Date().toISOString()),
    };
  }

  private async writeWithTimeout(fn: () => Promise<void>): Promise<boolean> {
    let timer: NodeJS.Timeout | null = null;
    try {
      await Promise.race([
        fn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Firebase sync timed out after ${this.syncTimeoutMs}ms`)),
            this.syncTimeoutMs,
          );
        }),
      ]);
      this.syncSuccessCount += 1;
      this.lastSyncAt = new Date().toISOString();
      this.lastError = null;
      return true;
    } catch (err) {
      this.syncFailureCount += 1;
      this.lastError = (err as Error).message || 'Firebase RTDB write failed';
      this.logger.warn(
        `Firebase RTDB sync failed (PostgreSQL commit preserved): ${this.lastError}`,
      );
      return false;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  private resolveCredential(): Credential | undefined {
    const accountPath = this.configService
      .get<string>('FIREBASE_SERVICE_ACCOUNT_PATH', '')
      .trim();
    if (accountPath) {
      const resolvedPath = existsSync(accountPath)
        ? accountPath
        : path.resolve(__dirname, '..', '..', accountPath);
      const parsed = JSON.parse(readFileSync(resolvedPath, 'utf8')) as ServiceAccount;
      return cert(parsed);
    }

    const rawJson = this.configService
      .get<string>('FIREBASE_SERVICE_ACCOUNT_JSON', '')
      .trim();
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as ServiceAccount;
      return cert(parsed);
    }

    const projectId = this.configService.get<string>('FIREBASE_PROJECT_ID', '').trim();
    const clientEmail = this.configService.get<string>('FIREBASE_CLIENT_EMAIL', '').trim();
    const privateKey = this.configService
      .get<string>('FIREBASE_PRIVATE_KEY', '')
      .replace(/\\n/g, '\n')
      .trim();

    if (projectId && clientEmail && privateKey) {
      return cert({ projectId, clientEmail, privateKey });
    }

    return undefined;
  }
}

import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { Subject, firstValueFrom } from 'rxjs';
import { InventoryRealtimeEvent } from '../models/inventory.models';
import { ApiService } from './api.service';

@Injectable({ providedIn: 'root' })
export class RealtimeSyncService implements OnDestroy {
  private readonly api = inject(ApiService);

  private backendStream: EventSource | null = null;
  private firebaseStream: EventSource | null = null;
  private started = false;

  readonly connected = signal(false);
  readonly transport = signal<'firebase_rtdb' | 'backend_sse' | 'disconnected'>('disconnected');
  readonly firebaseStatus = signal<'connected' | 'unconfigured' | 'degraded' | 'disabled'>('disabled');
  readonly firebaseUrl = signal<string | null>(null);
  readonly events = signal<InventoryRealtimeEvent[]>([]);
  readonly lastSyncTimestamp = signal<string | null>(null);

  private readonly eventSubject = new Subject<InventoryRealtimeEvent>();
  readonly events$ = this.eventSubject.asObservable();

  async connect(): Promise<void> {
    if (this.started || typeof EventSource === 'undefined') {
      return;
    }
    this.started = true;

    try {
      const status = await firstValueFrom(this.api.getRealtimeStatus());
      this.firebaseStatus.set(status.status);
      this.firebaseUrl.set(status.databaseUrl);

      if (status.enabled && status.databaseUrl && status.status === 'connected') {
        this.connectFirebaseRestStream(status.databaseUrl);
      }
    } catch {
      this.firebaseStatus.set('degraded');
    }

    this.connectBackendSse();
  }

  private connectBackendSse(): void {
    this.backendStream?.close();
    const es = new EventSource(`${this.api.baseUrl}/realtime/stream`);
    this.backendStream = es;

    es.onopen = () => {
      this.connected.set(true);
      if (this.transport() === 'disconnected') {
        this.transport.set('backend_sse');
      }
    };

    es.addEventListener('inventory-update', (msg: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(msg.data) as InventoryRealtimeEvent;
        this.pushEvent(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.onerror = () => {
      if (!this.firebaseStream || this.firebaseStream.readyState !== EventSource.OPEN) {
        this.connected.set(false);
        this.transport.set('disconnected');
      }
    };
  }

  /**
   * Connects directly to Firebase Realtime Database's native SSE REST streaming protocol
   * (`<databaseUrl>/inventory/lastEvent.json`) when RTDB is configured.
   */
  private connectFirebaseRestStream(databaseUrl: string): void {
    try {
      const cleanUrl = databaseUrl.replace(/\/+$/, '');
      const es = new EventSource(`${cleanUrl}/inventory/lastEvent.json`);
      this.firebaseStream = es;

      es.onopen = () => {
        this.connected.set(true);
        this.transport.set('firebase_rtdb');
      };

      const handleRtdbFrame = (msg: MessageEvent<string>) => {
        try {
          const frame = JSON.parse(msg.data) as { data?: InventoryRealtimeEvent | null };
          if (frame?.data && frame.data.eventId) {
            this.pushEvent({ ...frame.data, source: 'firebase_rtdb', firebaseSynced: true });
          }
        } catch {
          // Ignore non-JSON keep-alive frames
        }
      };

      es.addEventListener('put', handleRtdbFrame);
      es.addEventListener('patch', handleRtdbFrame);
      es.onerror = () => {
        this.firebaseStatus.set('degraded');
      };
    } catch {
      this.firebaseStatus.set('degraded');
    }
  }

  private pushEvent(event: InventoryRealtimeEvent): void {
    const existing = this.events();
    if (existing.some((e) => e.eventId === event.eventId)) {
      return;
    }

    this.lastSyncTimestamp.set(event.timestamp);
    this.events.update((list) => [event, ...list].slice(0, 20));
    this.eventSubject.next(event);
  }

  ngOnDestroy(): void {
    this.backendStream?.close();
    this.firebaseStream?.close();
    this.eventSubject.complete();
  }
}

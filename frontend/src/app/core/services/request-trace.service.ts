import { Injectable, computed, signal } from '@angular/core';
import { HttpTraceEntry } from '../models/inventory.models';

@Injectable({ providedIn: 'root' })
export class RequestTraceService {
  private readonly maxEntries = 40;
  readonly entries = signal<HttpTraceEntry[]>([]);
  readonly drawerOpen = signal(false);
  readonly selectedEntryId = signal<string | null>(null);

  readonly latestEntry = computed<HttpTraceEntry | null>(() => this.entries()[0] ?? null);
  readonly selectedEntry = computed<HttpTraceEntry | null>(() => {
    const id = this.selectedEntryId();
    const list = this.entries();
    return list.find((e) => e.id === id) ?? list[0] ?? null;
  });

  readonly errorCount = computed(
    () => this.entries().filter((entry) => !entry.ok).length,
  );

  record(entry: HttpTraceEntry): void {
    this.entries.update((current) =>
      [entry, ...current].slice(0, this.maxEntries),
    );
    this.selectedEntryId.set(entry.id);
  }

  openDrawer(): void {
    this.drawerOpen.set(true);
  }

  closeDrawer(): void {
    this.drawerOpen.set(false);
  }

  toggleDrawer(): void {
    this.drawerOpen.update((v) => !v);
  }

  selectEntry(id: string): void {
    this.selectedEntryId.set(id);
  }

  clear(): void {
    this.entries.set([]);
    this.selectedEntryId.set(null);
  }
}

import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { StockMovement, StockMovementType } from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../core/services/toast.service';

@Component({
  selector: 'app-movements-page',
  standalone: true,
  imports: [DatePipe, FormsModule],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-slate-900">
            Stock Movements Ledger
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Append-only audit log of every transactional stock <code class="font-mono">IN</code>, <code class="font-mono">OUT</code>, and <code class="font-mono">ADJUSTMENT</code>.
          </p>
        </div>
        <button
          type="button"
          (click)="loadMovements()"
          class="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Refresh Ledger
        </button>
      </div>

      <!-- Filters -->
      <div class="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label="Filter movements by type" class="flex flex-wrap gap-2">
          @for (opt of typeFilters; track opt.value) {
            <button
              type="button"
              [attr.aria-pressed]="selectedType() === opt.value"
              (click)="selectType(opt.value)"
              class="min-h-10 rounded-full px-3.5 py-1.5 text-xs font-semibold transition"
              [class]="
                selectedType() === opt.value
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              "
            >
              {{ opt.label }}
            </button>
          }
        </div>
        <div class="w-full sm:max-w-xs">
          <label for="movements-search" class="sr-only">Search stock movements by product, SKU, reason, or reference</label>
          <input
            id="movements-search"
            type="search"
            [ngModel]="search()"
            (ngModelChange)="onSearch($event)"
            placeholder="Search product, SKU, reason, or ref..."
            class="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      @if (loading()) {
        <div role="status" class="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-600">
          Loading movement history...
        </div>
      } @else if (movements().length === 0) {
        <div class="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-600">
          No stock movements match the active filter.
        </div>
      } @else {
        <div class="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-slate-200 text-left text-sm">
              <caption class="sr-only">Stock movements audit ledger</caption>
              <thead class="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th scope="col" class="px-5 py-3.5">Timestamp</th>
                  <th scope="col" class="px-5 py-3.5">Type</th>
                  <th scope="col" class="px-5 py-3.5">Product</th>
                  <th scope="col" class="px-5 py-3.5">Delta Flow</th>
                  <th scope="col" class="px-5 py-3.5">Reason</th>
                  <th scope="col" class="px-5 py-3.5">Reference</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                @for (mov of movements(); track mov.id) {
                  <tr class="hover:bg-slate-50/70">
                    <td class="whitespace-nowrap px-5 py-3.5 text-xs text-slate-600">
                      {{ mov.createdAt | date: 'medium' }}
                    </td>
                    <td class="px-5 py-3.5">
                      <span
                        class="rounded-md px-2 py-0.5 font-mono text-xs font-semibold"
                        [class]="
                          mov.type === 'IN'
                            ? 'bg-emerald-50 text-emerald-800'
                            : mov.type === 'OUT'
                              ? 'bg-rose-50 text-rose-800'
                              : 'bg-indigo-50 text-indigo-800'
                        "
                      >
                        {{ mov.type }}
                      </span>
                    </td>
                    <td class="px-5 py-3.5">
                      <p class="font-medium text-slate-900">{{ mov.product?.name }}</p>
                      <p class="font-mono text-xs text-slate-600">{{ mov.product?.sku }}</p>
                    </td>
                    <td class="px-5 py-3.5 font-mono text-xs">
                      <span class="text-slate-600">{{ mov.previousQuantity }}</span>
                      <span aria-hidden="true" class="mx-1.5 text-slate-500">→</span>
                      <span class="font-bold text-slate-900">{{ mov.newQuantity }}</span>
                      <span
                        class="ml-2 rounded px-1.5 py-0.5 font-bold"
                        [class]="
                          mov.quantityChange > 0
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-rose-50 text-rose-800'
                        "
                      >
                        {{ mov.quantityChange > 0 ? '+' : '' }}{{ mov.quantityChange }}
                      </span>
                    </td>
                    <td class="px-5 py-3.5 text-xs text-slate-700">{{ mov.reason }}</td>
                    <td class="px-5 py-3.5 font-mono text-xs text-slate-600">
                      {{ mov.referenceCode || '—' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }

      @if (totalPages() > 1) {
        <nav aria-label="Stock ledger pagination" class="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm">
          <span class="text-slate-700">
            Page <strong>{{ page() }}</strong> of <strong>{{ totalPages() }}</strong> ({{ total() }} records)
          </span>
          <div class="flex gap-2">
            <button
              type="button"
              [disabled]="page() <= 1"
              (click)="goToPage(page() - 1)"
              class="min-h-10 rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              [disabled]="page() >= totalPages()"
              (click)="goToPage(page() + 1)"
              class="min-h-10 rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </nav>
      }
    </div>
  `,
})
export class MovementsPageComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly search$ = new Subject<string>();

  readonly typeFilters: Array<{ value: StockMovementType | ''; label: string }> = [
    { value: '', label: 'All Movements' },
    { value: 'IN', label: '+ Stock In' },
    { value: 'OUT', label: '− Stock Out' },
    { value: 'ADJUSTMENT', label: '= Cycle Adjustments' },
  ];

  readonly loading = signal(true);
  readonly movements = signal<StockMovement[]>([]);
  readonly selectedType = signal<StockMovementType | ''>('');
  readonly search = signal('');
  readonly page = signal(1);
  readonly total = signal(0);
  readonly totalPages = signal(1);

  constructor() {
    this.search$.pipe(debounceTime(300), distinctUntilChanged()).subscribe((term) => {
      this.search.set(term);
      this.page.set(1);
      void this.loadMovements();
    });
  }

  async ngOnInit(): Promise<void> {
    await this.loadMovements();
  }

  async loadMovements(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(
        this.api.getStockMovements({
          type: this.selectedType(),
          search: this.search(),
          page: this.page(),
          limit: 20,
        }),
      );
      this.movements.set(res.items);
      this.total.set(res.meta.total);
      this.totalPages.set(res.meta.totalPages);
    } catch (err) {
      this.toast.error('Failed to load stock ledger', this.api.parseError(err).message);
    } finally {
      this.loading.set(false);
    }
  }

  selectType(type: StockMovementType | ''): void {
    this.selectedType.set(type);
    this.page.set(1);
    void this.loadMovements();
  }

  onSearch(term: string): void {
    this.search$.next(term);
  }

  goToPage(next: number): void {
    this.page.set(next);
    void this.loadMovements();
  }
}

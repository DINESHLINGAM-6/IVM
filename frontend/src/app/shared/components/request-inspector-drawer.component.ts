import { DatePipe, JsonPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { RequestTraceService } from '../../core/services/request-trace.service';
import { ToastService } from '../../core/services/toast.service';
import { FocusTrapDialogDirective } from '../directives/focus-trap-dialog.directive';

@Component({
  selector: 'app-request-inspector-drawer',
  standalone: true,
  imports: [DatePipe, JsonPipe, FocusTrapDialogDirective],
  template: `
    @if (traceService.drawerOpen()) {
      <div class="fixed inset-0 z-50 flex justify-end">
        <div
          class="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
          aria-hidden="true"
          (click)="traceService.closeDrawer()"
        ></div>

        <aside
          id="request-inspector-drawer"
          appDialogTrap
          (escapePressed)="traceService.closeDrawer()"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspector-drawer-title"
          class="relative z-10 flex h-full w-full max-w-3xl flex-col border-l border-slate-700 bg-slate-950 text-slate-100 shadow-2xl"
        >
          <!-- Header -->
          <div class="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <div>
              <div class="flex items-center gap-2">
                <span class="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden="true"></span>
                <h2 id="inspector-drawer-title" class="text-base font-semibold text-white">
                  Live Request Lifecycle &amp; ACID Inspector
                </h2>
              </div>
              <p class="mt-0.5 text-xs text-slate-300">
                Real-time HTTP/REST calls, validation responses, and PostgreSQL transaction steps
              </p>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                (click)="traceService.clear()"
                class="min-h-10 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Clear
              </button>
              <button
                type="button"
                (click)="traceService.closeDrawer()"
                aria-label="Close request inspector"
                class="min-h-10 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Close <span aria-hidden="true">✕</span>
              </button>
            </div>
          </div>

          <!-- Interactive Guardrail Triggers -->
          <div class="border-b border-slate-800 bg-slate-900/70 px-5 py-3">
            <p class="mb-2 text-[11px] font-semibold uppercase tracking-wider text-indigo-200">
              Demo API Guardrails &amp; ACID Rollback (Watch Live Trace)
            </p>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                [disabled]="demoRunning()"
                (click)="triggerInvalidDtoDemo()"
                class="min-h-10 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
              >
                1. Test DTO Validation (400)
              </button>
              <button
                type="button"
                [disabled]="demoRunning()"
                (click)="triggerInsufficientStockDemo()"
                class="min-h-10 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/25 disabled:opacity-50"
              >
                2. Test Stock Rollback (409)
              </button>
              <button
                type="button"
                [disabled]="demoRunning()"
                (click)="triggerFkRestrictDemo()"
                class="min-h-10 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-100 hover:bg-sky-500/25 disabled:opacity-50"
              >
                3. Test FK Delete Restrict (409)
              </button>
            </div>
          </div>

          <!-- Main Split Body -->
          <div class="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
            <!-- Request History List -->
            <div
              aria-label="Captured HTTP requests"
              class="overflow-y-auto border-b border-slate-800 md:col-span-5 md:border-b-0 md:border-r"
            >
              @if (traceService.entries().length === 0) {
                <div class="p-6 text-center text-xs text-slate-300">
                  Perform any action in the UI (or click a Guardrail Demo above) to inspect the live request/response lifecycle.
                </div>
              } @else {
                <div class="divide-y divide-slate-800/80" role="listbox" aria-label="Request trace entries">
                  @for (entry of traceService.entries(); track entry.id) {
                    <button
                      type="button"
                      role="option"
                      [attr.aria-selected]="traceService.selectedEntry()?.id === entry.id"
                      (click)="traceService.selectEntry(entry.id)"
                      class="w-full px-4 py-3 text-left transition-colors hover:bg-slate-900"
                      [class.bg-slate-900]="traceService.selectedEntry()?.id === entry.id"
                    >
                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2">
                          <span
                            class="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
                            [class]="methodBadge(entry.method)"
                          >
                            {{ entry.method }}
                          </span>
                          <span
                            class="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
                            [class]="statusBadge(entry.statusCode)"
                          >
                            {{ entry.statusCode || 'NET' }}
                          </span>
                        </div>
                        <span class="font-mono text-[11px] text-slate-300">
                          {{ entry.clientDurationMs }}ms
                        </span>
                      </div>
                      <p class="mt-1.5 truncate font-mono text-xs text-slate-100">
                        {{ entry.path }}
                      </p>
                      <p class="mt-0.5 text-[10px] text-slate-300">
                        {{ entry.timestamp | date: 'HH:mm:ss.SSS' }} • {{ entry.requestId }}
                      </p>
                    </button>
                  }
                </div>
              }
            </div>

            <!-- Selected Entry Details -->
            <div class="overflow-y-auto p-5 md:col-span-7">
              @if (traceService.selectedEntry(); as selected) {
                <div class="space-y-4">
                  <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2">
                        <span
                          class="rounded px-2 py-0.5 font-mono text-xs font-bold"
                          [class]="methodBadge(selected.method)"
                        >
                          {{ selected.method }}
                        </span>
                        <span
                          class="rounded px-2 py-0.5 font-mono text-xs font-bold"
                          [class]="statusBadge(selected.statusCode)"
                        >
                          HTTP {{ selected.statusCode }}
                        </span>
                      </div>
                      <span class="font-mono text-xs text-slate-300">
                        ID: {{ selected.requestId }}
                      </span>
                    </div>
                    <p class="mt-2 break-all font-mono text-xs text-indigo-200">
                      {{ selected.url }}
                    </p>
                    <div class="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-300">
                      <span>Client Round-Trip: <strong class="text-white">{{ selected.clientDurationMs }} ms</strong></span>
                      @if (selected.serverDurationMs) {
                        <span>NestJS Server Time: <strong class="text-white">{{ selected.serverDurationMs }} ms</strong></span>
                      }
                      @if (selected.cacheStatus) {
                        <span>
                          Cache:
                          <strong
                            [class]="
                              selected.cacheStatus === 'HIT'
                                ? 'text-emerald-300'
                                : selected.cacheStatus === 'MISS'
                                  ? 'text-amber-300'
                                  : 'text-sky-300'
                            "
                          >
                            {{ selected.cacheStatus }}
                          </strong>
                          @if (selected.cacheTtlRemaining) {
                            <span class="text-slate-400"> (TTL {{ selected.cacheTtlRemaining }}s)</span>
                          }
                        </span>
                      }
                    </div>
                  </div>

                  <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
                    <h3 class="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                      Behind the Scenes Pipeline
                    </h3>
                    <ol class="mt-2.5 space-y-1.5">
                      @for (step of selected.pipelineSteps; track step) {
                        <li class="rounded-lg bg-slate-950/80 px-3 py-2 font-mono text-xs text-slate-100">
                          {{ step }}
                        </li>
                      }
                    </ol>
                  </div>

                  @if (selected.requestBody !== null) {
                    <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
                      <h3 class="text-xs font-semibold uppercase tracking-wider text-slate-300">
                        Request Payload (JSON)
                      </h3>
                      <pre class="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-xs text-sky-200">{{ selected.requestBody | json }}</pre>
                    </div>
                  }

                  <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
                    <h3 class="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      {{ selected.ok ? 'Response Body (JSON)' : 'Error Response (AllExceptionsFilter)' }}
                    </h3>
                    <pre
                      class="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-xs"
                      [class.text-emerald-200]="selected.ok"
                      [class.text-rose-200]="!selected.ok"
                    >{{ selected.responseBody | json }}</pre>
                  </div>
                </div>
              } @else {
                <div class="flex h-full items-center justify-center text-xs text-slate-300">
                  Select a request trace to inspect details.
                </div>
              }
            </div>
          </div>
        </aside>
      </div>
    }
  `,
})
export class RequestInspectorDrawerComponent {
  readonly traceService = inject(RequestTraceService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly demoRunning = signal(false);

  methodBadge(method: string): string {
    switch (method) {
      case 'GET':
        return 'bg-sky-500/20 text-sky-200';
      case 'POST':
        return 'bg-emerald-500/20 text-emerald-200';
      case 'PATCH':
        return 'bg-amber-500/20 text-amber-200';
      case 'DELETE':
        return 'bg-rose-500/20 text-rose-200';
      default:
        return 'bg-slate-700 text-slate-200';
    }
  }

  statusBadge(code: number): string {
    if (code >= 200 && code < 300) return 'bg-emerald-500/20 text-emerald-200';
    if (code >= 400 && code < 500) return 'bg-amber-500/20 text-amber-200';
    return 'bg-rose-500/20 text-rose-200';
  }

  async triggerInvalidDtoDemo(): Promise<void> {
    this.demoRunning.set(true);
    try {
      await firstValueFrom(
        this.api.sendDemoRequest('POST', '/products', {
          sku: '',
          name: 'X',
          price: -25,
          quantity: -4,
          categoryId: 'not-a-uuid',
          unexpectedExtraField: 'should-be-blocked',
        }),
      );
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.toast.info(
        `ValidationPipe Demo (${parsed.statusCode})`,
        'Invalid DTO was blocked before touching PostgreSQL. Inspect the JSON details on the right.',
      );
    } finally {
      this.demoRunning.set(false);
    }
  }

  async triggerInsufficientStockDemo(): Promise<void> {
    this.demoRunning.set(true);
    try {
      const page = await firstValueFrom(this.api.getProducts({ page: 1, limit: 1 }));
      const product = page.items[0];
      if (!product) {
        this.toast.warning('No products found', 'Create a product first to test stock rollback.');
        return;
      }

      await firstValueFrom(
        this.api.adjustStock(product.id, {
          type: 'OUT',
          amount: product.quantity + 500,
          reason: 'Guardrail Demo: Over-deduction rollback test',
        }),
      );
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.toast.info(
        `ACID Rollback Demo (${parsed.statusCode})`,
        parsed.message,
      );
    } finally {
      this.demoRunning.set(false);
    }
  }

  async triggerFkRestrictDemo(): Promise<void> {
    this.demoRunning.set(true);
    try {
      const categories = await firstValueFrom(this.api.getCategories());
      const nonEmpty = categories.find((c) => c.productCount > 0);
      if (!nonEmpty) {
        this.toast.warning(
          'No populated category found',
          'Assign at least one product to a category to test ON DELETE RESTRICT.',
        );
        return;
      }

      await firstValueFrom(this.api.deleteCategory(nonEmpty.id));
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.toast.info(
        `FK Integrity Demo (${parsed.statusCode})`,
        parsed.message,
      );
    } finally {
      this.demoRunning.set(false);
    }
  }
}

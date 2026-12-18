import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import {
  CacheBenchmarkResult,
  HealthStatus,
} from '../../core/models/inventory.models';
import { ApiService } from '../../core/services/api.service';
import { RealtimeSyncService } from '../../core/services/realtime-sync.service';
import { RequestTraceService } from '../../core/services/request-trace.service';
import { ToastService } from '../../core/services/toast.service';

interface FlowStage {
  id: string;
  step: string;
  title: string;
  tech: string;
  purpose: string;
  behindScenes: string;
}

interface ConceptCard {
  id: string;
  title: string;
  category: string;
  summary: string;
  inThisApp: string;
}

@Component({
  selector: 'app-architecture-page',
  standalone: true,
  imports: [DatePipe, DecimalPipe],
  template: `
    <div class="space-y-8">
      <!-- Header -->
      <div class="flex flex-col justify-between gap-4 rounded-2xl border border-indigo-200 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 text-white shadow-md sm:flex-row sm:items-center">
        <div>
          <span class="inline-block rounded-full bg-indigo-500/25 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-100">
            Day 1 – Day 3 Architecture &amp; Data Lab
          </span>
          <h1 class="mt-2 text-2xl font-bold tracking-tight">
            PostgreSQL, Redis Caching &amp; Firebase Realtime Sync
          </h1>
          <p class="mt-1 max-w-2xl text-sm text-slate-200">
            Inspect the responsibility of each data store, run a live DB vs. Redis latency benchmark, watch cache invalidation &amp; TTL expiration, and observe real-time inventory events.
          </p>
        </div>
        <button
          type="button"
          (click)="traceService.openDrawer()"
          class="min-h-11 shrink-0 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-xs hover:bg-emerald-400"
        >
          Open Live Request Inspector <span aria-hidden="true">→</span>
        </button>
      </div>

      <!-- Day 3 Live Polyglot Data Tier Cards -->
      <section aria-labelledby="polyglot-heading" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="polyglot-heading" class="text-lg font-semibold text-slate-900">
              Live Data Layer Diagnostics (Polyglot Persistence)
            </h2>
            <p class="text-xs text-slate-600">
              Each technology owns one clear responsibility: durability (PostgreSQL), read speed (Redis), and live sync (Firebase RTDB).
            </p>
          </div>
          <button
            type="button"
            (click)="refreshDiagnostics()"
            [disabled]="loadingDiagnostics()"
            class="min-h-10 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {{ loadingDiagnostics() ? 'Refreshing...' : 'Refresh Health & Stats' }}
          </button>
        </div>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <!-- PostgreSQL Card -->
          <article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div class="flex items-center justify-between">
              <span class="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                Primary Source of Truth
              </span>
              <span
                class="rounded-full px-2 py-0.5 font-mono text-[11px] font-bold"
                [class]="
                  health()?.postgresql?.status === 'connected'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                "
              >
                {{ health()?.postgresql?.status ?? 'unknown' }}
              </span>
            </div>
            <h3 class="mt-3 text-base font-semibold text-slate-900">PostgreSQL 17</h3>
            <p class="mt-1 text-xs text-slate-600">
              Authoritative relational store with ACID transactions, PK/FK/CHECK constraints, B-tree indexes, and <code class="font-mono">SELECT ... FOR UPDATE</code> locking.
            </p>
            <dl class="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 font-mono text-xs">
              <div>
                <dt class="text-slate-500">Ping Latency</dt>
                <dd class="font-semibold text-slate-900">
                  {{ health()?.postgresql?.latencyMs ?? '—' }} ms
                </dd>
              </div>
              <div>
                <dt class="text-slate-500">Pool (total/idle/max)</dt>
                <dd class="font-semibold text-slate-900">
                  {{ health()?.postgresql?.pool?.totalCount ?? 0 }} /
                  {{ health()?.postgresql?.pool?.idleCount ?? 0 }} /
                  {{ health()?.postgresql?.pool?.max ?? '—' }}
                </dd>
              </div>
            </dl>
          </article>

          <!-- Redis Card -->
          <article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div class="flex items-center justify-between">
              <span class="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                Read Acceleration (Cache-Aside)
              </span>
              <span
                class="rounded-full px-2 py-0.5 font-mono text-[11px] font-bold"
                [class]="
                  health()?.redis?.status === 'connected'
                    ? 'bg-emerald-100 text-emerald-800'
                    : health()?.redis?.status === 'disabled'
                      ? 'bg-slate-100 text-slate-700'
                      : 'bg-amber-100 text-amber-800'
                "
              >
                {{ health()?.redis?.status ?? 'unknown' }}
              </span>
            </div>
            <h3 class="mt-3 text-base font-semibold text-slate-900">Redis In-Memory Cache</h3>
            <p class="mt-1 text-xs text-slate-600">
              Caches hot product reads with TTL expiration and explicit post-commit invalidation. Automatically fails open to PostgreSQL if unavailable.
            </p>
            <dl class="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 font-mono text-xs">
              <div>
                <dt class="text-slate-500">Hit Rate</dt>
                <dd class="font-semibold text-slate-900">
                  {{ health()?.redis?.metrics?.hitRatePercent ?? 0 }}%
                </dd>
              </div>
              <div>
                <dt class="text-slate-500">Hits / Miss</dt>
                <dd class="font-semibold text-slate-900">
                  {{ health()?.redis?.metrics?.hits ?? 0 }} / {{ health()?.redis?.metrics?.misses ?? 0 }}
                </dd>
              </div>
              <div>
                <dt class="text-slate-500">TTL (Item/List)</dt>
                <dd class="font-semibold text-slate-900">
                  {{ health()?.redis?.defaultProductTtlSeconds ?? 60 }}s / {{ health()?.redis?.defaultListTtlSeconds ?? 30 }}s
                </dd>
              </div>
            </dl>
          </article>

          <!-- Firebase RTDB Card -->
          <article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div class="flex items-center justify-between">
              <span class="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                Realtime Synchronization
              </span>
              <span
                class="rounded-full px-2 py-0.5 font-mono text-[11px] font-bold"
                [class]="
                  health()?.firebase?.status === 'connected'
                    ? 'bg-emerald-100 text-emerald-800'
                    : health()?.firebase?.status === 'disabled'
                      ? 'bg-slate-100 text-slate-700'
                      : 'bg-amber-100 text-amber-800'
                "
              >
                {{ health()?.firebase?.status ?? 'unknown' }}
              </span>
            </div>
            <h3 class="mt-3 text-base font-semibold text-slate-900">Firebase Realtime Database</h3>
            <p class="mt-1 text-xs text-slate-600">
              Pushes denormalized post-commit stock snapshots to connected browser sessions in real time without ever acting as transactional source of truth.
            </p>
            <dl class="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 font-mono text-xs">
              <div>
                <dt class="text-slate-500">Client Stream</dt>
                <dd class="font-semibold text-slate-900">
                  {{ realtime.transport() }}
                </dd>
              </div>
              <div>
                <dt class="text-slate-500">RTDB Pushes (OK/Err)</dt>
                <dd class="font-semibold text-slate-900">
                  {{ health()?.firebase?.metrics?.syncSuccessCount ?? 0 }} /
                  {{ health()?.firebase?.metrics?.syncFailureCount ?? 0 }}
                </dd>
              </div>
            </dl>
          </article>
        </div>
      </section>

      <!-- Interactive Benchmark: PostgreSQL vs Redis -->
      <section aria-labelledby="benchmark-heading" class="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div class="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-7">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="benchmark-heading" class="text-lg font-semibold text-slate-900">
                Performance Comparison: PostgreSQL Direct vs. Redis Cache-Aside
              </h2>
              <p class="mt-1 text-xs text-slate-600">
                Calls <code class="font-mono">GET /api/cache/benchmark</code> to compare direct SQL query time, cold cache miss (+ populate), and warm Redis cache hit.
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                (click)="runBenchmark()"
                [disabled]="benchmarkRunning()"
                class="min-h-10 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {{ benchmarkRunning() ? 'Running...' : 'Run DB vs Redis Benchmark' }}
              </button>
              <button
                type="button"
                (click)="flushCache()"
                [disabled]="!auth.canManageInventory() || flushing()"
                [title]="auth.canManageInventory() ? 'Invalidate all cached inventory keys' : 'Requires Manager or Admin role'"
                class="min-h-10 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
              >
                Flush Redis Cache
              </button>
            </div>
          </div>

          @if (benchmark(); as res) {
            <div class="mt-5 space-y-4">
              @if (!res.redisAvailable) {
                <div class="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  <strong>Graceful Fallback Active (Redis {{ res.redisStatus }}):</strong>
                  Redis is not reachable right now, so NestJS automatically bypassed cache reads and served {{ res.itemCount }} products directly from PostgreSQL in <strong>{{ res.postgresqlDirectMs }} ms</strong>.
                </div>
              }

              <div class="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div>
                  <div class="flex justify-between text-xs font-medium text-slate-800">
                    <span>1. Direct PostgreSQL Query (No Cache)</span>
                    <span class="font-mono font-bold">{{ res.postgresqlDirectMs | number: '1.2-2' }} ms</span>
                  </div>
                  <div class="mt-1 h-3 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      class="h-full rounded-full bg-sky-600 transition-all"
                      [style.width.%]="barPercent(res.postgresqlDirectMs, res)"
                    ></div>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs font-medium text-slate-800">
                    <span>2. Redis Cold Miss (PG Query + SET EX {{ res.ttlSeconds }}s)</span>
                    <span class="font-mono font-bold">
                      {{ res.redisColdMissMs !== null ? (res.redisColdMissMs | number: '1.2-2') + ' ms' : 'N/A' }}
                    </span>
                  </div>
                  <div class="mt-1 h-3 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      class="h-full rounded-full bg-amber-500 transition-all"
                      [style.width.%]="barPercent(res.redisColdMissMs ?? 0, res)"
                    ></div>
                  </div>
                </div>

                <div>
                  <div class="flex justify-between text-xs font-medium text-slate-800">
                    <span>3. Redis Warm Cache Hit (In-Memory RAM)</span>
                    <span class="font-mono font-bold text-emerald-700">
                      {{ res.redisWarmHitMs !== null ? (res.redisWarmHitMs | number: '1.2-2') + ' ms' : 'N/A' }}
                    </span>
                  </div>
                  <div class="mt-1 h-3 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      class="h-full rounded-full bg-emerald-500 transition-all"
                      [style.width.%]="barPercent(res.redisWarmHitMs ?? 0, res)"
                    ></div>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Target: <code class="font-mono text-slate-900">{{ res.target }}</code> ({{ res.itemCount }} items)
                </span>
                @if (res.speedupFactor) {
                  <span class="rounded-full bg-emerald-100 px-3 py-1 font-mono font-bold text-emerald-800">
                    {{ res.speedupFactor }}x faster on Redis HIT
                  </span>
                }
              </div>
            </div>
          } @else {
            <div class="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
              Click <strong>Run DB vs Redis Benchmark</strong> to measure live query latency with and without Redis caching.
            </div>
          }
        </div>

        <!-- Live Realtime Event Feed -->
        <div class="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-5">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-lg font-semibold text-slate-900">Live Inventory Sync Feed</h2>
              <p class="mt-0.5 text-xs text-slate-600">
                Real-time stream (<code class="font-mono">{{ realtime.transport() }}</code>)
              </p>
            </div>
            <span
              class="h-2.5 w-2.5 rounded-full"
              [class]="realtime.connected() ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'"
            ></span>
          </div>

          <div class="mt-4 max-h-64 space-y-2 overflow-y-auto">
            @if (realtime.events().length === 0) {
              <div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-600">
                No live events received in this session yet. Adjust stock or edit a product in another tab to watch real-time sync arrive.
              </div>
            } @else {
              @for (ev of realtime.events(); track ev.eventId) {
                <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div class="flex items-center justify-between gap-2">
                    <span class="rounded bg-indigo-100 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-800">
                      {{ ev.type }}
                    </span>
                    <span class="font-mono text-[10px] text-slate-500">
                      {{ ev.timestamp | date: 'mediumTime' }}
                    </span>
                  </div>
                  <p class="mt-1.5 font-medium text-slate-900">
                    {{ ev.productName ?? ev.productId }}
                    @if (ev.sku) {
                      <span class="font-mono text-slate-500">({{ ev.sku }})</span>
                    }
                  </p>
                  @if (ev.newQuantity !== undefined) {
                    <p class="mt-0.5 font-mono text-[11px] text-slate-700">
                      Qty: {{ ev.previousQuantity ?? '?' }} → <strong>{{ ev.newQuantity }}</strong>
                      ({{ ev.firebaseSynced ? 'Firebase RTDB' : 'Backend SSE' }})
                    </p>
                  }
                </div>
              }
            }
          </div>
        </div>
      </section>

      <!-- Interactive Request Pipeline -->
      <section aria-labelledby="pipeline-heading" class="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 id="pipeline-heading" class="text-lg font-semibold text-slate-900">
          Interactive End-to-End Request Lifecycle
        </h2>
        <p class="mt-1 text-xs text-slate-600">
          Select any stage below to trace how PostgreSQL, Redis, and Firebase Realtime Database coordinate on reads and writes.
        </p>

        <div
          role="group"
          aria-label="Request lifecycle stages"
          class="mt-5 grid grid-cols-1 gap-3 md:grid-cols-5"
        >
          @for (stage of stages; track stage.id) {
            <button
              type="button"
              [attr.aria-pressed]="activeStage().id === stage.id"
              (click)="activeStage.set(stage)"
              class="min-h-24 rounded-xl border p-4 text-left transition"
              [class]="
                activeStage().id === stage.id
                  ? 'border-indigo-500 bg-indigo-50/80 ring-2 ring-indigo-500/20'
                  : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
              "
            >
              <span class="font-mono text-[11px] font-bold text-indigo-700">{{ stage.step }}</span>
              <h3 class="mt-1 text-sm font-semibold text-slate-900">{{ stage.title }}</h3>
              <p class="mt-0.5 text-xs text-slate-600">{{ stage.tech }}</p>
            </button>
          }
        </div>

        <div
          aria-live="polite"
          class="mt-5 rounded-xl border border-slate-200 bg-slate-950 p-5 text-slate-100"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-mono text-xs font-bold text-emerald-300">
              {{ activeStage().step }} — {{ activeStage().title }} ({{ activeStage().tech }})
            </span>
          </div>
          <p class="mt-2 text-sm text-slate-100">
            <strong class="text-white">Why it exists:</strong> {{ activeStage().purpose }}
          </p>
          <p class="mt-2 rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-indigo-100">
            <strong>Behind the scenes:</strong> {{ activeStage().behindScenes }}
          </p>
        </div>
      </section>

      <!-- Day 3 Engineering Fundamentals Grid -->
      <section aria-labelledby="fundamentals-heading" class="space-y-4">
        <div>
          <h2 id="fundamentals-heading" class="text-lg font-semibold text-slate-900">
            Day 3 Data Management, Caching &amp; Consistency Fundamentals
          </h2>
          <p class="text-xs text-slate-600">
            Core concepts mapped directly to working code in this repository (see <code class="font-mono">docs/day3-data-caching-architecture.md</code> for full Mermaid diagrams).
          </p>
        </div>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          @for (card of concepts; track card.id) {
            <article class="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div>
                <span class="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {{ card.category }}
                </span>
                <h3 class="mt-2.5 text-base font-semibold text-slate-900">{{ card.title }}</h3>
                <p class="mt-1.5 text-xs leading-relaxed text-slate-700">
                  {{ card.summary }}
                </p>
              </div>
              <div class="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">
                <strong class="text-slate-900">In this IVM app:</strong> {{ card.inThisApp }}
              </div>
            </article>
          }
        </div>
      </section>
    </div>
  `,
})
export class ArchitecturePageComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);
  readonly traceService = inject(RequestTraceService);
  readonly realtime = inject(RealtimeSyncService);

  readonly health = signal<HealthStatus | null>(null);
  readonly loadingDiagnostics = signal(false);
  readonly benchmark = signal<CacheBenchmarkResult | null>(null);
  readonly benchmarkRunning = signal(false);
  readonly flushing = signal(false);

  readonly stages: FlowStage[] = [
    {
      id: 'client',
      step: 'STAGE 01',
      title: 'Angular Client & Live Sync',
      tech: 'Angular Signals + EventSource',
      purpose:
        'Dispatches REST mutations, inspects cache headers, and receives live inventory push updates without polling.',
      behindScenes:
        'HttpClient attaches Bearer JWT + X-Request-Id; RealtimeSyncService listens to Firebase RTDB SSE or /api/realtime/stream.',
    },
    {
      id: 'cache-aside',
      step: 'STAGE 02',
      title: 'Redis Cache-Aside Layer',
      tech: 'ioredis (GET / SET EX / SCAN)',
      purpose:
        'Absorbs frequent product & dashboard reads in sub-millisecond RAM while isolating PostgreSQL from repetitive traffic.',
      behindScenes:
        'On GET: checks ivm:products:*; returns HIT immediately or falls through on MISS/unavailable, then caches with TTL.',
    },
    {
      id: 'acid-db',
      step: 'STAGE 03',
      title: 'PostgreSQL ACID Source of Truth',
      tech: 'PG 17 Pool + SELECT ... FOR UPDATE',
      purpose:
        'Guarantees strict consistency, referential integrity, and race-free inventory mutations across concurrent users.',
      behindScenes:
        'Executes inside READ COMMITTED transaction, locks row with FOR UPDATE, verifies quantity >= 0, and writes stock_movements.',
    },
    {
      id: 'invalidation',
      step: 'STAGE 04',
      title: 'Post-Commit Cache Invalidation',
      tech: 'DEL + Non-blocking SCAN',
      purpose:
        'Prevents stale cached quantities after writes without risking dirty cache state if a transaction rolls back.',
      behindScenes:
        'Runs only after COMMIT: deletes products:item:<id>, categories:list, dashboard:summary, and products:list:* keys.',
    },
    {
      id: 'firebase-rtdb',
      step: 'STAGE 05',
      title: 'Firebase Realtime Broadcast',
      tech: 'Firebase Admin SDK + RTDB',
      purpose:
        'Synchronizes updated stock snapshots to all connected UI clients instantly while keeping failures non-fatal.',
      behindScenes:
        'Writes denormalized product snapshot to inventory/products/<id> with a 2.5s timeout; PostgreSQL commit stays intact if offline.',
    },
  ];

  readonly activeStage = signal<FlowStage>(this.stages[0]);

  readonly concepts: ConceptCard[] = [
    {
      id: 'sql-vs-nosql',
      category: 'Data Modeling',
      title: 'SQL vs. NoSQL & Polyglot Persistence',
      summary:
        'Relational SQL excels at structured schemas, joins, and ACID invariants; NoSQL/RTDB excels at low-latency denormalized document sync and fan-out.',
      inThisApp:
        'PostgreSQL stores normalized categories/products/ledger; Firebase RTDB stores denormalized live product snapshots for browser push.',
    },
    {
      id: 'norm-denorm',
      category: 'Schema Design',
      title: 'Normalization vs. Denormalization',
      summary:
        'Normalization (3NF) eliminates update anomalies in SQL; strategic denormalization avoids expensive joins in read caches and real-time trees.',
      inThisApp:
        'PostgreSQL enforces normalized FK references (category_id -> categories.id), while Redis & Firebase store hydrated product+category snapshots.',
    },
    {
      id: 'indexing-pooling',
      category: 'Query Performance',
      title: 'Indexing & Connection Pooling',
      summary:
        'B-tree/composite indexes turn full table scans into O(log N) lookups; connection pools reuse expensive TCP/TLS DB handshakes.',
      inThisApp:
        'docs/schema.sql indexes category_id, quantity, updated_at, and (category_id, quantity); DatabaseModule tunes pg min/max/timeouts.',
    },
    {
      id: 'acid-concurrency',
      category: 'Concurrency',
      title: 'ACID Transactions & Race Conditions',
      summary:
        'Without row locks, two concurrent stock-out requests can read the same quantity and oversell inventory (lost update / check-then-act race).',
      inThisApp:
        'Both StockMovementsService.adjustStock and ProductsService.update lock product rows using SELECT ... FOR UPDATE inside READ COMMITTED.',
    },
    {
      id: 'cache-patterns',
      category: 'Caching',
      title: 'Cache-Aside, Write-Through & Write-Behind',
      summary:
        'Cache-aside loads on demand and evicts on write; write-through updates cache synchronously on write; write-behind batches DB writes asynchronously.',
      inThisApp:
        'IVM uses Cache-Aside so PostgreSQL remains authoritative and Redis downtime never blocks writes or corrupts durable inventory.',
    },
    {
      id: 'ttl-invalidation',
      category: 'Consistency',
      title: 'TTL, Cache Invalidation & Stale Data',
      summary:
        'TTL bounds maximum staleness; explicit post-commit invalidation immediately removes outdated keys after mutations.',
      inThisApp:
        'Product items expire in 60s, lists/dashboard in 30s, and every POST/PATCH/DELETE/stock adjustment invalidates impacted keys after COMMIT.',
    },
    {
      id: 'failure-handling',
      category: 'Resilience',
      title: 'Handling DB, Redis & Firebase Failures',
      summary:
        'Graceful degradation keeps reads/writes alive when secondary layers fail, while failing fast (503) if the primary source of truth is down.',
      inThisApp:
        'Redis errors fail open to PostgreSQL; Firebase timeouts never roll back SQL commits; PostgreSQL outages map to HTTP 503.',
    },
  ];

  ngOnInit(): void {
    void this.refreshDiagnostics();
  }

  async refreshDiagnostics(): Promise<void> {
    this.loadingDiagnostics.set(true);
    try {
      this.health.set(await firstValueFrom(this.api.checkHealth()));
    } catch {
      this.toast.warning(
        'Health check returned degraded/unavailable',
        'Check whether PostgreSQL or backend API is running.',
      );
    } finally {
      this.loadingDiagnostics.set(false);
    }
  }

  async runBenchmark(): Promise<void> {
    this.benchmarkRunning.set(true);
    try {
      const result = await firstValueFrom(this.api.runCacheBenchmark());
      this.benchmark.set(result);
      await this.refreshDiagnostics();
    } catch (err) {
      this.toast.error('Benchmark failed', this.api.parseError(err).message);
    } finally {
      this.benchmarkRunning.set(false);
    }
  }

  async flushCache(): Promise<void> {
    this.flushing.set(true);
    try {
      await firstValueFrom(this.api.invalidateCache());
      this.toast.success('Redis cache invalidated', 'Next read will be a cold MISS from PostgreSQL.');
      await this.refreshDiagnostics();
    } catch (err) {
      this.toast.error('Invalidation failed', this.api.parseError(err).message);
    } finally {
      this.flushing.set(false);
    }
  }

  barPercent(ms: number, res: CacheBenchmarkResult): number {
    const maxMs = Math.max(
      res.postgresqlDirectMs,
      res.redisColdMissMs ?? 0,
      res.redisWarmHitMs ?? 0,
      0.1,
    );
    return Math.max(4, Math.round((ms / maxMs) * 100));
  }
}

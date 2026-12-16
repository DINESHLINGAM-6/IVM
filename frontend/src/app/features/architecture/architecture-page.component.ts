import { Component, inject, signal } from '@angular/core';
import { RequestTraceService } from '../../core/services/request-trace.service';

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
  template: `
    <div class="space-y-8">
      <!-- Header -->
      <div class="flex flex-col justify-between gap-4 rounded-2xl border border-indigo-200 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 text-white shadow-md sm:flex-row sm:items-center">
        <div>
          <span class="inline-block rounded-full bg-indigo-500/25 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-indigo-100">
            Day 1 Engineering Lab
          </span>
          <h1 class="mt-2 text-2xl font-bold tracking-tight">
            End-to-End Architecture &amp; System Fundamentals
          </h1>
          <p class="mt-1 max-w-2xl text-sm text-slate-200">
            Inspect why each layer exists, how Angular, NestJS, and PostgreSQL communicate, and what happens behind the scenes on every action.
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

      <!-- Interactive Request Pipeline -->
      <section aria-labelledby="pipeline-heading" class="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 id="pipeline-heading" class="text-lg font-semibold text-slate-900">
          Interactive End-to-End Request Lifecycle
        </h2>
        <p class="mt-1 text-xs text-slate-600">
          Select any stage below to trace what happens when a user submits a Stock Adjustment or Product CRUD action.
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

      <!-- Day 1 Engineering Fundamentals Grid -->
      <section aria-labelledby="fundamentals-heading" class="space-y-4">
        <div>
          <h2 id="fundamentals-heading" class="text-lg font-semibold text-slate-900">
            Day 1 Core Engineering Fundamentals
          </h2>
          <p class="text-xs text-slate-600">
            Every core concept mapped directly to working code in this repository (see <code class="font-mono">docs/architecture.md</code> for full Mermaid diagrams).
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
export class ArchitecturePageComponent {
  readonly traceService = inject(RequestTraceService);

  readonly stages: FlowStage[] = [
    {
      id: 'client',
      step: 'STAGE 01',
      title: 'Angular Client & Forms',
      tech: 'Angular 21 Signals + HttpClient',
      purpose:
        'Provides rich interactive UI, immediate user feedback, and dispatches asynchronous HTTP requests without blocking the browser.',
      behindScenes:
        'ReactiveForm validates inputs locally, then HttpClient + RequestInspectorInterceptor attach X-Request-Id and serialize the payload to JSON.',
    },
    {
      id: 'network',
      step: 'STAGE 02',
      title: 'DNS, HTTP & CORS',
      tech: 'HTTP/JSON over TCP (:4200 → :3000)',
      purpose:
        'Resolves server address (DNS/loopback) and transports structured REST requests safely across distinct browser origins.',
      behindScenes:
        'Browser resolves localhost → 127.0.0.1, sends an OPTIONS preflight when needed, and verifies NestJS Access-Control-Allow-Origin headers.',
    },
    {
      id: 'pipeline',
      step: 'STAGE 03',
      title: 'NestJS API Gatekeeper',
      tech: 'ValidationPipe & ExceptionFilter',
      purpose:
        'Never trusts client input. Rejects malformed payloads, unknown properties, or invalid UUIDs before business logic or SQL runs.',
      behindScenes:
        'RequestTraceInterceptor starts a timer; ParseUUIDPipe checks :id; ValidationPipe strips/blocks unwhitelisted fields (400 Bad Request on failure).',
    },
    {
      id: 'service',
      step: 'STAGE 04',
      title: 'Business Rules & Locking',
      tech: 'NestJS Service + QueryRunner',
      purpose:
        'Executes atomic multi-table workflows and prevents concurrent race conditions when adjusting stock balances.',
      behindScenes:
        'Opens BEGIN TRANSACTION (READ COMMITTED), acquires SELECT ... FOR UPDATE row lock, verifies newQuantity >= 0, or triggers ROLLBACK (409 Conflict).',
    },
    {
      id: 'db',
      step: 'STAGE 05',
      title: 'PostgreSQL 17 Storage',
      tech: 'PK, FK, CHECK & WAL Durability',
      purpose:
        'Acts as the single stateful source of truth enforcing relational integrity regardless of how many stateless API servers run.',
      behindScenes:
        'Validates PK/FK (ON DELETE RESTRICT / CASCADE) and CHECK constraints, writes to Write-Ahead Log on COMMIT, and returns rows to NestJS → Angular.',
    },
  ];

  readonly activeStage = signal<FlowStage>(this.stages[0]);

  readonly concepts: ConceptCard[] = [
    {
      id: 'client-server',
      category: 'Architecture',
      title: 'Client-Server Architecture',
      summary:
        'Splits presentation (Angular in the browser) from authoritative business logic and persistence (NestJS + PostgreSQL on servers).',
      inThisApp:
        'frontend/ runs on :4200 and backend/ runs independently on :3000/api connected via explicit CORS rules.',
    },
    {
      id: 'http-dns',
      category: 'Networking',
      title: 'HTTP, HTTPS, DNS & APIs',
      summary:
        'DNS resolves names to IPs; HTTP carries request/response verbs and headers; HTTPS wraps HTTP in TLS encryption in production.',
      inThisApp:
        'ApiService sends JSON requests over HTTP; RequestTraceInterceptor reads X-Request-Id and X-Response-Time-Ms headers.',
    },
    {
      id: 'rest-lifecycle',
      category: 'API Design',
      title: 'REST APIs & Request Lifecycle',
      summary:
        'Models domain nouns as URI resources manipulated uniformly through stateless HTTP calls.',
      inThisApp:
        'Every call flows through Middleware → Interceptor → Pipes → Controller → Service → TypeORM → AllExceptionsFilter.',
    },
    {
      id: 'methods-codes',
      category: 'HTTP Semantics',
      title: 'HTTP Methods & Status Codes',
      summary:
        'GET reads, POST creates, PATCH partially updates, DELETE removes; 2xx confirms success, 4xx signals client/constraint issues, 5xx signals server failure.',
      inThisApp:
        '201 Created on product/stock creation, 204 No Content on delete, 400 on DTO failure, 404 when missing, 409 on SKU/FK/stock conflicts.',
    },
    {
      id: 'monolith-micro',
      category: 'System Design',
      title: 'Monolith vs Microservices',
      summary:
        'Modular monoliths keep cohesive modules in one deployment with local ACID joins; microservices split processes only when scale/team boundaries demand it.',
      inThisApp:
        'NestJS organizes Categories, Products, StockMovements, and Dashboard as separate modules sharing one ACID PostgreSQL transaction boundary.',
    },
    {
      id: 'stateless-stateful',
      category: 'Scalability',
      title: 'Stateless vs Stateful',
      summary:
        'Stateless API servers store zero session/business state in RAM so instances scale horizontally; databases hold durable state.',
      inThisApp:
        'NestJS holds no in-memory inventory cache—every read and stock update goes straight to PostgreSQL 17.',
    },
    {
      id: 'db-fundamentals',
      category: 'Persistence',
      title: 'Database Fundamentals',
      summary:
        'Relational databases enforce schemas, data types (NUMERIC(12,2) for currency), indexes, and CHECK constraints at the storage layer.',
      inThisApp:
        'docs/schema.sql defines CHECK (price >= 0), CHECK (quantity >= 0), and B-tree indexes for category & ledger lookups.',
    },
    {
      id: 'pk-fk',
      category: 'Relational Model',
      title: 'SQL Tables, PKs & FKs',
      summary:
        'Primary Keys uniquely identify rows; Foreign Keys connect parent/child tables and control delete behavior.',
      inThisApp:
        'categories → products uses ON DELETE RESTRICT (409 Conflict if products exist); products → stock_movements uses ON DELETE CASCADE.',
    },
    {
      id: 'acid',
      category: 'Concurrency',
      title: 'Transactions & ACID Properties',
      summary:
        'Atomicity, Consistency, Isolation, and Durability guarantee multi-step updates succeed together or roll back completely.',
      inThisApp:
        'StockMovementsService locks the product row with FOR UPDATE, updates products.quantity, and inserts stock_movements in one COMMIT.',
    },
  ];
}

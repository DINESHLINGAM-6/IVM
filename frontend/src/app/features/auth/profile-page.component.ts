import { DatePipe, JsonPipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  BackendProfileResponse,
  RoleAreaResponse,
} from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ApiService } from '../../core/services/api.service';

interface EndpointTestResult {
  label: string;
  endpoint: string;
  statusCode: number;
  ok: boolean;
  payload: unknown;
}

@Component({
  selector: 'app-profile-page',
  standalone: true,
  imports: [DatePipe, JsonPipe],
  template: `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 class="text-2xl font-bold tracking-tight text-slate-900">
            User Profile &amp; JWT Inspector
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Inspect your OIDC identity claims, RS256 JWT structure, and live NestJS JWKS verification.
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            (click)="loadBackendProfile()"
            class="min-h-11 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Verify Profile via NestJS API
          </button>
          <button
            type="button"
            (click)="auth.refreshToken(9999)"
            class="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Refresh Access Token
          </button>
        </div>
      </div>

      <!-- Identity Cards -->
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <!-- Client OIDC Profile -->
        <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 class="text-sm font-bold uppercase tracking-wider text-slate-500">
            1. Keycloak OIDC Client Profile
          </h2>
          @if (auth.profile(); as p) {
            <dl class="mt-4 space-y-3 text-sm">
              <div class="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt class="text-slate-500">Username</dt>
                <dd class="font-mono font-semibold text-slate-900">{{ p.username }}</dd>
              </div>
              <div class="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt class="text-slate-500">Full Name</dt>
                <dd class="font-semibold text-slate-900">{{ p.fullName }}</dd>
              </div>
              <div class="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt class="text-slate-500">Email</dt>
                <dd class="font-mono text-slate-900">{{ p.email ?? '—' }}</dd>
              </div>
              <div class="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt class="text-slate-500">Subject (sub)</dt>
                <dd class="truncate font-mono text-xs text-slate-700">{{ p.sub }}</dd>
              </div>
              <div class="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt class="text-slate-500">Assigned App Roles</dt>
                <dd class="flex flex-wrap gap-1.5">
                  @for (role of p.roles; track role) {
                    <span class="rounded-full bg-indigo-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-indigo-800">
                      {{ role }}
                    </span>
                  }
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-slate-500">Token Expires At</dt>
                <dd class="font-mono text-xs text-slate-900">
                  {{ auth.tokenExpiresAt() ? (auth.tokenExpiresAt()! | date: 'medium') : '—' }}
                </dd>
              </div>
            </dl>
          }
        </section>

        <!-- Verified Backend Profile -->
        <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 class="text-sm font-bold uppercase tracking-wider text-slate-500">
            2. NestJS Backend Verification (GET /api/auth/profile)
          </h2>
          @if (loadingProfile()) {
            <p class="mt-4 text-sm text-slate-600">Calling NestJS with Bearer JWT...</p>
          } @else if (backendError()) {
            <div role="alert" class="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              {{ backendError() }}
            </div>
          } @else if (backendProfile(); as bp) {
            <div class="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              Backend verified RS256 signature via Keycloak JWKS at
              <span class="font-mono font-semibold">{{ bp.verifiedAt | date: 'mediumTime' }}</span>
            </div>
            <pre class="mt-3 max-h-60 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] text-slate-100">{{ bp.profile | json }}</pre>
          }
        </section>
      </div>

      <!-- RBAC Live Verification Lab -->
      <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 class="text-base font-bold text-slate-900">
          3. Live RBAC &amp; Error Handling Tester (200 vs 403 vs 401)
        </h2>
        <p class="mt-1 text-xs text-slate-600">
          Test protected NestJS endpoints directly with your current JWT, or send an unauthenticated
          request to observe <code class="font-mono">401 Unauthorized</code>.
        </p>

        <div class="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            (click)="runRoleTest('employee-area', 'Employee Area (All Roles)')"
            class="min-h-11 rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100"
          >
            Test Employee API
          </button>
          <button
            type="button"
            (click)="runRoleTest('manager-area', 'Manager Area (Manager + Admin)')"
            class="min-h-11 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Test Manager API
          </button>
          <button
            type="button"
            (click)="runRoleTest('admin-only', 'Admin Only API (Admin)')"
            class="min-h-11 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-900 hover:bg-rose-100"
          >
            Test Admin API
          </button>
          <button
            type="button"
            (click)="runInvalidTokenTest()"
            class="min-h-11 rounded-xl border border-slate-300 bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Test Tampered JWT (Expect 401)
          </button>
        </div>

        @if (testResult(); as res) {
          <div
            class="mt-4 rounded-xl border p-4"
            [class]="res.ok ? 'border-emerald-200 bg-emerald-50/70' : 'border-rose-200 bg-rose-50/70'"
          >
            <div class="flex items-center justify-between">
              <p class="text-xs font-bold text-slate-900">
                {{ res.label }} — <code class="font-mono">{{ res.endpoint }}</code>
              </p>
              <span
                class="rounded-full px-2.5 py-0.5 font-mono text-xs font-bold text-white"
                [class]="res.ok ? 'bg-emerald-600' : 'bg-rose-600'"
              >
                HTTP {{ res.statusCode }}
              </span>
            </div>
            <pre class="mt-3 max-h-56 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-100">{{ res.payload | json }}</pre>
          </div>
        }
      </section>

      <!-- Decoded JWT Structure -->
      @if (auth.decodedAccessToken(); as jwt) {
        <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 class="text-base font-bold text-slate-900">
            4. Access Token JWT Anatomy (Header . Payload . Signature)
          </h2>
          <div class="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div class="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
              <p class="text-xs font-bold uppercase tracking-wider text-rose-700">Header (Algorithm &amp; Key ID)</p>
              <pre class="mt-2 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-rose-200">{{ jwt.header | json }}</pre>
            </div>
            <div class="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
              <p class="text-xs font-bold uppercase tracking-wider text-indigo-700">Payload (Claims &amp; Roles)</p>
              <pre class="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-indigo-200">{{ jwt.payload | json }}</pre>
            </div>
            <div class="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
              <p class="text-xs font-bold uppercase tracking-wider text-emerald-700">Signature (RS256)</p>
              <p class="mt-2 break-all rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-emerald-200">
                {{ jwt.signaturePreview }}
              </p>
              <p class="mt-2 text-xs text-slate-600">
                Signed with Keycloak's private RSA key and verified by NestJS using the public key
                from <code class="font-mono">/protocol/openid-connect/certs</code>.
              </p>
            </div>
          </div>
        </section>
      }
    </div>
  `,
})
export class ProfilePageComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  readonly loadingProfile = signal(false);
  readonly backendProfile = signal<BackendProfileResponse | null>(null);
  readonly backendError = signal<string | null>(null);
  readonly testResult = signal<EndpointTestResult | null>(null);

  ngOnInit(): void {
    void this.loadBackendProfile();
  }

  async loadBackendProfile(): Promise<void> {
    this.loadingProfile.set(true);
    this.backendError.set(null);
    try {
      const profile = await this.auth.refreshBackendProfile();
      this.backendProfile.set(profile);
    } catch (err) {
      this.backendError.set(this.api.parseError(err).message);
    } finally {
      this.loadingProfile.set(false);
    }
  }

  async runRoleTest(
    area: 'employee-area' | 'manager-area' | 'admin-only',
    label: string,
  ): Promise<void> {
    const endpoint = `GET /api/auth/${area}`;
    try {
      const res: RoleAreaResponse = await firstValueFrom(
        this.auth.testRoleEndpoint(area),
      );
      this.testResult.set({
        label,
        endpoint,
        statusCode: 200,
        ok: true,
        payload: res,
      });
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.testResult.set({
        label,
        endpoint,
        statusCode: parsed.statusCode,
        ok: false,
        payload: parsed,
      });
    }
  }

  async runInvalidTokenTest(): Promise<void> {
    const endpoint = 'GET /api/auth/profile (Tampered JWT)';
    try {
      const headers = new HttpHeaders({
        Authorization: 'Bearer invalid.tampered.token',
      });
      await firstValueFrom(
        this.http.get('http://localhost:3000/api/auth/profile', { headers }),
      );
    } catch (err) {
      const parsed = this.api.parseError(err);
      this.testResult.set({
        label: 'Tampered Token Verification',
        endpoint,
        statusCode: parsed.statusCode,
        ok: false,
        payload: parsed,
      });
    }
  }
}

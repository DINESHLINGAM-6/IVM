import { JsonPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RoleAreaResponse } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ApiService } from '../../core/services/api.service';

@Component({
  selector: 'app-manager-page',
  standalone: true,
  imports: [JsonPipe, RouterLink],
  template: `
    <div class="space-y-6">
      <div class="rounded-3xl border border-amber-200 bg-white p-6 shadow-xs">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span class="rounded-full bg-amber-100 px-3 py-1 font-mono text-xs font-semibold text-amber-800">
              Protected Route: Manager or Admin Role Required
            </span>
            <h1 class="mt-2 text-2xl font-bold text-slate-900">Manager Operations Hub</h1>
            <p class="mt-1 text-sm text-slate-600">
              Accessible to <code class="font-mono">Manager</code> and
              <code class="font-mono">Admin</code> users. Employees are blocked with HTTP 403.
            </p>
          </div>
          <div class="flex gap-2">
            <a
              routerLink="/products"
              class="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Manage Products →
            </a>
            <button
              type="button"
              (click)="verifyManagerApi()"
              class="min-h-11 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Verify GET /api/auth/manager-area
            </button>
          </div>
        </div>

        @if (apiResponse()) {
          <pre class="mt-5 overflow-auto rounded-2xl bg-slate-950 p-4 font-mono text-xs text-amber-200">{{ apiResponse() | json }}</pre>
        }
        @if (errorMsg()) {
          <div role="alert" class="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
            {{ errorMsg() }}
          </div>
        }
      </div>
    </div>
  `,
})
export class ManagerPageComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  readonly apiResponse = signal<RoleAreaResponse | null>(null);
  readonly errorMsg = signal<string | null>(null);

  ngOnInit(): void {
    void this.verifyManagerApi();
  }

  async verifyManagerApi(): Promise<void> {
    this.errorMsg.set(null);
    try {
      const res = await firstValueFrom(this.auth.testRoleEndpoint('manager-area'));
      this.apiResponse.set(res);
    } catch (err) {
      this.errorMsg.set(this.api.parseError(err).message);
    }
  }
}

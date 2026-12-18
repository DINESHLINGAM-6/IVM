import { JsonPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RoleAreaResponse } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ApiService } from '../../core/services/api.service';

@Component({
  selector: 'app-admin-page',
  standalone: true,
  imports: [JsonPipe],
  template: `
    <div class="space-y-6">
      <div class="rounded-3xl border border-rose-200 bg-white p-6 shadow-xs">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span class="rounded-full bg-rose-100 px-3 py-1 font-mono text-xs font-semibold text-rose-800">
              Protected Route: Admin Role Required
            </span>
            <h1 class="mt-2 text-2xl font-bold text-slate-900">Admin Security Console</h1>
            <p class="mt-1 text-sm text-slate-600">
              Accessible only to users holding the <code class="font-mono">Admin</code> role in
              Keycloak. Enforced by both Angular <code class="font-mono">roleGuard('Admin')</code>
              and NestJS <code class="font-mono">&#64;Roles(Role.Admin)</code>.
            </p>
          </div>
          <button
            type="button"
            (click)="verifyAdminApi()"
            class="min-h-11 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
          >
            Re-verify GET /api/auth/admin-only
          </button>
        </div>

        @if (apiResponse()) {
          <pre class="mt-5 overflow-auto rounded-2xl bg-slate-950 p-4 font-mono text-xs text-emerald-200">{{ apiResponse() | json }}</pre>
        }
        @if (errorMsg()) {
          <div role="alert" class="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
            {{ errorMsg() }}
          </div>
        }
      </div>

      <!-- RBAC Policy Table -->
      <section class="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 class="text-base font-bold text-slate-900">IVM Role-Based Access Control Matrix</h2>
        <div class="mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead class="bg-slate-50 text-slate-600">
              <tr>
                <th class="px-4 py-3 font-semibold">Resource / Action</th>
                <th class="px-4 py-3 font-semibold">Admin</th>
                <th class="px-4 py-3 font-semibold">Manager</th>
                <th class="px-4 py-3 font-semibold">Employee</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              <tr>
                <td class="px-4 py-3 font-mono">GET /api/dashboard/summary, /products, /categories, /stock-movements</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">Allow</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">Allow</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">Allow</td>
              </tr>
              <tr>
                <td class="px-4 py-3 font-mono">POST / PATCH /products, /categories, /stock-adjustments</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">Allow</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">Allow</td>
                <td class="px-4 py-3 font-semibold text-rose-700">403 Forbidden</td>
              </tr>
              <tr>
                <td class="px-4 py-3 font-mono">DELETE /api/products/:id, /api/categories/:id</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">Allow</td>
                <td class="px-4 py-3 font-semibold text-rose-700">403 Forbidden</td>
                <td class="px-4 py-3 font-semibold text-rose-700">403 Forbidden</td>
              </tr>
              <tr>
                <td class="px-4 py-3 font-mono">GET /api/auth/admin-only &amp; /admin route</td>
                <td class="px-4 py-3 font-semibold text-emerald-700">Allow</td>
                <td class="px-4 py-3 font-semibold text-rose-700">403 Forbidden</td>
                <td class="px-4 py-3 font-semibold text-rose-700">403 Forbidden</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
})
export class AdminPageComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  readonly apiResponse = signal<RoleAreaResponse | null>(null);
  readonly errorMsg = signal<string | null>(null);

  ngOnInit(): void {
    void this.verifyAdminApi();
  }

  async verifyAdminApi(): Promise<void> {
    this.errorMsg.set(null);
    try {
      const res = await firstValueFrom(this.auth.testRoleEndpoint('admin-only'));
      this.apiResponse.set(res);
    } catch (err) {
      this.errorMsg.set(this.api.parseError(err).message);
    }
  }
}

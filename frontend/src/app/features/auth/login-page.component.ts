import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService, KEYCLOAK_CONFIG } from '../../core/auth/auth.service';

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="mx-auto max-w-4xl space-y-6 py-4">
      <!-- Reason / Error Banner -->
      @if (reasonBanner()) {
        <div
          role="alert"
          class="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900"
        >
          <p class="font-semibold">Authentication Required (401)</p>
          <p class="mt-1 text-xs">{{ reasonBanner() }}</p>
        </div>
      }

      @if (auth.authError()) {
        <div
          role="alert"
          class="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900"
        >
          <p class="font-semibold">Keycloak Connection Notice</p>
          <p class="mt-1 text-xs">{{ auth.authError() }}</p>
          <p class="mt-1 text-xs text-rose-800">
            Ensure Keycloak is running at
            <code class="font-mono">{{ keycloakConfig.url }}</code>
            with realm <code class="font-mono">{{ keycloakConfig.realm }}</code>.
          </p>
        </div>
      }

      <!-- Main Hero Card -->
      <section class="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div class="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div class="space-y-3">
            <span
              class="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700"
            >
              <span class="h-2 w-2 rounded-full bg-indigo-600" aria-hidden="true"></span>
              OIDC • Authorization Code Flow + PKCE (S256)
            </span>
            <h1 class="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Sign in to IVM Console
            </h1>
            <p class="max-w-xl text-sm leading-relaxed text-slate-600">
              Authentication is delegated entirely to <strong>Keycloak</strong> as the Identity
              Provider. Credentials are never handled by Angular or NestJS—Keycloak issues signed
              RS256 JWT tokens verified by NestJS via JWKS.
            </p>
          </div>

          <div class="flex shrink-0 flex-col gap-3 sm:flex-row lg:flex-col">
            @if (auth.authenticated()) {
              <a
                routerLink="/dashboard"
                class="inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
              >
                Continue as {{ auth.profile()?.username }} →
              </a>
              <button
                type="button"
                (click)="auth.logout()"
                class="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Sign out
              </button>
            } @else {
              <button
                type="button"
                (click)="signIn()"
                class="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
              >
                <span>Sign in with Keycloak</span>
                <span aria-hidden="true">→</span>
              </button>
            }
          </div>
        </div>

        <!-- OIDC Config Metadata -->
        <dl class="mt-6 grid grid-cols-1 gap-3 border-t border-slate-100 pt-6 sm:grid-cols-3">
          <div class="rounded-xl bg-slate-50 p-3.5">
            <dt class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Identity Provider
            </dt>
            <dd class="mt-1 font-mono text-xs font-semibold text-slate-900">
              {{ keycloakConfig.url }}
            </dd>
          </div>
          <div class="rounded-xl bg-slate-50 p-3.5">
            <dt class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Keycloak Realm
            </dt>
            <dd class="mt-1 font-mono text-xs font-semibold text-slate-900">
              {{ keycloakConfig.realm }}
            </dd>
          </div>
          <div class="rounded-xl bg-slate-50 p-3.5">
            <dt class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Public Client ID
            </dt>
            <dd class="mt-1 font-mono text-xs font-semibold text-slate-900">
              {{ keycloakConfig.clientId }} (PKCE)
            </dd>
          </div>
        </dl>
      </section>

      <!-- RBAC Role Matrix Reference -->
      <section class="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 class="text-base font-bold text-slate-900">
          Configured Keycloak Test Personas &amp; RBAC Matrix
        </h2>
        <p class="mt-1 text-xs text-slate-600">
          Sign in with any of the three realm users to verify frontend route guards and backend
          API role enforcement.
        </p>

        <div class="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div class="rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
            <div class="flex items-center justify-between">
              <span class="font-mono text-sm font-bold text-slate-900">admin_user</span>
              <span class="rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                Admin
              </span>
            </div>
            <ul class="mt-3 space-y-1.5 text-xs text-slate-700">
              <li>• Access <code class="font-mono">/admin</code> &amp; <code class="font-mono">/manager</code></li>
              <li>• Create, edit &amp; <strong>delete</strong> products/categories</li>
              <li>• Execute ACID stock adjustments</li>
              <li>• Call <code class="font-mono">GET /api/auth/admin-only</code></li>
            </ul>
          </div>

          <div class="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
            <div class="flex items-center justify-between">
              <span class="font-mono text-sm font-bold text-slate-900">manager_user</span>
              <span class="rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                Manager
              </span>
            </div>
            <ul class="mt-3 space-y-1.5 text-xs text-slate-700">
              <li>• Access <code class="font-mono">/manager</code> (<code class="font-mono">/admin</code> → 403)</li>
              <li>• Create &amp; edit products/categories</li>
              <li>• Execute ACID stock adjustments</li>
              <li>• Delete operations blocked (403)</li>
            </ul>
          </div>

          <div class="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
            <div class="flex items-center justify-between">
              <span class="font-mono text-sm font-bold text-slate-900">employee_user</span>
              <span class="rounded-full bg-sky-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                Employee
              </span>
            </div>
            <ul class="mt-3 space-y-1.5 text-xs text-slate-700">
              <li>• Read Dashboard, Products &amp; Ledger</li>
              <li>• View personal OIDC &amp; JWT Profile</li>
              <li>• <code class="font-mono">/manager</code> &amp; <code class="font-mono">/admin</code> → 403</li>
              <li>• Write/Delete APIs blocked (403)</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  `,
})
export class LoginPageComponent {
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly keycloakConfig = KEYCLOAK_CONFIG;

  readonly reasonBanner = computed(() => {
    const reason = this.route.snapshot.queryParamMap.get('reason');
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (reason === 'unauthorized') {
      return 'Your access token was missing, invalid, or expired. Sign in again to receive a fresh JWT from Keycloak.';
    }
    if (returnUrl) {
      return `Please sign in with Keycloak to access "${returnUrl}".`;
    }
    return null;
  });

  async signIn(): Promise<void> {
    if (this.auth.authenticated()) {
      await this.router.navigate(['/dashboard']);
      return;
    }
    const returnUrl =
      this.route.snapshot.queryParamMap.get('returnUrl') ?? '/dashboard';
    await this.auth.login(returnUrl);
  }
}

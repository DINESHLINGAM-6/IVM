import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-unauthorized-page',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="mx-auto max-w-2xl py-8">
      <section class="rounded-3xl border border-rose-200 bg-white p-8 shadow-sm">
        <div class="flex items-center gap-3">
          <span
            class="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 font-mono text-lg font-bold text-rose-700"
          >
            403
          </span>
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-rose-700">
              Authorization Denied (RBAC Route Guard)
            </p>
            <h1 class="text-2xl font-bold text-slate-900">Access Forbidden</h1>
          </div>
        </div>

        <p class="mt-4 text-sm leading-relaxed text-slate-600">
          You are authenticated as
          <strong class="font-mono text-slate-900">{{ auth.profile()?.username ?? 'unknown' }}</strong>,
          but your current Keycloak role(s) do not allow access to
          <code class="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-900">{{ attemptedPath() }}</code>.
        </p>

        <dl class="mt-6 grid grid-cols-1 gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-2">
          <div>
            <dt class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Required Role(s)
            </dt>
            <dd class="mt-1 font-mono text-sm font-bold text-rose-700">
              {{ requiredRoles() }}
            </dd>
          </div>
          <div>
            <dt class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Your Assigned Role(s)
            </dt>
            <dd class="mt-1 font-mono text-sm font-bold text-slate-900">
              {{ currentRoles() }}
            </dd>
          </div>
        </dl>

        <div class="mt-6 flex flex-wrap gap-3">
          <a
            routerLink="/dashboard"
            class="inline-flex min-h-11 items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Back to Dashboard
          </a>
          <a
            routerLink="/profile"
            class="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Inspect JWT &amp; Profile
          </a>
        </div>
      </section>
    </div>
  `,
})
export class UnauthorizedPageComponent {
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  readonly attemptedPath = computed(
    () => this.route.snapshot.queryParamMap.get('attempted') ?? 'requested route',
  );

  readonly requiredRoles = computed(
    () => this.route.snapshot.queryParamMap.get('required') ?? 'Admin',
  );

  readonly currentRoles = computed(() => {
    const roles = this.auth.roles();
    return roles.length > 0 ? roles.join(', ') : 'none';
  });
}

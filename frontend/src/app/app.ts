import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './core/auth/auth.service';
import { ApiService } from './core/services/api.service';
import { RealtimeSyncService } from './core/services/realtime-sync.service';
import { RequestTraceService } from './core/services/request-trace.service';
import { RequestInspectorDrawerComponent } from './shared/components/request-inspector-drawer.component';
import { ToastContainerComponent } from './shared/components/toast-container.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ToastContainerComponent,
    RequestInspectorDrawerComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  readonly traceService = inject(RequestTraceService);
  readonly realtime = inject(RealtimeSyncService);

  readonly mobileNavOpen = signal(false);
  readonly dbHealthy = signal<boolean | null>(null);
  readonly dbStatusLabel = signal('Checking API...');
  readonly redisStatusLabel = signal('Redis: checking...');
  readonly firebaseStatusLabel = signal('Firebase: checking...');

  readonly navItems = [
    { path: '/dashboard', label: 'Dashboard', badge: 'KPI' },
    { path: '/products', label: 'Products', badge: 'CRUD' },
    { path: '/categories', label: 'Categories', badge: 'FK' },
    { path: '/movements', label: 'Stock Ledger', badge: 'ACID' },
    { path: '/profile', label: 'Profile & JWT', badge: 'OIDC' },
    { path: '/manager', label: 'Manager Hub', badge: 'MGR' },
    { path: '/admin', label: 'Admin Console', badge: 'ADMIN' },
    { path: '/architecture', label: 'Architecture & Data Lab', badge: 'DAY 3' },
  ];

  ngOnInit(): void {
    void this.refreshHealth();
    void this.realtime.connect();
  }

  async refreshHealth(): Promise<void> {
    try {
      const health = await firstValueFrom(this.api.checkHealth());
      this.dbHealthy.set(health.database === 'connected');
      this.dbStatusLabel.set(
        health.database === 'connected'
          ? 'PostgreSQL Connected'
          : 'PostgreSQL Unavailable',
      );
      this.redisStatusLabel.set(
        health.redis ? `Redis: ${health.redis.status}` : 'Redis: n/a',
      );
      this.firebaseStatusLabel.set(
        health.firebase ? `Firebase: ${health.firebase.status}` : 'Firebase: n/a',
      );
    } catch {
      this.dbHealthy.set(false);
      this.dbStatusLabel.set('Backend / PG Offline');
      this.redisStatusLabel.set('Redis: unknown');
      this.firebaseStatusLabel.set('Firebase: unknown');
    }
  }
}

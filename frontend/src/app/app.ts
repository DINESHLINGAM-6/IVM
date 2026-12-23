import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './core/auth/auth.service';
import { ApiService } from './core/services/api.service';
import { RealtimeSyncService } from './core/services/realtime-sync.service';
import { RequestTraceService } from './core/services/request-trace.service';
import { RequestInspectorDrawerComponent } from './shared/components/request-inspector-drawer.component';
import { ToastContainerComponent } from './shared/components/toast-container.component';

interface NavItem {
  path: string;
  label: string;
  requiresManager?: boolean;
  requiresAdmin?: boolean;
  requiresAuth?: boolean;
}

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
  readonly dbStatusLabel = signal('Checking services...');
  readonly serviceSummaryLabel = signal('Database · Cache · Live Sync');

  private readonly allNavItems: NavItem[] = [
    { path: '/dashboard', label: 'Dashboard' },
    { path: '/products', label: 'Products' },
    { path: '/orders', label: 'Orders' },
    { path: '/categories', label: 'Categories' },
    { path: '/movements', label: 'Stock Ledger' },
    { path: '/profile', label: 'My Profile', requiresAuth: true },
  ];

  readonly navItems = computed(() =>
    this.allNavItems.filter((item) => {
      if (item.requiresAdmin && !this.auth.canDeleteInventory()) return false;
      if (item.requiresManager && !this.auth.canManageInventory()) return false;
      if (item.requiresAuth && !this.auth.authenticated()) return false;
      return true;
    }),
  );

  ngOnInit(): void {
    void this.refreshHealth();
    void this.realtime.connect();
  }

  async refreshHealth(): Promise<void> {
    try {
      const health = await firstValueFrom(this.api.checkHealth());
      const pgOk = health.database === 'connected';
      this.dbHealthy.set(pgOk);

      if (!pgOk) {
        this.dbStatusLabel.set('Database Unavailable');
      } else if (health.status === 'degraded') {
        this.dbStatusLabel.set('Degraded Mode');
      } else {
        this.dbStatusLabel.set('All Systems Operational');
      }

      const redisState = health.redis?.status === 'connected' ? 'Cache On' : 'Cache Off';
      const mqState = health.rabbitmq?.status === 'connected' ? 'Queue On' : 'Queue Off';
      this.serviceSummaryLabel.set(`Database · ${redisState} · ${mqState}`);
    } catch {
      this.dbHealthy.set(false);
      this.dbStatusLabel.set('Services Offline');
      this.serviceSummaryLabel.set('Unable to reach backend');
    }
  }
}

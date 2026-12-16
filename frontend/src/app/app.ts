import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './core/services/api.service';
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
  readonly traceService = inject(RequestTraceService);

  readonly mobileNavOpen = signal(false);
  readonly dbHealthy = signal<boolean | null>(null);
  readonly dbStatusLabel = signal('Checking API...');

  readonly navItems = [
    { path: '/dashboard', label: 'Dashboard', badge: 'KPI' },
    { path: '/products', label: 'Products', badge: 'CRUD' },
    { path: '/categories', label: 'Categories', badge: 'FK' },
    { path: '/movements', label: 'Stock Ledger', badge: 'ACID' },
    { path: '/architecture', label: 'Architecture Lab', badge: 'DAY 1' },
  ];

  ngOnInit(): void {
    void this.refreshHealth();
  }

  async refreshHealth(): Promise<void> {
    try {
      const health = await firstValueFrom(this.api.checkHealth());
      this.dbHealthy.set(health.status === 'ok' && health.database === 'connected');
      this.dbStatusLabel.set('PostgreSQL Connected');
    } catch {
      this.dbHealthy.set(false);
      this.dbStatusLabel.set('Backend Offline');
    }
  }
}

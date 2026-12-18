import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import Keycloak, { KeycloakTokenParsed } from 'keycloak-js';
import { Observable, firstValueFrom } from 'rxjs';
import {
  APP_ROLES,
  AppRole,
  BackendProfileResponse,
  DecodedJwtParts,
  RoleAreaResponse,
  UserProfile,
} from './auth.models';

export const KEYCLOAK_CONFIG = {
  url: 'http://localhost:8080',
  realm: 'ivm-realm',
  clientId: 'angular-client',
};

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = 'http://localhost:3000/api';
  private keycloak: Keycloak | null = null;

  readonly initialized = signal(false);
  readonly authenticated = signal(false);
  readonly authError = signal<string | null>(null);
  readonly profile = signal<UserProfile | null>(null);
  readonly accessToken = signal<string | null>(null);
  readonly idToken = signal<string | null>(null);
  readonly tokenExpiresAt = signal<number | null>(null);
  readonly lastBackendProfile = signal<BackendProfileResponse | null>(null);

  readonly roles = computed<AppRole[]>(() => this.profile()?.roles ?? []);
  readonly isAdmin = computed(() => this.roles().includes('Admin'));
  readonly isManager = computed(() => this.roles().includes('Manager'));
  readonly isEmployee = computed(() => this.roles().includes('Employee'));
  readonly canManageInventory = computed(
    () => this.isAdmin() || this.isManager(),
  );
  readonly canDeleteInventory = computed(() => this.isAdmin());

  readonly decodedAccessToken = computed<DecodedJwtParts | null>(() => {
    const token = this.accessToken();
    return token ? this.decodeJwt(token) : null;
  });

  async init(): Promise<void> {
    if (this.initialized()) return;

    try {
      this.keycloak = new Keycloak(KEYCLOAK_CONFIG);

      this.keycloak.onTokenExpired = () => {
        void this.refreshToken(30);
      };

      this.keycloak.onAuthLogout = () => {
        this.clearAuthState();
      };

      const isAuthenticated = await this.keycloak.init({
        onLoad: 'check-sso',
        pkceMethod: 'S256',
        checkLoginIframe: false,
      });

      this.authenticated.set(isAuthenticated);
      this.authError.set(null);

      if (isAuthenticated) {
        this.syncStateFromKeycloak();
      } else {
        this.clearAuthState();
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to reach Keycloak at http://localhost:8080.';
      this.authError.set(message);
      this.clearAuthState();
    } finally {
      this.initialized.set(true);
    }
  }

  async login(redirectPath?: string): Promise<void> {
    if (!this.keycloak) {
      await this.init();
    }
    if (!this.keycloak) {
      this.authError.set('Keycloak client failed to initialize.');
      return;
    }

    const redirectUri = redirectPath
      ? `${window.location.origin}${redirectPath}`
      : `${window.location.origin}/dashboard`;

    await this.keycloak.login({ redirectUri });
  }

  async logout(): Promise<void> {
    if (!this.keycloak) {
      this.clearAuthState();
      return;
    }

    const redirectUri = `${window.location.origin}/login`;
    await this.keycloak.logout({ redirectUri });
  }

  async refreshToken(minValiditySeconds = 30): Promise<string | null> {
    if (!this.keycloak || !this.authenticated()) {
      return null;
    }

    try {
      const refreshed = await this.keycloak.updateToken(minValiditySeconds);
      if (refreshed) {
        this.syncStateFromKeycloak();
      }
      return this.keycloak.token ?? null;
    } catch {
      this.authError.set('Session expired. Please sign in again with Keycloak.');
      this.clearAuthState();
      return null;
    }
  }

  hasAnyRole(allowedRoles: AppRole[]): boolean {
    if (allowedRoles.length === 0) return true;
    const currentRoles = this.roles();
    return allowedRoles.some((role) => currentRoles.includes(role));
  }

  fetchBackendProfile(): Observable<BackendProfileResponse> {
    return this.http.get<BackendProfileResponse>(`${this.apiBaseUrl}/auth/profile`);
  }

  async refreshBackendProfile(): Promise<BackendProfileResponse> {
    const res = await firstValueFrom(this.fetchBackendProfile());
    this.lastBackendProfile.set(res);
    return res;
  }

  testRoleEndpoint(
    area: 'admin-only' | 'manager-area' | 'employee-area',
  ): Observable<RoleAreaResponse> {
    return this.http.get<RoleAreaResponse>(`${this.apiBaseUrl}/auth/${area}`);
  }

  private syncStateFromKeycloak(): void {
    if (!this.keycloak) return;

    const parsed = (this.keycloak.tokenParsed ?? {}) as KeycloakTokenParsed & {
      preferred_username?: string;
      email?: string;
      email_verified?: boolean;
      given_name?: string;
      family_name?: string;
      name?: string;
      realm_access?: { roles?: string[] };
      resource_access?: Record<string, { roles?: string[] }>;
    };

    const realmRoles = parsed.realm_access?.roles ?? [];
    const clientRoles =
      parsed.resource_access?.[KEYCLOAK_CONFIG.clientId]?.roles ?? [];
    const allRoles = Array.from(new Set([...realmRoles, ...clientRoles]));
    const appRoles = allRoles.filter((role): role is AppRole =>
      APP_ROLES.includes(role as AppRole),
    );

    const firstName = parsed.given_name ?? null;
    const lastName = parsed.family_name ?? null;
    const username = parsed.preferred_username ?? parsed.sub ?? 'user';
    const fullName =
      parsed.name ??
      ([firstName, lastName].filter(Boolean).join(' ') || username);

    this.authenticated.set(true);
    this.accessToken.set(this.keycloak.token ?? null);
    this.idToken.set(this.keycloak.idToken ?? null);
    this.tokenExpiresAt.set(parsed.exp ? parsed.exp * 1000 : null);
    this.profile.set({
      sub: parsed.sub ?? '',
      username,
      email: parsed.email ?? null,
      emailVerified: Boolean(parsed.email_verified),
      firstName,
      lastName,
      fullName,
      roles: appRoles,
      allRoles,
    });
  }

  private clearAuthState(): void {
    this.authenticated.set(false);
    this.profile.set(null);
    this.accessToken.set(null);
    this.idToken.set(null);
    this.tokenExpiresAt.set(null);
    this.lastBackendProfile.set(null);
  }

  private decodeJwt(token: string): DecodedJwtParts | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    return {
      header: this.decodeBase64UrlJson(parts[0]),
      payload: this.decodeBase64UrlJson(parts[1]),
      signaturePreview: `${parts[2].slice(0, 24)}...${parts[2].slice(-12)}`,
      rawToken: token,
    };
  }

  private decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
    try {
      const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(
        normalized.length + ((4 - (normalized.length % 4)) % 4),
        '=',
      );
      const decoded = atob(padded);
      return JSON.parse(decoded) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}

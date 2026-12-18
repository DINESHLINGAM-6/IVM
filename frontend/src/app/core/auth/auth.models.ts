export type AppRole = 'Admin' | 'Manager' | 'Employee';

export const APP_ROLES: AppRole[] = ['Admin', 'Manager', 'Employee'];

export interface UserProfile {
  sub: string;
  username: string;
  email: string | null;
  emailVerified: boolean;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  roles: AppRole[];
  allRoles: string[];
}

export interface DecodedJwtParts {
  header: Record<string, unknown> | null;
  payload: Record<string, unknown> | null;
  signaturePreview: string;
  rawToken: string;
}

export interface BackendProfileResponse {
  authenticated: boolean;
  profile: UserProfile & {
    issuer: string | null;
    clientId: string | null;
    scope: string[];
    tokenIssuedAt: string | null;
    tokenExpiresAt: string | null;
  };
  appRoles: AppRole[];
  verifiedAt: string;
}

export interface RoleAreaResponse {
  status: string;
  endpoint: string;
  requiredRoles: AppRole[];
  accessedBy: string;
  message: string;
  capabilities: string[];
  timestamp: string;
}

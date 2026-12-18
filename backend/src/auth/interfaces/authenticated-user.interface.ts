export interface KeycloakJwtPayload {
  sub: string;
  iss?: string;
  aud?: string | string[];
  azp?: string;
  exp?: number;
  iat?: number;
  jti?: string;
  preferred_username?: string;
  email?: string;
  email_verified?: boolean;
  given_name?: string;
  family_name?: string;
  name?: string;
  realm_access?: {
    roles?: string[];
  };
  resource_access?: Record<
    string,
    {
      roles?: string[];
    }
  >;
  scope?: string;
}

export interface AuthenticatedUser {
  sub: string;
  username: string;
  email: string | null;
  emailVerified: boolean;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  roles: string[];
  issuer: string | null;
  clientId: string | null;
  scope: string[];
  tokenIssuedAt: string | null;
  tokenExpiresAt: string | null;
}

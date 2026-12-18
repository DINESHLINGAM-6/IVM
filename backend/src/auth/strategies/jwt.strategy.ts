import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { passportJwtSecret } from 'jwks-rsa';
import { ExtractJwt, Strategy } from 'passport-jwt';
import {
  AuthenticatedUser,
  KeycloakJwtPayload,
} from '../interfaces/authenticated-user.interface';

/**
 * Verifies Keycloak RS256 JWT access tokens against the realm's JWKS endpoint.
 * No shared secret is stored; public signing keys are fetched and cached via JWKS.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  private readonly keycloakClientId: string;

  constructor(configService: ConfigService) {
    const keycloakUrl = configService
      .get<string>('KEYCLOAK_URL', 'http://localhost:8080')
      .replace(/\/+$/, '');
    const realm = configService.get<string>('KEYCLOAK_REALM', 'ivm-realm');
    const issuer = `${keycloakUrl}/realms/${realm}`;
    const jwksUri = `${issuer}/protocol/openid-connect/certs`;

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      issuer,
      algorithms: ['RS256'],
      secretOrKeyProvider: passportJwtSecret({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 10,
        jwksUri,
      }),
    });

    this.keycloakClientId = configService.get<string>(
      'KEYCLOAK_CLIENT_ID',
      'angular-client',
    );
  }

  validate(payload: KeycloakJwtPayload): AuthenticatedUser {
    if (!payload?.sub) {
      throw new UnauthorizedException('Token payload is missing subject (sub) claim.');
    }

    const realmRoles = payload.realm_access?.roles ?? [];
    const clientRoles =
      payload.resource_access?.[this.keycloakClientId]?.roles ?? [];
    const roles = Array.from(new Set([...realmRoles, ...clientRoles]));

    const firstName = payload.given_name ?? null;
    const lastName = payload.family_name ?? null;
    const fullName =
      payload.name ??
      ([firstName, lastName].filter(Boolean).join(' ') ||
        payload.preferred_username ||
        payload.sub);

    return {
      sub: payload.sub,
      username: payload.preferred_username ?? payload.sub,
      email: payload.email ?? null,
      emailVerified: Boolean(payload.email_verified),
      firstName,
      lastName,
      fullName,
      roles,
      issuer: payload.iss ?? null,
      clientId: payload.azp ?? null,
      scope: payload.scope ? payload.scope.split(' ').filter(Boolean) : [],
      tokenIssuedAt: payload.iat
        ? new Date(payload.iat * 1000).toISOString()
        : null,
      tokenExpiresAt: payload.exp
        ? new Date(payload.exp * 1000).toISOString()
        : null,
    };
  }
}

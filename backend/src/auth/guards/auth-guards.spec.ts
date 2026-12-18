import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

jest.mock('@nestjs/passport', () => ({
  AuthGuard: () =>
    class MockAuthGuard {
      canActivate() {
        return true;
      }
    },
}));

import { Role } from '../roles.enum';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

function createMockContext(user?: { roles?: string[] }): ExecutionContext {
  return {
    getHandler: () => (() => undefined),
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RBAC & JWT Guards', () => {
  describe('RolesGuard', () => {
    it('allows @Public() routes without roles', () => {
      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValueOnce(true),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);

      expect(guard.canActivate(createMockContext())).toBe(true);
    });

    it('allows user holding a required role', () => {
      const reflector = {
        getAllAndOverride: jest
          .fn()
          .mockReturnValueOnce(false)
          .mockReturnValueOnce([Role.Admin, Role.Manager]),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);

      expect(guard.canActivate(createMockContext({ roles: ['Manager'] }))).toBe(
        true,
      );
    });

    it('throws ForbiddenException (403) when user lacks required role', () => {
      const reflector = {
        getAllAndOverride: jest
          .fn()
          .mockReturnValueOnce(false)
          .mockReturnValueOnce([Role.Admin]),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);

      expect(() =>
        guard.canActivate(createMockContext({ roles: ['Employee'] })),
      ).toThrow(ForbiddenException);
    });
  });

  describe('JwtAuthGuard', () => {
    it('throws UnauthorizedException (401) for expired tokens', () => {
      const reflector = new Reflector();
      const guard = new JwtAuthGuard(reflector);

      expect(() =>
        guard.handleRequest(null, false, { name: 'TokenExpiredError' }),
      ).toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException (401) when Bearer token is missing', () => {
      const reflector = new Reflector();
      const guard = new JwtAuthGuard(reflector);

      expect(() =>
        guard.handleRequest(null, false, { message: 'No auth token' }),
      ).toThrow(UnauthorizedException);
    });
  });
});

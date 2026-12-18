import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from './decorators/current-user.decorator';
import { Roles } from './decorators/roles.decorator';
import { AuthenticatedUser } from './interfaces/authenticated-user.interface';
import { Role } from './roles.enum';

@Controller('auth')
export class AuthController {
  /**
   * Returns the verified user profile and token metadata extracted from the Keycloak JWT.
   * Accessible to any authenticated user (Admin, Manager, Employee).
   */
  @Get('profile')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return {
      authenticated: true,
      profile: user,
      appRoles: user.roles.filter((r) =>
        Object.values(Role).includes(r as Role),
      ),
      verifiedAt: new Date().toISOString(),
    };
  }

  /**
   * Protected endpoint restricted exclusively to Admin users.
   */
  @Get('admin-only')
  @Roles(Role.Admin)
  getAdminResource(@CurrentUser() user: AuthenticatedUser) {
    return {
      status: 'granted',
      endpoint: 'GET /api/auth/admin-only',
      requiredRoles: [Role.Admin],
      accessedBy: user.username,
      message:
        'Admin access verified via Keycloak RS256 JWT signature & RBAC guard.',
      capabilities: [
        'Delete products and categories',
        'Manage inventory catalog & stock adjustments',
        'Access full system audit and admin controls',
      ],
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Protected endpoint restricted to Manager and Admin users.
   */
  @Get('manager-area')
  @Roles(Role.Admin, Role.Manager)
  getManagerResource(@CurrentUser() user: AuthenticatedUser) {
    return {
      status: 'granted',
      endpoint: 'GET /api/auth/manager-area',
      requiredRoles: [Role.Admin, Role.Manager],
      accessedBy: user.username,
      message:
        'Manager/Admin access verified. Stock adjustments and catalog edits are permitted.',
      capabilities: [
        'Create and update products & categories',
        'Execute IN / OUT / ADJUSTMENT stock transactions',
        'Inspect stock movement audit ledger',
      ],
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Protected endpoint accessible to Employee, Manager, and Admin users.
   */
  @Get('employee-area')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  getEmployeeResource(@CurrentUser() user: AuthenticatedUser) {
    return {
      status: 'granted',
      endpoint: 'GET /api/auth/employee-area',
      requiredRoles: [Role.Admin, Role.Manager, Role.Employee],
      accessedBy: user.username,
      message:
        'Employee read-level access verified. Catalog, dashboard KPIs, and ledger views are permitted.',
      capabilities: [
        'View inventory dashboard & KPIs',
        'Browse products, categories, and stock movement history',
        'Retrieve personal OIDC profile',
      ],
      timestamp: new Date().toISOString(),
    };
  }
}

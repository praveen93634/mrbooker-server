export const RBAC_MODULES = [
  'employees',
  'appointments',
  'customers',
  'monitoring',
] as const;

export type RbacModule = (typeof RBAC_MODULES)[number];

export const RBAC_ACTIONS = ['read', 'create', 'edit', 'delete'] as const;

export type RbacAction = (typeof RBAC_ACTIONS)[number];

export type PermissionCode = `${RbacModule}:${RbacAction}`;

export const ROLE_NAMES = ['admin', 'employee'] as const;

export type RoleName = (typeof ROLE_NAMES)[number];

export interface PermissionDefinition {
  module: RbacModule;
  action: RbacAction;
  code: PermissionCode;
  description: string;
}

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  { module: 'employees', action: 'read', code: 'employees:read', description: 'View employee records' },
  { module: 'employees', action: 'create', code: 'employees:create', description: 'Add new employees' },
  { module: 'employees', action: 'edit', code: 'employees:edit', description: 'Update employee status or location' },
  { module: 'employees', action: 'delete', code: 'employees:delete', description: 'Remove or deactivate employees' },

  { module: 'appointments', action: 'read', code: 'appointments:read', description: 'View appointments and availability' },
  { module: 'appointments', action: 'create', code: 'appointments:create', description: 'Book appointments' },
  { module: 'appointments', action: 'edit', code: 'appointments:edit', description: 'Reschedule, start, or complete appointments' },
  { module: 'appointments', action: 'delete', code: 'appointments:delete', description: 'Cancel appointments' },

  { module: 'customers', action: 'read', code: 'customers:read', description: 'View customer records' },
  { module: 'customers', action: 'create', code: 'customers:create', description: 'Create customer records' },
  { module: 'customers', action: 'edit', code: 'customers:edit', description: 'Edit customer records' },
  { module: 'customers', action: 'delete', code: 'customers:delete', description: 'Delete customer records' },

  { module: 'monitoring', action: 'read', code: 'monitoring:read', description: 'View server runtime metrics' },
];

export const ROLE_DEFINITIONS: Record<
  RoleName,
  { description: string; permissions: readonly PermissionCode[] }
> = {
  admin: {
    description: 'Full administrative access across all modules and records.',
    permissions: PERMISSION_CATALOG.map((item) => item.code),
  },
  employee: {
    description: 'Technician access scoped to assigned appointments and own profile/GPS.',
    permissions: [
      'appointments:read',
      'appointments:edit',
      'employees:read',
      'employees:edit',
    ],
  },
};

export const toPermissionCode = (
  module: RbacModule,
  action: RbacAction,
): PermissionCode => `${module}:${action}`;

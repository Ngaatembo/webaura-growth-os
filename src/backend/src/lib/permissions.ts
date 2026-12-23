export const TENANT_ROLES = ['owner', 'admin', 'manager', 'employee', 'approver'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export type Capability =
  | 'tenant.manage'
  | 'members.manage'
  | 'integrations.manage'
  | 'crm.write'
  | 'crm.delete'
  | 'content.write'
  | 'agents.run'
  | 'approve'
  | 'audit.read';

const MATRIX: Record<Capability, readonly TenantRole[]> = {
  'tenant.manage': ['owner', 'admin'],
  'members.manage': ['owner', 'admin'],
  'integrations.manage': ['owner', 'admin'],
  'crm.write': ['owner', 'admin', 'manager', 'employee'],
  'crm.delete': ['owner', 'admin', 'manager'],
  'content.write': ['owner', 'admin', 'manager', 'employee'],
  'agents.run': ['owner', 'admin', 'manager', 'employee'],
  approve: ['owner', 'admin', 'manager', 'approver'],
  'audit.read': ['owner', 'admin', 'manager'],
};

export function roleCan(role: TenantRole, capability: Capability): boolean {
  return MATRIX[capability].includes(role);
}

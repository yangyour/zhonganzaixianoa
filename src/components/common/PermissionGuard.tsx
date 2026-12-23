import React from 'react';
import { useOAStore } from '@/store/OAStoreContext';
import type { PermissionCode } from '@/types/oa';

export function usePermission(code: PermissionCode): boolean {
  const { hasPermission } = useOAStore();
  return hasPermission(code);
}

interface PermissionGuardProps {
  perm: PermissionCode;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

export const PermissionGuard: React.FC<PermissionGuardProps> = ({
  perm,
  fallback = null,
  children,
}) => {
  const allowed = usePermission(perm);
  if (!allowed) return <>{fallback}</>;
  return <>{children}</>;
};

export function maskPhone(phone: string, unmask: boolean): string {
  if (unmask || !phone) return phone;
  return phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2');
}

export function maskAmount(amount: number, unmask: boolean): string {
  if (unmask) return `¥${amount.toLocaleString('zh-CN')}`;
  return '¥ ***,***';
}

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { AdminSidebarItem } from '@/components/layout/AdminSidebar';

export interface RegisteredAdminSidebar {
  title: string;
  icon?: string;
  backTo?: string;
  headerAction?: React.ReactNode;
  items: AdminSidebarItem[];
  activeId: string;
  onSelect: (id: string) => void;
}

interface AdminLayoutContextValue {
  sidebar: RegisteredAdminSidebar | null;
  setSidebar: (next: RegisteredAdminSidebar | null) => void;
  mobileDrawerOpen: boolean;
  setMobileDrawerOpen: (open: boolean) => void;
}

const AdminLayoutContext = createContext<AdminLayoutContextValue | null>(null);

function isSameSidebar(a: RegisteredAdminSidebar | null, b: RegisteredAdminSidebar | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.title !== b.title ||
    a.icon !== b.icon ||
    a.backTo !== b.backTo ||
    a.activeId !== b.activeId ||
    a.items.length !== b.items.length
  ) {
    return false;
  }
  for (let i = 0; i < a.items.length; i += 1) {
    const x = a.items[i];
    const y = b.items[i];
    if (x.id !== y.id || x.label !== y.label || x.icon !== y.icon || x.count !== y.count) {
      return false;
    }
  }
  return true;
}

export const AdminLayoutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [sidebar, setSidebarState] = useState<RegisteredAdminSidebar | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const setSidebar = useCallback((next: RegisteredAdminSidebar | null) => {
    setSidebarState((prev) => (isSameSidebar(prev, next) ? prev : next));
  }, []);

  const value = useMemo<AdminLayoutContextValue>(
    () => ({ sidebar, setSidebar, mobileDrawerOpen, setMobileDrawerOpen }),
    [sidebar, setSidebar, mobileDrawerOpen]
  );

  return (
    <AdminLayoutContext.Provider value={value}>
      {children}
    </AdminLayoutContext.Provider>
  );
};

export function useAdminLayout(): AdminLayoutContextValue | null {
  return useContext(AdminLayoutContext);
}

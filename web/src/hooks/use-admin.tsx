"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiWhoami } from "@/hooks/api";

interface AdminContextValue {
  /** null = 探测中；true = 站长；false = 游客 */
  admin: boolean | null;
}

const AdminContext = createContext<AdminContextValue>({ admin: null });

export function AdminProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiWhoami().then((ok) => {
      if (!cancelled) setAdmin(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return <AdminContext.Provider value={{ admin }}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminContextValue {
  return useContext(AdminContext);
}

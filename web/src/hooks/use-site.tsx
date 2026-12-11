"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiGet, type PublicSite } from "@/hooks/api";
import { useAdmin } from "@/hooks/use-admin";

interface SiteContextValue {
  /** /api/public/site 全站信息（顶栏 logo/站名/导航开关、Turnstile key 等） */
  site: PublicSite | null;
  /** 站长未读通知数（铃铛角标） */
  unread: number;
  refreshSite: () => void;
  refreshUnread: () => void;
}

const SiteContext = createContext<SiteContextValue>({
  site: null,
  unread: 0,
  refreshSite: () => {},
  refreshUnread: () => {},
});

export function SiteProvider({ children }: { children: ReactNode }) {
  const { admin } = useAdmin();
  const [site, setSite] = useState<PublicSite | null>(null);
  const [unread, setUnread] = useState(0);

  const refreshSite = useCallback(() => {
    let cancelled = false;
    apiGet<PublicSite>("/api/public/site")
      .then((s) => {
        if (!cancelled) setSite(s);
      })
      .catch(() => {
        /* 错误 toast 已由 api 层处理 */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshUnread = useCallback(() => {
    let cancelled = false;
    apiGet<{ unread: number }>("/api/admin/notifications/count")
      .then((r) => {
        if (!cancelled) setUnread(r.unread);
      })
      .catch(() => {
        /* 错误 toast 已由 api 层处理 */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => refreshSite(), [refreshSite]);

  useEffect(() => {
    if (!admin) {
      setUnread(0);
      return;
    }
    return refreshUnread();
  }, [admin, refreshUnread]);

  const value = useMemo(
    () => ({ site, unread, refreshSite, refreshUnread }),
    [site, unread, refreshSite, refreshUnread]
  );

  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export function useSite(): SiteContextValue {
  return useContext(SiteContext);
}

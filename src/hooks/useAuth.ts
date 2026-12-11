import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

type SessionType = "owner" | "admin" | "cost_settings_pin";

interface Session {
  token: string;
  type: SessionType;
  expiresAt: string;
}

const OWNER_STORAGE_KEY = "ph_supplies_owner_session";
const ADMIN_STORAGE_KEY = "ph_supplies_admin_session";

const getStoredSession = (key: string): Session | null => {
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return null;
    return JSON.parse(stored);
  } catch {
    return null;
  }
};

export function useAuth() {
  const [isOwnerAuthenticated, setIsOwnerAuthenticated] = useState(() => {
    const session = getStoredSession(OWNER_STORAGE_KEY);
    return !!session && new Date(session.expiresAt) > new Date();
  });
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(() => {
    const session = getStoredSession(ADMIN_STORAGE_KEY);
    return !!session && new Date(session.expiresAt) > new Date();
  });
  const [loading, setLoading] = useState(true);

  const validateSession = useCallback(
    async (session: Session): Promise<boolean> => {
      // 1. Check local expiry first
      if (new Date(session.expiresAt) < new Date()) {
        return false;
      }

      // 2. If offline, trust local validity
      if (!navigator.onLine) {
        return true;
      }

      try {
        const { data, error } = await supabase.functions.invoke(
          "validate-session",
          {
            body: { sessionToken: session.token, sessionType: session.type },
          },
        );

        if (error) {
          console.warn(
            "Session validation network error, falling back to local (resilient mode):",
            error,
          );
          // NETWORK ERROR (or other non-auth error) -> Trust local
          return true;
        }

        // Explicit invalidation from server
        return data?.valid === true;
      } catch (error) {
        console.warn(
          "Session validation failed (exception), falling back to local:",
          error,
        );
        // Exception -> Trust local
        return true;
      }
    },
    [],
  );

  const checkAuth = useCallback(async (isBackground = false) => {
    if (!isBackground) setLoading(true);

    // Check owner session
    const ownerSession = getStoredSession(OWNER_STORAGE_KEY);
    if (ownerSession) {
      const isValid = await validateSession(ownerSession);
      setIsOwnerAuthenticated(isValid);
      if (!isValid) {
        localStorage.removeItem(OWNER_STORAGE_KEY);
      }
    } else {
      setIsOwnerAuthenticated(false);
    }

    // Check admin session
    const adminSession = getStoredSession(ADMIN_STORAGE_KEY);
    if (adminSession) {
      const isValid = await validateSession(adminSession);
      setIsAdminAuthenticated(isValid);
      if (!isValid) {
        localStorage.removeItem(ADMIN_STORAGE_KEY);
      }
    } else {
      setIsAdminAuthenticated(false);
    }

    if (!isBackground) setLoading(false);
  }, [validateSession]);

  useEffect(() => {
    checkAuth();

    // Check session validity every minute
    const interval = setInterval(() => checkAuth(true), 60000);
    return () => clearInterval(interval);
  }, [checkAuth]);

  const verifyPin = async (
    pin: string,
    pinType: SessionType,
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const { data, error } = await supabase.functions.invoke("verify-pin", {
        body: { pin, pinType },
      });

      if (error) {
        return { success: false, error: error.message };
      }

      if (!data?.success) {
        return { success: false, error: data?.error || "Invalid PIN" };
      }

      const session: Session = {
        token: data.sessionToken,
        type: pinType,
        expiresAt: data.expiresAt,
      };

      if (pinType === "owner") {
        localStorage.setItem(OWNER_STORAGE_KEY, JSON.stringify(session));
        setIsOwnerAuthenticated(true);
      } else if (pinType === "admin") {
        localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(session));
        setIsAdminAuthenticated(true);
      }

      return { success: true };
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Authentication failed";
      return {
        success: false,
        error: message,
      };
    }
  };

  const verifyCostSettingsPin = async (
    pin: string,
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const { data, error } = await supabase.functions.invoke("verify-pin", {
        body: { pin, pinType: "cost_settings_pin" },
      });

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: data?.success === true, error: data?.error };
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Verification failed";
      return { success: false, error: message };
    }
  };

  const changePin = async (
    pinType: SessionType,
    newPin: string,
  ): Promise<{ success: boolean; error?: string }> => {
    // Check for Owner OR Admin session
    const ownerSession = getStoredSession(OWNER_STORAGE_KEY);
    const adminSession = getStoredSession(ADMIN_STORAGE_KEY);

    const activeSession = ownerSession || adminSession;

    if (!activeSession) {
      return { success: false, error: "Authorization required" };
    }

    try {
      const { data, error } = await supabase.functions.invoke("change-pin", {
        body: {
          ownerSessionToken: activeSession.token,
          pinType,
          newPin,
        },
      });

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: data?.success === true, error: data?.error };
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Failed to change PIN";
      return { success: false, error: message };
    }
  };

  const logoutOwner = () => {
    localStorage.removeItem(OWNER_STORAGE_KEY);
    setIsOwnerAuthenticated(false);
    localStorage.removeItem(ADMIN_STORAGE_KEY);
    setIsAdminAuthenticated(false);
  };

  const logoutAdmin = () => {
    localStorage.removeItem(ADMIN_STORAGE_KEY);
    setIsAdminAuthenticated(false);
  };

  const getOwnerSessionToken = (): string | null => {
    const session = getStoredSession(OWNER_STORAGE_KEY);
    return session?.token ?? null;
  };

  const checkAdminStatus = async (): Promise<{
    exists: boolean;
    error?: string;
  }> => {
    try {
      const { data, error } =
        await supabase.functions.invoke("check-admin-status");
      if (error) return { exists: false, error: error.message };
      return { exists: data.exists === true };
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Unknown error";
      return { exists: false, error: message };
    }
  };

  const setupAdmin = async (
    newPin: string,
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const { data, error } = await supabase.functions.invoke("setup-admin", {
        body: { newPin },
      });

      if (error) return { success: false, error: error.message };
      if (!data.success) return { success: false, error: data.error };

      // Auto login
      const session: Session = {
        token: data.sessionToken,
        type: "admin",
        expiresAt: data.expiresAt,
      };
      localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(session));
      setIsAdminAuthenticated(true);

      return { success: true };
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Unknown error";
      return { success: false, error: message };
    }
  };

  return {
    isOwnerAuthenticated,
    isAdminAuthenticated,
    loading,
    verifyPin,
    verifyCostSettingsPin,
    changePin,
    logoutOwner,
    logoutAdmin,
    getOwnerSessionToken,
    checkAuth,
    checkAdminStatus,
    setupAdmin,
  };
}

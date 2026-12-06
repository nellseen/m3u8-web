import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  api,
  AuthStateResponse,
  EnginesResponse,
  HealthResponse,
  StatusResponse,
} from '../lib/api';

interface AuthContextValue {
  authState: AuthStateResponse | null;
  status: StatusResponse | null;
  health: HealthResponse | null;
  engines: EnginesResponse | null;
  loading: boolean;
  enginesLoading: boolean;
  operatorToken: string | null;
  setOperatorToken: (token: string | null) => void;
  refreshAll: () => Promise<void>;
  refreshEngines: () => Promise<void>;
  openUnlockModal: (onUnlocked?: (token: string) => void) => void;
  unlockModalOpen: boolean;
  closeUnlockModal: () => void;
  handleUnlockSuccess: (token: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Operator token kept strictly in React memory (never persisted to localStorage/sessionStorage)
  const [operatorToken, setOperatorTokenState] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);

  const [authState, setAuthState] = useState<AuthStateResponse | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [engines, setEngines] = useState<EnginesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [enginesLoading, setEnginesLoading] = useState(true);

  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const pendingUnlockCb = useRef<((token: string) => void) | null>(null);

  const setOperatorToken = useCallback((token: string | null) => {
    tokenRef.current = token;
    setOperatorTokenState(token);
  }, []);

  const refreshAll = useCallback(async () => {
    const [a, s, h] = await Promise.all([
      api.getAuthState(tokenRef.current).catch(() => null),
      api.getStatus().catch(() => null),
      api.getHealth().catch(() => null),
    ]);
    if (a) {
      setAuthState(a);
      if (tokenRef.current && !a.operatorAuthorized) {
        setOperatorToken(null);
      }
    }
    if (s) setStatus(s);
    if (h) setHealth(h);
    setLoading(false);
  }, [setOperatorToken]);

  const refreshEngines = useCallback(async () => {
    setEnginesLoading(true);
    try {
      const e = await api.getEngines();
      setEngines(e);
    } catch {
      // Keep previous snapshot on transient failure
    } finally {
      setEnginesLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
    refreshEngines();

    const interval = setInterval(() => {
      refreshAll();
    }, 5000);

    return () => clearInterval(interval);
  }, [refreshAll, refreshEngines]);

  const openUnlockModal = useCallback((onUnlocked?: (token: string) => void) => {
    pendingUnlockCb.current = onUnlocked || null;
    setUnlockModalOpen(true);
  }, []);

  const closeUnlockModal = useCallback(() => {
    pendingUnlockCb.current = null;
    setUnlockModalOpen(false);
  }, []);

  const handleUnlockSuccess = useCallback(
    (token: string) => {
      setOperatorToken(token);
      setUnlockModalOpen(false);
      const cb = pendingUnlockCb.current;
      pendingUnlockCb.current = null;
      refreshAll();
      if (cb) cb(token);
    },
    [refreshAll, setOperatorToken]
  );

  return (
    <AuthContext.Provider
      value={{
        authState,
        status,
        health,
        engines,
        loading,
        enginesLoading,
        operatorToken,
        setOperatorToken,
        refreshAll,
        refreshEngines,
        openUnlockModal,
        unlockModalOpen,
        closeUnlockModal,
        handleUnlockSuccess,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiClient, ApiError, getStoredToken, setStoredToken } from '../api/client.ts';
import type { EnrollmentReceipt, PaymentRecord, StudentProfile, UserSession } from '../shared.ts';

interface AuthContextValue {
  loading: boolean;
  user: UserSession | null;
  profile: StudentProfile | null;
  payment: PaymentRecord | null;
  receipt: EnrollmentReceipt | null;
  login: (identifier: string, password: string) => Promise<UserSession>;
  logout: () => void;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState<boolean>(true);
  const [user, setUser] = useState<UserSession | null>(null);
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [payment, setPayment] = useState<PaymentRecord | null>(null);
  const [receipt, setReceipt] = useState<EnrollmentReceipt | null>(null);

  const refreshSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setProfile(null);
      setPayment(null);
      setReceipt(null);
      setLoading(false);
      return;
    }

    try {
      const me = await apiClient.getMe();
      setUser(me.user);
      setProfile(me.profile);
      setPayment(me.payment);
      setReceipt(me.receipt);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setStoredToken(null);
        setUser(null);
        setProfile(null);
        setPayment(null);
        setReceipt(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await apiClient.login(identifier, password);
    setStoredToken(res.token);
    setUser(res.user);
    setProfile(res.profile);
    await refreshSession();
    return res.user;
  }, [refreshSession]);

  const logout = useCallback(() => {
    void apiClient.logout().catch(() => {});
    setStoredToken(null);
    setUser(null);
    setProfile(null);
    setPayment(null);
    setReceipt(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ loading, user, profile, payment, receipt, login, logout, refreshSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}

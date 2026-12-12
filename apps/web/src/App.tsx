import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { InstitutionalLayout } from './components/InstitutionalLayout.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { EnrollmentReceiptPage } from './pages/EnrollmentReceiptPage.tsx';
import { EnrollmentWorkspacePage } from './pages/EnrollmentWorkspacePage.tsx';
import { PaymentsPage } from './pages/PaymentsPage.tsx';
import { PortalLoginPage } from './pages/PortalLoginPage.tsx';
import { StudentDashboardPage } from './pages/StudentDashboardPage.tsx';
import type { Role } from './shared.ts';

const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage.tsx')
  .then((module) => ({ default: module.AdminDashboardPage })));

function RequireRole({
  roles,
  children,
}: {
  roles: Role[];
  children: React.ReactNode;
}) {
  const { loading, user } = useAuth();
  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-margin py-space-xl text-text-muted">
        Verificando sesión institucional...
      </div>
    );
  }
  if (!user) return <Navigate to="/" replace />;
  if (!roles.includes(user.rol)) {
    return <Navigate to={user.rol === 'ADMIN' ? '/admin' : '/estudiante'} replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <InstitutionalLayout>
          <Routes>
            <Route path="/" element={<PortalLoginPage />} />
            <Route
              path="/estudiante"
              element={
                <RequireRole roles={['ESTUDIANTE']}>
                  <StudentDashboardPage />
                </RequireRole>
              }
            />
            <Route
              path="/matricula"
              element={
                <RequireRole roles={['ESTUDIANTE']}>
                  <EnrollmentWorkspacePage />
                </RequireRole>
              }
            />
            <Route
              path="/pagos"
              element={
                <RequireRole roles={['ESTUDIANTE']}>
                  <PaymentsPage />
                </RequireRole>
              }
            />
            <Route
              path="/constancia"
              element={
                <RequireRole roles={['ESTUDIANTE']}>
                  <EnrollmentReceiptPage />
                </RequireRole>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRole roles={['ADMIN']}>
                  <Suspense fallback={<p role="status" className="mx-auto max-w-7xl p-6">Cargando panel de administración…</p>}>
                    <AdminDashboardPage />
                  </Suspense>
                </RequireRole>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </InstitutionalLayout>
      </AuthProvider>
    </BrowserRouter>
  );
}

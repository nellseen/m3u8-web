import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OperatorUnlockModal } from './components/OperatorUnlockModal';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { EnginesPage } from './pages/EnginesPage';
import { InspectorPage } from './pages/InspectorPage';
import { SettingsPage } from './pages/SettingsPage';

function RootRedirect() {
  const { authState, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090B0F] text-sm text-slate-400">
        Memuat status sesi...
      </div>
    );
  }
  return <Navigate to={authState?.authenticated ? '/dashboard' : '/login'} replace />;
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/engines" element={<EnginesPage />} />
            <Route path="/inspector" element={<InspectorPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
          <OperatorUnlockModal />
          <Toaster
            theme="dark"
            position="bottom-right"
            toastOptions={{
              className:
                'border border-white/10 bg-[#10131A] text-[#F4F6FA] font-sans text-xs shadow-2xl',
            }}
          />
        </BrowserRouter>
      </AuthProvider>
    </MotionConfig>
  );
}

export default App;

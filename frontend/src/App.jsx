import { Suspense, lazy } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { useI18n } from './i18n/I18nContext.jsx';
import Layout from './components/Layout.jsx';
import AuthPage from './pages/AuthPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import DiscoverPage from './pages/DiscoverPage.jsx';
import CatalogBookDetailPage from './pages/CatalogBookDetailPage.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import BookDetailPage from './pages/BookDetailPage.jsx';
import HistoryPage from './pages/HistoryPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import AdminPortalPage from './pages/AdminPortalPage.jsx';

const ReaderPage = lazy(() => import('./pages/ReaderPage.jsx'));

function ReaderRouteGuard() {
  const { isAuthed, checking } = useAuth();
  const { t } = useI18n();
  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-soft)' }}>
        <span className="spinner" /> {t('common.loading')}
      </div>
    );
  }
  return isAuthed ? (
    <Suspense
      fallback={
        <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-soft)' }}>
          <span className="spinner" /> {t('reader.loadingBook')}
        </div>
      }
    >
      <ReaderPage />
    </Suspense>
  ) : (
    <Navigate to="/login" replace />
  );
}

function ProtectedRoute() {
  const { isAuthed, checking } = useAuth();
  const { t } = useI18n();

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-soft)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="spinner" />
          <span>{t('common.loading')}</span>
        </div>
      </div>
    );
  }

  return isAuthed ? (
    <Layout>
      <Outlet />
    </Layout>
  ) : (
    <Navigate to="/login" replace />
  );
}

function RoleRoute({ allowedRoles, children }) {
  const { role } = useAuth();
  return allowedRoles.includes(role) ? children : <Navigate to="/" replace />;
}

function GuestRoute() {
  const { isAuthed, checking } = useAuth();
  if (checking) return null;
  return isAuthed ? <Navigate to="/" replace /> : <Outlet />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/discover/:id" element={<CatalogBookDetailPage />} />
        <Route path="/books" element={<LibraryPage />} />
        <Route path="/books/:id" element={<BookDetailPage />} />
        <Route path="/progress" element={<HistoryPage />} />
        <Route path="/settings" element={<SettingsPage />} />

        <Route
          path="/admin"
          element={
            <RoleRoute allowedRoles={['admin', 'super_admin']}>
              <AdminPortalPage mode="admin" />
            </RoleRoute>
          }
        />
        <Route
          path="/super-admin"
          element={
            <RoleRoute allowedRoles={['super_admin']}>
              <AdminPortalPage mode="super_admin" />
            </RoleRoute>
          }
        />
      </Route>

      <Route path="/read/:libraryId" element={<ReaderRouteGuard />} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

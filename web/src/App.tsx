import { Navigate, Route, Routes } from 'react-router-dom';
import HelperInstall from './components/HelperInstall';
import Layout from './components/Layout';
import { useAuth } from './lib/auth';
import AdminPage from './pages/AdminPage';
import HomePage from './pages/HomePage';
import LibraryPage from './pages/LibraryPage';
import LoginPage from './pages/LoginPage';
import ModelPage from './pages/ModelPage';
import PrintersPage from './pages/PrintersPage';
import SettingsPage from './pages/SettingsPage';
import StatsPage from './pages/StatsPage';
import WishlistPage from './pages/WishlistPage';

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="auth-screen">
        <div className="muted">Lade …</div>
      </div>
    );
  }

  if (!user) return <LoginPage />;

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/bibliothek" element={<LibraryPage />} />
        <Route path="/model/:id" element={<ModelPage />} />
        <Route path="/wunschliste" element={<WishlistPage />} />
        <Route path="/drucker" element={<PrintersPage />} />
        <Route path="/statistik" element={<StatsPage />} />
        <Route path="/einstellungen/helfer" element={
          <section className="panel">
            <h1>Bambu-Studio-Helfer koppeln</h1>
            <HelperInstall />
          </section>
        } />
        <Route path="/einstellungen" element={<SettingsPage />} />
        {user.role === 'admin' && <Route path="/verwaltung" element={<AdminPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

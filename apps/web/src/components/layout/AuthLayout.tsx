import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { GyanixLogoMark } from '@/assets/Logo.tsx';
import './auth-layout.css';

export function AuthLayout() {
  return (
    <div className="gyanix-auth">
      <div className="auth-shell">
        <aside className="auth-story" aria-label="About Gyanix">
          <AuthBrand />
          <div className="auth-story-body">
            <h2>
              Make room
              <br />
              for <em>curiosity.</em>
            </h2>
            <p>Keep your lectures, coding practice, and study groups in one workspace.</p>
          </div>
        </aside>

        <main className="auth-main" id="main-content" tabIndex={-1}>
          <div className="auth-mobile-brand">
            <AuthBrand />
          </div>
          <div className="auth-main-inner">
            <div className="auth-actions">
              <Link to="/" className="auth-back">
                <ArrowLeft size={16} aria-hidden="true" /> Back to home
              </Link>
            </div>
            <div className="auth-form-surface">
              <Outlet />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function AuthBrand() {
  return (
    <Link to="/" className="auth-brand" aria-label="Gyanix home">
      <GyanixLogoMark size={37} monochrome aria-hidden="true" />
      <span>Gyanix</span>
    </Link>
  );
}

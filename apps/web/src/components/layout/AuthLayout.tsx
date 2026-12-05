import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, BookOpenCheck, BrainCircuit, Sparkles, Users } from 'lucide-react';
import { GyanixLogoMark } from '@/assets/Logo.tsx';
import { LaptopPreview } from '@/features/landing/LandingPage.tsx';
import './auth-layout.css';

/** A clear, accessible auth experience that matches the public Gyanix site. */
export function AuthLayout() {
  return (
    <div className="gyanix-auth">
      <div className="auth-shell">
        <aside className="auth-story" aria-label="About Gyanix">
          <Link to="/" className="auth-brand" aria-label="Gyanix home">
            <GyanixLogoMark size={38} /> <span>gyanix<span className="auth-brand-dot">.</span></span>
          </Link>
          <div className="auth-story-body">
            <span className="auth-eyebrow"><Sparkles size={15} /> YOUR LEARNING, IN ONE PLACE</span>
            <h2>Less juggling tabs.<br /><em>More learning.</em></h2>
            <p>Save lectures, make a learning plan, practise what you know and keep growing with your study circle.</p>
            <div className="auth-story-laptop" aria-hidden="true"><LaptopPreview compact /></div>
          </div>
          <div className="auth-story-features" aria-label="Gyanix features">
            <span><BookOpenCheck size={17}/> Learning paths</span>
            <span><BrainCircuit size={17}/> AI roadmaps</span>
            <span><Users size={17}/> Study rooms</span>
          </div>
        </aside>

        <main className="auth-main" id="main-content">
          <div className="auth-mobile-brand">
            <Link to="/" className="auth-brand" aria-label="Gyanix home">
              <GyanixLogoMark size={33}/> <span>gyanix<span className="auth-brand-dot">.</span></span>
            </Link>
          </div>
          <div className="auth-main-inner">
            <Link to="/" className="auth-back"><ArrowLeft size={16}/> Back to home</Link>
            <div className="auth-form-surface"><Outlet /></div>
            <p className="auth-footer-note">Learn a little every day. <ArrowUpRight size={14}/></p>
          </div>
        </main>
      </div>
    </div>
  );
}

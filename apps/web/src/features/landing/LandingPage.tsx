import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, BookOpen, BookOpenCheck, BrainCircuit,
  Check, CheckCircle2, ChevronDown, ChevronRight, Clock3, Code2,
  Compass, FileText, GraduationCap, Heart, Layers3, Menu, MessageCircle,
  Play, Sparkles, Target, TrendingUp, Users, X,
} from 'lucide-react';
import { GyanixLogoMark } from '@/assets/Logo.tsx';
import { useAuthStore } from '@/stores/authStore.ts';
import './landing.css';

const steps = [
  {
    number: '01',
    title: 'Choose what you want to learn',
    description: 'Start with a topic, a career goal, or a YouTube playlist. Build a learning path that makes sense to you.',
    label: 'Organize your learning',
    preview: 'Your learning paths',
    detail: 'Web Development Fundamentals',
  },
  {
    number: '02',
    title: 'Make a plan with AI',
    description: 'Turn a big goal into manageable steps with an AI roadmap, lectures, practice, and checkpoints.',
    label: 'Find your next step',
    preview: 'Suggested next lesson',
    detail: 'Understanding React components',
  },
  {
    number: '03',
    title: 'Grow with your people',
    description: 'Study in a room together, exchange notes, solve problems, and see how your progress is coming along.',
    label: 'Learn better together',
    preview: 'Study room activity',
    detail: 'Frontend study circle',
  },
] as const;

const faqs = [
  {
    question: 'What exactly is Gyanix?',
    answer: 'Gyanix is a collaborative learning workspace. You can organize video courses, take notes, practice coding, track progress, create AI learning roadmaps, and study with other people in one place.',
  },
  {
    question: 'Can I learn from YouTube videos I already like?',
    answer: 'Yes. Bring YouTube lectures and playlists into your learning paths, keep track of lessons, and build your own study structure around them.',
  },
  {
    question: 'Do I have to follow an AI-generated roadmap?',
    answer: 'Not at all. AI suggestions are optional. You can build and edit your own learning paths, or use a generated roadmap as a starting point.',
  },
  {
    question: 'Does it work on my phone?',
    answer: 'Yes. Gyanix is a responsive web experience designed for phones, tablets, laptops, and desktops. No separate mobile app is required to open the website.',
  },
  {
    question: 'Can I study with friends?',
    answer: 'Study rooms and community spaces let you learn alongside other people, share ideas, and work through questions together.',
  },
] as const;

function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link className={`landing-brand${light ? ' landing-brand--light' : ''}`} to="/" aria-label="Gyanix home">
      <GyanixLogoMark size={35} />
      <span>gyanix<span className="landing-brand-dot">.</span></span>
    </Link>
  );
}

export function LaptopPreview({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`landing-laptop${compact ? ' landing-laptop--compact' : ''}`} role="img" aria-label="Illustration of Gyanix on a laptop showing learning paths, study progress, and an AI roadmap">
      <div className="landing-laptop-lid">
        <div className="landing-laptop-camera" />
        <div className="landing-laptop-screen">
          <div className="preview-sidebar">
            <div className="preview-logo"><GyanixLogoMark size={18} /><span>gyanix</span></div>
            <span className="preview-nav preview-nav--selected"><Layers3 size={13} /> Overview</span>
            <span className="preview-nav"><BookOpen size={13} /> My learning</span>
            <span className="preview-nav"><BrainCircuit size={13} /> AI roadmaps</span>
            <span className="preview-nav"><Users size={13} /> Study rooms</span>
            <div className="preview-sidebar-bottom"><span className="preview-avatar">S</span> Student space</div>
          </div>
          <div className="preview-main">
            <div className="preview-top"><span>Overview</span><span className="preview-avatar preview-avatar--small">S</span></div>
            <p className="preview-eyebrow">MONDAY, YOUR LEARNING SPACE</p>
            <h3>Good morning, learner <span aria-hidden="true">✦</span></h3>
            <p className="preview-intro">Small steps today. Big things ahead.</p>
            <div className="preview-metrics">
              <div><span className="preview-metric-icon mint"><BookOpenCheck size={15} /></span><strong>12</strong><small>Lessons done</small></div>
              <div><span className="preview-metric-icon peach"><Clock3 size={15} /></span><strong>8.5h</strong><small>Focus time</small></div>
              <div><span className="preview-metric-icon lavender"><Target size={15} /></span><strong>68%</strong><small>Path progress</small></div>
            </div>
            <div className="preview-panels">
              <div className="preview-course">
                <div className="preview-panel-heading"><strong>Continue learning</strong><span>View all <ChevronRight size={10} /></span></div>
                <div className="preview-course-cover"><Code2 size={23}/><span>Frontend foundations</span></div>
                <div className="preview-course-details"><strong>Build for the web</strong><small>Next up: React fundamentals</small></div>
                <div className="preview-progress"><span /></div>
                <small className="preview-progress-label">Your journey is taking shape</small>
              </div>
              <div className="preview-ai">
                <div className="preview-panel-heading"><strong>Your AI companion</strong><Sparkles size={15}/></div>
                <div className="preview-ai-icon"><BrainCircuit size={21}/></div>
                <strong>What's next?</strong>
                <p>Keep your momentum going with a personalized next step.</p>
                <span className="preview-ai-action">Explore roadmap <ArrowRight size={11}/></span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="landing-laptop-base"><div className="landing-laptop-notch" /></div>
    </div>
  );
}

export function LandingPage() {
  const session = useAuthStore((state) => state.session);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeStep, setActiveStep] = useState(1);
  const selectedStep = steps[activeStep] ?? steps[0];

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  return (
    <div className="gyanix-landing" id="top">
      <header className="landing-header">
        <div className="landing-container landing-nav">
          <Brand />
          <nav className={`landing-links${menuOpen ? ' landing-links--open' : ''}`} aria-label="Main navigation">
            <a onClick={() => setMenuOpen(false)} href="#features">Features</a>
            <a onClick={() => setMenuOpen(false)} href="#how-it-works">How it works</a>
            <a onClick={() => setMenuOpen(false)} href="#together">Study together</a>
            <a onClick={() => setMenuOpen(false)} href="#faq">FAQ</a>
            <Link className="landing-mobile-signin" to={session ? '/dashboard' : '/login'} onClick={() => setMenuOpen(false)}>{session ? 'Open dashboard' : 'Sign in'}</Link>
          </nav>
          <div className="landing-header-actions">
            <Link className="landing-signin" to={session ? '/dashboard' : '/login'}>{session ? 'My dashboard' : 'Sign in'}</Link>
            <Link className="landing-button landing-button--dark landing-header-cta" to={session ? '/dashboard' : '/register'}>{session ? 'Open workspace' : 'Create account'} <ArrowUpRight size={15}/></Link>
            <button className="landing-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={23}/> : <Menu size={23}/>}</button>
          </div>
        </div>
      </header>

      <main id="main-content">
        <section className="landing-hero landing-container" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <span className="landing-eyebrow"><Sparkles size={15}/> A smarter way to grow</span>
            <h1 id="landing-title">Your learning workspace, <em>all in one place.</em></h1>
            <p>Bring your lessons, AI learning paths, coding practice, and study buddies into one beautifully organized space.</p>
            <div className="landing-hero-actions">
              <Link className="landing-button landing-button--dark" to={session ? '/dashboard' : '/register'}>{session ? 'Go to dashboard' : 'Start your learning space'} <ArrowUpRight size={18}/></Link>
              <a className="landing-button landing-button--outline" href="#how-it-works">See how it works <ArrowRight size={17}/></a>
            </div>
            <div className="landing-hero-proof">
              <div className="landing-proof-icon-group" aria-hidden="true"><span><BookOpen size={17}/></span><span><Code2 size={17}/></span><span><Users size={17}/></span></div>
              <span>Learn. Practice. Connect.<br/><strong>All in your own rhythm.</strong></span>
            </div>
          </div>
          <div className="landing-hero-visual">
            <div className="landing-float landing-float--progress"><span className="landing-float-icon"><TrendingUp size={18}/></span><span><strong>Track your growth</strong><small>One step at a time</small></span></div>
            <LaptopPreview />
            <div className="landing-float landing-float--study"><span className="landing-live-dot"/><span><strong>Study together</strong><small>Better with your people</small></span></div>
          </div>
        </section>

        <section className="landing-benefits landing-container" id="features" aria-labelledby="benefits-title">
          <div className="landing-section-heading landing-section-heading--split">
            <div><span className="landing-kicker">WHY GYANIX</span><h2 id="benefits-title">One space.<br/>So many ways to grow.</h2></div>
            <p>Good learning feels less like keeping up with a dozen tabs and more like finding your flow. Everything you need, thoughtfully connected.</p>
          </div>
          <div className="landing-feature-grid">
            <article className="landing-feature-card landing-feature-card--rose">
              <div className="landing-feature-text"><span className="landing-feature-overline"><BookOpenCheck size={17}/> LEARN YOUR WAY</span><h3>Your learning, beautifully organized.</h3><p>Turn saved YouTube videos and scattered resources into a clear path that you actually want to finish.</p></div>
              <div className="landing-playlist-art" aria-label="Illustration of an organized video learning path">
                <div className="landing-playlist-header"><span><BookOpen size={19}/></span><div><strong>Web Development</strong><small>My learning path</small></div><span className="landing-playlist-ellipsis">···</span></div>
                <div className="landing-playlist-item"><span className="landing-playlist-check"><Check size={15}/></span><div><strong>HTML & CSS foundations</strong><small>Lesson completed</small></div><span>21:40</span></div>
                <div className="landing-playlist-item"><span className="landing-playlist-check"><Check size={15}/></span><div><strong>Modern JavaScript</strong><small>Lesson completed</small></div><span>34:15</span></div>
                <div className="landing-playlist-item landing-playlist-item--active"><span className="landing-playlist-play"><Play size={13} fill="currentColor"/></span><div><strong>Getting started with React</strong><small>Up next</small></div><span>18:20</span></div>
              </div>
            </article>

            <div className="landing-feature-stack">
              <article className="landing-feature-card landing-feature-card--ice landing-feature-card--small">
                <span className="landing-mini-icon landing-mini-icon--blue"><BrainCircuit size={25}/></span>
                <h3>A little help from AI.</h3><p>Find direction, understand tricky topics, and build a roadmap around your goals.</p>
                <span className="landing-feature-tag"><Sparkles size={12}/> Personal learning paths</span>
              </article>
              <article className="landing-feature-card landing-feature-card--cream landing-feature-card--small">
                <span className="landing-mini-icon landing-mini-icon--orange"><TrendingUp size={25}/></span>
                <h3>See how far you've come.</h3><p>Progress, practice, focus time, and small wins worth celebrating.</p>
                <div className="landing-mini-chart" aria-label="Illustrative progress chart"><span style={{height:'34%'}}/><span style={{height:'61%'}}/><span style={{height:'45%'}}/><span style={{height:'78%'}}/><span style={{height:'65%'}}/><span style={{height:'94%'}}/><span style={{height:'83%'}}/></div>
              </article>
            </div>

            <article className="landing-feature-card landing-feature-card--blue">
              <div className="landing-feature-text"><span className="landing-feature-overline"><Users size={17}/> BETTER TOGETHER</span><h3>Big goals feel lighter together.</h3><p>Join study rooms, exchange ideas, and turn solo study time into shared progress.</p></div>
              <div className="landing-room-art">
                <div className="landing-room-top"><span className="landing-room-live"/><strong>Frontend study circle</strong><span>LIVE ROOM</span></div>
                <div className="landing-room-avatars"><span className="room-avatar room-avatar--one">A</span><span className="room-avatar room-avatar--two">J</span><span className="room-avatar room-avatar--three">M</span><span className="room-avatar room-avatar--four">Y</span></div>
                <div className="landing-room-message"><MessageCircle size={17}/><span>Let's figure this out together.</span></div>
                <div className="landing-room-tools"><span><FileText size={15}/> Shared notes</span><span><Code2 size={15}/> Practice</span></div>
              </div>
            </article>
          </div>
        </section>

        <section className="landing-process landing-container" id="how-it-works" aria-labelledby="process-title">
          <div className="landing-section-heading landing-section-heading--center"><span className="landing-kicker">SIMPLE BY DESIGN</span><h2 id="process-title">How it works</h2><p>Your best learning routine starts with a few simple steps.</p></div>
          <div className="landing-process-grid">
            <div className="landing-steps">
              {steps.map((step, index) => (
                <button key={step.number} className={`landing-step${activeStep === index ? ' landing-step--active' : ''}`} onClick={() => setActiveStep(index)} type="button" aria-expanded={activeStep === index} aria-controls="landing-step-preview">
                  <span className="landing-step-top"><span className="landing-step-num">{step.number}</span><strong>{step.title}</strong><ChevronDown className="landing-step-chevron" size={18}/></span>
                  {activeStep === index && <span className="landing-step-description">{step.description}</span>}
                </button>
              ))}
            </div>
            <div className="landing-process-visual" id="landing-step-preview" aria-live="polite">
              <span className="landing-process-spark landing-process-spark--one"><Sparkles size={19}/></span>
              <div className="landing-process-preview">
                <span className="landing-process-meta"><Compass size={15}/> {selectedStep.label}</span>
                <h3>{selectedStep.preview}</h3>
                <div className="landing-process-result"><span className="landing-process-result-icon">{activeStep === 2 ? <Users size={25}/> : activeStep === 1 ? <BrainCircuit size={25}/> : <BookOpen size={25}/>}</span><span><strong>{selectedStep.detail}</strong><small>{activeStep === 2 ? 'Learn with friends, stay inspired' : activeStep === 1 ? 'Suggested for your learning goal' : 'An organized place to begin'}</small></span><CheckCircle2 size={19} className="landing-process-check"/></div>
                <div className="landing-process-foot"><span className="landing-progress-track"><i style={{width:`${(activeStep+1)*33.333}%`}} /></span><small>Step {activeStep + 1} of 3</small></div>
              </div>
              <span className="landing-process-spark landing-process-spark--two"><Heart size={17}/></span>
            </div>
          </div>
        </section>

        <section className="landing-showcase landing-container" id="together" aria-labelledby="showcase-title">
          <div className="landing-showcase-intro"><span className="landing-kicker">A PLACE TO BELONG</span><h2 id="showcase-title">Keep the curiosity.<br/><em>Leave the chaos.</em></h2><p>No more lost lecture links, forgotten notes, or learning in isolation. Gyanix keeps your progress close and your community closer.</p><Link className="landing-text-link" to={session ? '/dashboard' : '/register'}>{session ? 'Open your workspace' : 'Find your learning flow'} <ArrowUpRight size={18}/></Link></div>
          <div className="landing-showcase-art"><LaptopPreview compact /></div>
        </section>

        <section className="landing-faq landing-container" id="faq" aria-labelledby="faq-title">
          <div className="landing-faq-intro"><span className="landing-kicker">GOOD TO KNOW</span><h2 id="faq-title">Questions?<br/>We've got you.</h2><p>Still curious? Explore what Gyanix can help you do.</p><span className="landing-faq-icon"><MessageCircle size={48}/></span></div>
          <div className="landing-faq-list">
            {faqs.map(({question, answer}, index) => (
              <details className="landing-faq-item" key={question} open={index === 0}>
                <summary><span>{question}</span><span className="landing-faq-toggle"><span>+</span></span></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="landing-bottom-cta landing-container" aria-labelledby="bottom-cta-title">
          <span className="landing-cta-decoration landing-cta-decoration--left"><GraduationCap size={64}/></span>
          <div className="landing-bottom-copy"><span className="landing-kicker">YOUR NEXT CHAPTER STARTS HERE</span><h2 id="bottom-cta-title">Good things grow<br/>when we learn together.</h2><p>Make room for your goals. We'll help you find your flow.</p><Link className="landing-button landing-button--dark" to={session ? '/dashboard' : '/register'}>{session ? 'Go to dashboard' : 'Get started with Gyanix'} <ArrowUpRight size={17}/></Link></div>
          <span className="landing-cta-decoration landing-cta-decoration--right"><BookOpenCheck size={80}/></span>
        </section>
      </main>

      <footer className="landing-footer landing-container">
        <div className="landing-footer-main"><div><Brand/><p>Learn at your pace. Grow with your people.<br/>A home for lifelong curiosity.</p></div><div className="landing-footer-columns"><div><strong>Explore</strong><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#together">Study together</a></div><div><strong>Your space</strong><Link to={session ? '/dashboard' : '/login'}>{session ? 'Dashboard' : 'Sign in'}</Link><Link to={session ? '/dashboard' : '/register'}>{session ? 'Open workspace' : 'Create account'}</Link><a href="#faq">Help & FAQ</a></div></div></div>
        <div className="landing-footer-bottom"><span>© {new Date().getFullYear()} Gyanix. Made for curious minds.</span><span>Keep learning, keep becoming. <ArrowUpRight size={14}/></span></div>
      </footer>
    </div>
  );
}

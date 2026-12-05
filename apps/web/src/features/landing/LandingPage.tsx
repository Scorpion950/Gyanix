import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as Tabs from '@radix-ui/react-tabs';
import { ArrowDown, ArrowUpRight, Menu, Minus, Plus, X } from 'lucide-react';
import { GyanixLogoMark } from '@/assets/Logo.tsx';
import { LaptopPreview, ProductPreview, type PreviewView } from '@/components/ui/LaptopPreview.tsx';
import { useAuthStore } from '@/stores/authStore.ts';
import './landing.css';

const navigation = [
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#together', label: 'Study together' },
  { href: '#faq', label: 'FAQ' },
];

const steps = [
  {
    id: 'goal',
    title: 'Choose a learning goal',
    description:
      'Tell Gyanix what you want to learn and generate a roadmap that gives you a place to start.',
    preview: 'roadmap',
  },
  {
    id: 'organise',
    title: 'Organize your resources',
    description:
      'Import a YouTube playlist or build a path from individual lectures, then keep everything in study order.',
    preview: 'paths',
  },
  {
    id: 'study',
    title: 'Study, practise, and track progress',
    description:
      'Work through lectures and coding problems, then use your activity history to see what you’ve covered.',
    preview: 'progress',
  },
] as const satisfies ReadonlyArray<{
  id: string;
  title: string;
  description: string;
  preview: PreviewView;
}>;

const faqs = [
  {
    question: 'Can I import a YouTube playlist?',
    answer:
      'Yes. Paste the URL of a public YouTube playlist to turn its videos into a learning path. You can also create a path and add lectures one at a time.',
  },
  {
    question: 'How do learning roadmaps work?',
    answer:
      'Enter a topic or goal in the roadmap generator. Gyanix uses it to suggest a sequence of topics, milestones, and resources you can work through at your own pace.',
  },
  {
    question: 'Can I practise coding in Gyanix?',
    answer:
      'Yes. Use the code playground to experiment, or choose a problem from coding practice, write a solution, and run it against test cases.',
  },
  {
    question: 'What can we do in a study room?',
    answer:
      'You can watch a YouTube video together, sketch ideas on a shared whiteboard, and talk in the room chat. Join a public room or use a room code for a private group.',
  },
  {
    question: 'Where can I see my progress?',
    answer:
      'Your dashboard shows learning and practice activity. Focus & Analytics brings together your study sessions, focus time, and streaks, and each learning path shows which lectures you’ve completed.',
  },
];

function Brand({ home = false }: { home?: boolean }) {
  return (
    <a
      className="landing-brand"
      href="#top"
      aria-label={home ? 'Gyanix home' : 'Gyanix, back to top'}
    >
      <GyanixLogoMark size={34} monochrome aria-hidden="true" />
      <span>Gyanix</span>
    </a>
  );
}

export function LandingPage() {
  const session = useAuthStore((state) => state.session);
  const primaryPath = session ? '/dashboard' : '/register';
  const primaryLabel = session ? 'Open dashboard' : 'Get started';
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const root = page.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;

    const sentinel = root.querySelector('.landing-top-sentinel');
    const headerObserver = new IntersectionObserver(([entry]) => {
      if (entry) setScrolled(!entry.isIntersecting);
    });
    if (sentinel) headerObserver.observe(sentinel);

    const revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute('data-revealed', '');
            revealObserver.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -6% 0px' },
    );
    root.querySelectorAll('[data-reveal]').forEach((section) => revealObserver.observe(section));

    return () => {
      headerObserver.disconnect();
      revealObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    page.current?.querySelector<HTMLAnchorElement>('.landing-nav a')?.focus();

    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuTrigger.current?.focus();
      }
    }

    const desktop = window.matchMedia('(min-width: 861px)');
    const closeMenu = () => setMenuOpen(false);
    desktop.addEventListener('change', closeMenu);
    window.addEventListener('keydown', dismiss);
    return () => {
      desktop.removeEventListener('change', closeMenu);
      window.removeEventListener('keydown', dismiss);
    };
  }, [menuOpen]);

  return (
    <div className="gyanix-landing" id="top" ref={page}>
      <div className="landing-top-sentinel" aria-hidden="true" />
      <header className="landing-header" data-scrolled={scrolled}>
        <div className="landing-nav-shell">
          <Brand home />
          <nav
            className="landing-nav"
            id="landing-navigation"
            aria-label="Primary"
            data-open={menuOpen}
          >
            {navigation.map(({ href, label }) => (
              <a key={href} href={href} onClick={() => setMenuOpen(false)}>
                {label}
              </a>
            ))}
            {!session && (
              <Link className="landing-mobile-signin" to="/login">
                Sign in
              </Link>
            )}
          </nav>
          <div className="landing-nav-actions">
            {!session && (
              <Link className="landing-signin" to="/login">
                Sign in
              </Link>
            )}
            <Link className="landing-button landing-button--cream landing-nav-cta" to={primaryPath}>
              {primaryLabel}
            </Link>
            <button
              className="landing-menu"
              type="button"
              ref={menuTrigger}
              aria-expanded={menuOpen}
              aria-controls="landing-navigation"
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? (
                <X size={21} aria-hidden="true" />
              ) : (
                <Menu size={21} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="hero-light" aria-hidden="true" />
          <div className="hero-orbit" aria-hidden="true" />
          <div className="landing-container hero-inner">
            <div className="hero-copy">
              <h1 id="landing-title">
                <span>Turn curiosity into</span> <em>real progress.</em>
              </h1>
              <p>
                Organize YouTube lectures, build a learning roadmap, practise coding, and study with
                friends in one workspace.
              </p>
              <div className="hero-actions">
                <Link className="landing-button landing-button--cream" to={primaryPath}>
                  {primaryLabel}
                  <ArrowUpRight size={17} aria-hidden="true" />
                </Link>
                <a className="landing-button landing-button--outline" href="#workspace-preview">
                  Explore the platform
                  <ArrowDown size={16} aria-hidden="true" />
                </a>
              </div>
            </div>
            <div className="hero-preview" id="workspace-preview">
              <LaptopPreview />
            </div>
          </div>
        </section>

        <section
          id="features"
          className="landing-container landing-section"
          aria-labelledby="features-title"
        >
          <div className="section-heading section-heading--split" data-reveal>
            <h2 id="features-title">
              A workspace for
              <br />
              <em>the way you learn.</em>
            </h2>
            <p>
              Keep lectures, notes, and practice connected, so it’s easy to pick up where you left
              off.
            </p>
          </div>
          <div className="features-editorial" data-reveal>
            <article className="feature-paths">
              <div className="feature-copy">
                <h3>Turn playlists into a plan.</h3>
                <p>
                  Import a YouTube playlist, organize it into a learning path, and see which
                  lectures are next.
                </p>
              </div>
              <div className="feature-visual feature-visual--paths">
                <DemoFrame view="paths" label="Learning paths" />
              </div>
            </article>
            <article className="feature-practice">
              <div className="feature-visual feature-visual--practice">
                <DemoFrame view="practice" label="Coding practice" />
              </div>
              <div className="feature-copy">
                <h3>Put what you learn into practice.</h3>
                <p>
                  Work through coding problems and run your solutions against test cases in the
                  browser.
                </p>
              </div>
            </article>
            <div className="feature-details">
              <div>
                <h3>Keep notes with your lectures.</h3>
                <p>
                  Capture an idea at the point in a video where it clicked, then return to it from
                  your notes library.
                </p>
              </div>
              <div>
                <h3>See the work you’ve put in.</h3>
                <p>
                  Follow completed lessons, coding practice, and focus time as your study routine
                  takes shape.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="landing-workflow" aria-labelledby="workflow-title">
          <div className="landing-container landing-section">
            <div className="section-heading" data-reveal>
              <h2 id="workflow-title">
                From a goal
                <br />
                <em>to a study routine.</em>
              </h2>
            </div>
            <Tabs.Root
              className="workflow-grid"
              defaultValue={steps[0].id}
              orientation="vertical"
              data-reveal
            >
              <Tabs.List className="workflow-steps" aria-label="How Gyanix works">
                {steps.map(({ id, title, description }, index) => (
                  <Tabs.Trigger className="workflow-step" key={id} value={id}>
                    <span className="step-number" aria-hidden="true">
                      0{index + 1}
                    </span>
                    <span>
                      <strong>{title}</strong>
                      <span className="step-description">{description}</span>
                    </span>
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              <div className="workflow-stage">
                {steps.map(({ id, preview }) => (
                  <Tabs.Content className="workflow-panel" key={id} value={id}>
                    <DemoFrame view={preview} label="Gyanix workspace" />
                  </Tabs.Content>
                ))}
              </div>
            </Tabs.Root>
          </div>
        </section>

        <section id="together" className="landing-together" aria-labelledby="together-title">
          <div className="landing-container landing-section together-grid">
            <div className="section-heading together-copy" data-reveal>
              <h2 id="together-title">
                Make time to
                <br />
                <em>study together.</em>
              </h2>
              <p>
                Discover public learning paths, then bring friends into a study room to watch a
                lecture, work through ideas on a shared whiteboard, or chat as you go.
              </p>
              <Link
                className="landing-button landing-button--outline"
                to={session ? '/rooms' : primaryPath}
              >
                {session ? 'Browse study rooms' : 'Get started'}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <div className="together-demo" data-reveal>
              <DemoFrame view="rooms" label="Study room" />
            </div>
          </div>
        </section>

        <section
          id="faq"
          className="landing-container landing-section landing-faq"
          aria-labelledby="faq-title"
        >
          <div className="section-heading" data-reveal>
            <h2 id="faq-title">
              Frequently asked
              <br />
              <em>questions.</em>
            </h2>
          </div>
          <div className="faq-list" data-reveal>
            {faqs.map(({ question, answer }) => (
              <details className="faq-item" key={question}>
                <summary>
                  <span>{question}</span>
                  <span className="faq-icon" aria-hidden="true">
                    <Plus size={17} />
                    <Minus size={17} />
                  </span>
                </summary>
                <div className="faq-answer">
                  <p>{answer}</p>
                </div>
              </details>
            ))}
          </div>
        </section>

        <section className="landing-cta" aria-labelledby="cta-title">
          <div className="landing-container cta-inner" data-reveal>
            <h2 id="cta-title">
              What will you
              <br />
              <em>learn next?</em>
            </h2>
            <Link className="landing-button landing-button--cream" to={primaryPath}>
              {primaryLabel}
            </Link>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container">
          <div className="footer-main">
            <div>
              <Brand />
              <p>A learning workspace for lectures, coding practice, and studying together.</p>
            </div>
            <nav aria-label="Footer">
              {navigation.map(({ href, label }) => (
                <a key={href} href={href}>
                  {label}
                </a>
              ))}
              {session ? <Link to="/dashboard">Dashboard</Link> : <Link to="/login">Sign in</Link>}
            </nav>
          </div>
          <div className="footer-bottom">© {new Date().getFullYear()} Gyanix</div>
        </div>
      </footer>
    </div>
  );
}

function DemoFrame({ view, label }: { view: PreviewView; label: string }) {
  return (
    <div className="demo-frame">
      <div className="preview-topline">
        <span>{label}</span>
        <span className="preview-sample">Sample data</span>
      </div>
      <ProductPreview view={view} />
    </div>
  );
}

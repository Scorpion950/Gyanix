import type { CSSProperties } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  ArrowDown,
  BookOpen,
  ChartNoAxesColumn,
  Check,
  Code2,
  FileText,
  LayoutGrid,
  ListVideo,
  MessageCircle,
  Play,
  Users,
  Video,
} from 'lucide-react';
import { BrandLogo } from '@/components/ui/BrandLogo.tsx';
import './laptop-preview.css';

const views = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
  { id: 'paths', label: 'Learning paths', icon: BookOpen },
  { id: 'practice', label: 'Coding practice', icon: Code2 },
  { id: 'notes', label: 'Notes', icon: FileText },
  { id: 'rooms', label: 'Study rooms', icon: Users },
  { id: 'progress', label: 'Progress tracking', icon: ChartNoAxesColumn },
] as const;

type LaptopView = (typeof views)[number]['id'];
export type PreviewView = LaptopView | 'roadmap';

const lessons = [
  { name: 'HTML & semantic markup', duration: '24 min', complete: true },
  { name: 'CSS layout essentials', duration: '32 min', complete: true },
  { name: 'React components', duration: '18 min', complete: false },
] as const;

const week = [
  { day: 'Mon', minutes: 25 },
  { day: 'Tue', minutes: 45 },
  { day: 'Wed', minutes: 35 },
  { day: 'Thu', minutes: 50 },
  { day: 'Fri', minutes: 30 },
  { day: 'Sat', minutes: 60 },
  { day: 'Sun', minutes: 20 },
];

export function LaptopPreview() {
  return (
    <Tabs.Root className="landing-laptop" defaultValue="dashboard">
      <Tabs.List className="preview-selector" aria-label="Gyanix demo views" loop>
        {views.map(({ id, label, icon: Icon }) => (
          <Tabs.Trigger className="preview-tab" key={id} value={id}>
            <Icon size={16} aria-hidden="true" />
            {label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <div className="preview-device">
        <div className="preview-lid">
          <span className="preview-camera" aria-hidden="true" />
          <div className="preview-screen">
            {views.map(({ id, label }) => (
              <Tabs.Content value={id} className="preview-panel" key={id}>
                <div className="preview-sidebar">
                  <BrandLogo
                    className="preview-brand"
                    destination="home"
                    surface="light"
                    size={23}
                  />
                  {views.map(({ id: item, label: name, icon: Icon }) => (
                    <div
                      key={item}
                      className="preview-sidebar-row"
                      data-active={item === id}
                      aria-hidden="true"
                    >
                      <Icon size={14} />
                      {name}
                    </div>
                  ))}
                  <div className="preview-profile" aria-hidden="true">
                    <span>AM</span>Alex Morgan
                  </div>
                </div>
                <div className="preview-main">
                  <div className="preview-topline">
                    <div className="preview-heading-group">
                      <BrandLogo
                        className="preview-mobile-brand"
                        destination="home"
                        surface="light"
                        size={21}
                        markOnly
                      />
                      <span>
                        <span className="preview-crumb">Workspace / </span>
                        {label}
                      </span>
                    </div>
                    <span className="preview-sample">Sample data</span>
                  </div>
                  <ProductPreview view={id} />
                </div>
              </Tabs.Content>
            ))}
          </div>
        </div>
        <div className="preview-base" aria-hidden="true" />
      </div>
    </Tabs.Root>
  );
}

export function ProductPreview({ view }: { view: PreviewView }) {
  switch (view) {
    case 'dashboard':
      return (
        <div className="product-preview dashboard-preview">
          <PreviewHeading
            title="Make today count, Alex."
            description="Pick up where you left off."
          />
          <Metrics />
          <div className="preview-dashboard-grid">
            <div className="preview-surface">
              <h4>
                Study activity <span>This week</span>
              </h4>
              <ActivityChart />
            </div>
            <div className="preview-surface preview-continue">
              <h4>Continue learning</h4>
              <div className="preview-continue-mark">
                <Play size={16} fill="currentColor" />
              </div>
              <strong>Frontend Foundations</strong>
              <Progress />
              <small>8 of 12 lessons complete</small>
            </div>
          </div>
          <div className="preview-surface preview-recent">
            <div className="preview-path-heading">
              <span className="preview-tile-icon">
                <BookOpen size={17} />
              </span>
              <div>
                <strong>Practical Git & GitHub</strong>
                <small>Learning path · 3 of 6 lessons complete</small>
              </div>
            </div>
          </div>
        </div>
      );
    case 'paths':
      return (
        <div className="product-preview">
          <PreviewHeading title="Frontend Foundations" description="Learning paths / My paths" />
          <div className="preview-surface preview-path">
            <div className="preview-path-heading">
              <span className="preview-tile-icon">
                <ListVideo size={20} />
              </span>
              <div>
                <strong>Web development</strong>
                <small>8 of 12 lessons complete</small>
              </div>
              <span className="preview-path-percent">67%</span>
            </div>
            <Progress />
            <ul>
              {lessons.map(({ name, duration, complete }) => (
                <li className="preview-lesson" key={name}>
                  <span data-complete={complete}>
                    {complete ? <Check size={13} /> : <Play size={12} />}
                  </span>
                  <strong>{name}</strong>
                  <small>{duration}</small>
                </li>
              ))}
            </ul>
          </div>
        </div>
      );
    case 'practice':
      return (
        <div className="product-preview">
          <PreviewHeading title="Valid Parentheses" description="Coding practice / Stack" />
          <div className="preview-editor">
            <div className="preview-editor-top">
              <span>
                <Code2 size={15} /> JavaScript
              </span>
              <span>solution.js</span>
            </div>
            <pre>
              <code>
                <span>function</span>
                {' isValid(input) {\n  '}
                <span>const</span>
                {' stack = [];\n  '}
                <span>for</span>
                {' (const char of input) {\n    '}
                <span className="preview-code-comment">{'// Match each closing bracket\n'}</span>
                {'  }\n}'}
              </code>
            </pre>
            <div className="preview-editor-foot">
              <span>Example test</span>
              <span>Input: &quot;()[]&quot; · Expected: true</span>
            </div>
          </div>
        </div>
      );
    case 'notes':
      return (
        <div className="product-preview">
          <PreviewHeading title="Notes library" description="Notes linked to your lectures." />
          <div className="preview-surface preview-note">
            <div className="preview-path-heading">
              <span className="preview-tile-icon">
                <FileText size={18} />
              </span>
              <div>
                <strong>React component notes</strong>
                <small>Frontend Foundations</small>
              </div>
            </div>
            <p>
              A component describes a piece of the UI. Props pass data into it, and state lets it
              remember values between renders.
            </p>
            <span className="preview-note-time">
              <Play size={12} /> 04:12 · React components
            </span>
          </div>
        </div>
      );
    case 'rooms':
      return (
        <div className="product-preview">
          <PreviewHeading
            title="Frontend study circle"
            description="Study rooms / Room workspace"
          />
          <div className="preview-room">
            <div className="preview-room-board">
              <div className="preview-room-toolbar">
                <span>
                  <Video size={14} /> Watch together
                </span>
                <strong>Whiteboard</strong>
              </div>
              <div
                className="preview-board-diagram"
                aria-label="A React diagram with props flowing through a component into the UI"
              >
                <span>Props</span>
                <ArrowDown size={16} aria-hidden="true" />
                <strong>Component</strong>
                <ArrowDown size={16} aria-hidden="true" />
                <span>Rendered UI</span>
              </div>
            </div>
            <div className="preview-room-chat">
              <h4>
                <MessageCircle size={14} /> Room chat
              </h4>
              <div>
                <span>MJ</span>
                <p>
                  <strong>Maya</strong>Let’s trace what happens when the props change.
                </p>
              </div>
              <div>
                <span>AL</span>
                <p>
                  <strong>Alex</strong>I’ll sketch it on the board.
                </p>
              </div>
            </div>
          </div>
        </div>
      );
    case 'progress':
      return (
        <div className="product-preview">
          <PreviewHeading
            title="Focus & Analytics"
            description="Your learning activity this week."
          />
          <Metrics />
          <div className="preview-surface preview-analytics">
            <h4>
              Daily focus time <span>Minutes</span>
            </h4>
            <ActivityChart />
          </div>
        </div>
      );
    case 'roadmap':
      return (
        <div className="product-preview">
          <PreviewHeading
            title="Frontend developer"
            description="AI roadmap / Your learning goal"
          />
          <ol className="preview-roadmap">
            {[
              ['Web foundations', 'Semantic HTML, CSS and layout'],
              ['JavaScript and React', 'Components, state and events'],
              ['Build a small project', 'Put the pieces together in a study timer'],
            ].map(([title, description], index) => (
              <li key={title}>
                <span>{index + 1}</span>
                <div>
                  <strong>{title}</strong>
                  <small>{description}</small>
                </div>
              </li>
            ))}
          </ol>
        </div>
      );
  }
}

function PreviewHeading({ title, description }: { title: string; description: string }) {
  return (
    <header className="preview-heading">
      <h3>{title}</h3>
      <p>{description}</p>
    </header>
  );
}

function Progress() {
  return (
    <div className="preview-progress" aria-hidden="true">
      <span />
    </div>
  );
}

function Metrics() {
  return (
    <dl className="preview-metrics">
      <div>
        <dt>Lessons completed</dt>
        <dd>12</dd>
      </div>
      <div>
        <dt>Focus time</dt>
        <dd>4h 25m</dd>
      </div>
      <div>
        <dt>Current streak</dt>
        <dd>5 days</dd>
      </div>
    </dl>
  );
}

function ActivityChart() {
  return (
    <div
      className="preview-chart"
      role="img"
      aria-label={week.map(({ day, minutes }) => `${day}: ${minutes} minutes`).join(', ')}
    >
      {week.map(({ day, minutes }) => (
        <div key={day}>
          <span style={{ '--activity': `${(minutes / 60) * 100}%` } as CSSProperties} />
          <small>{day}</small>
        </div>
      ))}
    </div>
  );
}

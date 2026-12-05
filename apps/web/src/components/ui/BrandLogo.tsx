import { Link } from 'react-router-dom';
import type { MouseEvent } from 'react';
import { cn } from '@/lib/utils.ts';
import './brand-logo.css';

const destinations = {
  home: { path: '/', label: 'Gyanix home' },
  workspace: { path: '/dashboard', label: 'Gyanix dashboard' },
};

export interface BrandLogoProps {
  className?: string;
  size?: number;
  markOnly?: boolean;
  surface?: 'light' | 'dark';
  destination?: keyof typeof destinations;
  onNavigate?: () => void;
}

export function BrandLogo({
  className,
  size = 32,
  markOnly = false,
  surface,
  destination,
  onNavigate,
}: BrandLogoProps) {
  const classes = cn('brand-logo', className);
  const style = { fontSize: size };
  const artwork = (
    <>
      <span className="brand-logo-icon" aria-hidden="true" />
      {!markOnly && <span className="brand-logo-wordmark">Gyanix</span>}
    </>
  );

  if (!destination) {
    return (
      <span
        className={classes}
        data-surface={surface}
        style={style}
        aria-label={markOnly ? 'Gyanix' : undefined}
        role={markOnly ? 'img' : undefined}
      >
        {artwork}
      </span>
    );
  }

  const { path, label } = destinations[destination];

  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    onNavigate?.();
    if (destination === 'home') window.scrollTo({ top: 0, behavior: 'instant' });
  }

  return (
    <Link
      className={classes}
      to={path}
      aria-label={label}
      data-surface={surface}
      style={style}
      onClick={follow}
    >
      {artwork}
    </Link>
  );
}

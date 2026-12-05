import { cn } from '@/lib/utils.ts';
import { BrandLogo, type BrandLogoProps } from './BrandLogo.tsx';

export interface LoadingScreenProps {
  /** Optional override message */
  message?: string;
  className?: string;
  destination?: BrandLogoProps['destination'];
}

export function LoadingScreen({
  message = 'Loading…',
  className,
  destination = 'home',
}: LoadingScreenProps) {
  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background',
        className,
      )}
    >
      <BrandLogo
        className="motion-safe:animate-pulse"
        destination={destination}
        markOnly
        size={64}
      />
      <p role="status" className="text-sm font-medium tracking-wide text-text-secondary">
        {message}
      </p>
    </div>
  );
}

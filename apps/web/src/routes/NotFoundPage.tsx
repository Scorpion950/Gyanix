import { Link } from 'react-router-dom';
import { BrandLogo } from '@/components/ui/BrandLogo.tsx';
import { useAuthStore } from '@/stores/authStore.ts';

export function NotFoundPage() {
  const session = useAuthStore((state) => state.session);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background p-6 text-center">
      <BrandLogo destination={session ? 'workspace' : 'home'} size={56} markOnly className="mb-6" />
      <h1 className="text-3xl font-heading font-bold text-text-default mb-2">Page not found</h1>
      <p className="text-sm text-text-secondary mb-8 max-w-sm">
        The page you're looking for doesn't exist or has moved. Let's get you back on track.
      </p>
      <Link
        to={session ? '/dashboard' : '/'}
        className="h-10 px-5 rounded-control bg-primary text-primary-foreground text-sm font-medium flex items-center hover:bg-primary/90 transition-colors"
      >
        {session ? 'Back to dashboard' : 'Back to home'}
      </Link>
    </div>
  );
}

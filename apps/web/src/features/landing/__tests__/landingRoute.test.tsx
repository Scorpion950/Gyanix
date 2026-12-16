import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App, { HomeRoute } from '@/App.tsx';
import { AuthLayout } from '@/components/layout/AuthLayout.tsx';
import { LoginPage } from '@/features/auth/LoginPage.tsx';
import { RegisterPage } from '@/features/auth/RegisterPage.tsx';

function renderWithProviders(node: React.ReactNode, location = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <StaticRouter location={location}>{node}</StaticRouter>
    </QueryClientProvider>,
  );
}

describe('public entrance and auth routes', () => {
  it('renders the public hero at / inside App rather than entering ProtectedRoute or /login', () => {
    const html = renderWithProviders(<App />, '/');

    expect(html).toContain('Turn curiosity into');
    expect(html).toContain('landing-laptop');
    expect(html).toContain('Explore the platform');
    expect(html).not.toContain('Welcome back.');
    expect(html).not.toContain('Create your space.');
    expect(html).not.toContain('Loading…');
  });

  it('renders AuthLayout and public LoginPage / RegisterPage immediately even while auth initializes', () => {
    const loginShell = renderWithProviders(<App />, '/login');
    expect(loginShell).toContain('gyanix-auth');
    expect(loginShell).toContain('Welcome back.');
    expect(loginShell).not.toContain('Loading…');

    const registerShell = renderWithProviders(<App />, '/register');
    expect(registerShell).toContain('gyanix-auth');
    expect(registerShell).toContain('Create your space.');
    expect(registerShell).not.toContain('Loading…');
  });

  it('renders LoginPage and RegisterPage cleanly inside AuthLayout', () => {
    const loginHtml = renderWithProviders(<AuthLayout />, '/login');
    expect(loginHtml).toContain('Back to home');

    const signInHtml = renderWithProviders(<LoginPage />, '/login');
    expect(signInHtml).toContain('Welcome back.');
    expect(signInHtml).toContain('Create one');

    const registerHtml = renderWithProviders(<RegisterPage />, '/register');
    expect(registerHtml).toContain('Create your space.');
    expect(registerHtml).toContain('Sign in');
  });

  it('HomeRoute renders LandingPage directly', () => {
    const html = renderWithProviders(<HomeRoute />, '/');
    expect(html).toContain('Turn curiosity into');
  });
});

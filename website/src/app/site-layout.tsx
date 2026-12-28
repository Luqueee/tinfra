import { Analytics } from '@vercel/analytics/react';
import type { ReactNode } from 'react';
import { Outlet } from 'react-router';
import { Footer } from '../components/layout/footer';
import { Header } from '../components/layout/header';
import { useBackgroundParallax } from '../hooks/use-background-parallax';
import { useScrollToTop } from '../hooks/route-effects';
import { PageMetadata } from './page-metadata';

export function SiteLayout({ children }: { children?: ReactNode }) {
  useScrollToTop();
  useBackgroundParallax();
  return (
    <>
      <PageMetadata />
      <div className="flex min-h-screen flex-col">
        <Header />
        {children ?? <Outlet />}
        <Footer />
      </div>
      <Analytics />
    </>
  );
}

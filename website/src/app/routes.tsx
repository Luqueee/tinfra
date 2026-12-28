import type { ReactElement } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { SiteLayout } from './site-layout';
import { ProjectArticle } from '../pages/project-article';
import { projects } from '../data/projects';
import { docsPages, type PagePath } from './seo';
import { DocsArticle } from '../pages/docs-article';
import { NotFound } from '../pages/not-found';

// The browser and prerenderer consume the same page definitions.
export const pageRoutes: { path: PagePath; element: ReactElement }[] = [
  ...docsPages.map((page) => ({
    path: page.path,
    element: <DocsArticle page={page} pages={docsPages} />,
  })),
  ...projects.map((project) => ({
    path: project.path,
    element: <ProjectArticle project={project} />,
  })),
];

export const routes: RouteObject[] = [
  {
    element: <SiteLayout />,
    children: [
      ...pageRoutes,
      { path: '/', element: <Navigate to="/docs/tinfra/" replace /> },
      { path: '/docs', element: <Navigate to="/docs/tinfra/" replace /> },
      { path: '*', element: <NotFound /> },
    ],
  },
];

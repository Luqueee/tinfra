import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { notFoundMarkup } from './src/lib/seo';
import { demoContent } from './src/server/demos';
import { docsContent } from './src/server/docs';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    docsContent(),
    demoContent(),
    {
      name: 'site-seo-head',
      transformIndexHtml: (html) => html.replace('<!-- SEO_HEAD -->', notFoundMarkup()),
    },
  ],
});

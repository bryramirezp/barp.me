import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://barp.me',
  output: 'static',
  devToolbar: { enabled: false },
  // Inline the CSS into the HTML. Vercel caches 404s under /_astro/ as
  // immutable for a year, so a browser that once missed the stylesheet
  // (for example mid-deploy) kept showing the page unstyled.
  build: { inlineStylesheets: 'always' },
});

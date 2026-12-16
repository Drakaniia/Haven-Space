import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  integrations: [
    starlight({
      title: 'Haven Space Docs',
      description: 'Technical documentation for the Haven Space boarding house platform.',
      sidebar: [
        {
          label: 'Getting Started',
          items: [
            { label: 'Overview', slug: 'index' },
            { label: 'Local Setup', slug: 'getting-started/local-setup' },
            { label: 'Scripts & Tooling', slug: 'getting-started/scripts' },
          ],
        },
        {
          label: 'Architecture',
          items: [
            { label: 'System Overview', slug: 'architecture/overview' },
            { label: 'Frontend (TanStack Start)', slug: 'architecture/frontend' },
            { label: 'Backend (Hono Worker)', slug: 'architecture/backend' },
            { label: 'Shared Contracts', slug: 'architecture/contracts' },
          ],
        },
        {
          label: 'API Reference',
          items: [
            { label: 'Authentication & Middleware', slug: 'api/auth' },
            { label: 'Endpoints', slug: 'api/endpoints' },
            { label: 'Error Handling & Validation', slug: 'api/conventions' },
          ],
        },
        {
          label: 'Database',
          items: [
            { label: 'D1 Schema & Migrations', slug: 'database/schema' },
          ],
        },
        {
          label: 'Deployment & CI',
          items: [
            { label: 'Cloudflare Deployment', slug: 'deployment/cloudflare' },
            { label: 'CI/CD Pipeline', slug: 'deployment/ci' },
          ],
        },
      ],
    }),
  ],
});

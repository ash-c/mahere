import netlify from '@netlify/vite-plugin';
import posthog from '@posthog/rollup-plugin';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type PluginOption } from 'vite';

const posthogPlugin =
  process.env.POSTHOG_API_KEY && process.env.POSTHOG_PROJECT_ID
    ? posthog({
        personalApiKey: process.env.POSTHOG_API_KEY,
        projectId: process.env.POSTHOG_PROJECT_ID,
        // failOnError defaults to true: a failed upload fails the build.
        sourcemaps: {
          enabled: true,
          releaseName: 'mahere',
          releaseVersion: process.env.COMMIT_REF,
          deleteAfterUpload: true,
        },
      })
    : undefined;

const plugins: PluginOption[] = [
  tanstackRouter({
    target: 'react',
    autoCodeSplitting: true,
    routesDirectory: './src/web/routes',
    generatedRouteTree: './src/web/routeTree.gen.ts',
  }),
  react(),
  netlify(),
];

if (posthogPlugin) {
  plugins.push(posthogPlugin);
}

export default defineConfig({
  plugins,
  build: {
    sourcemap: posthogPlugin ? 'hidden' : false,
  },
});

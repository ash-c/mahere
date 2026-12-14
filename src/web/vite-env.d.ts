/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_POSTHOG_KEY?: string;
  readonly VITE_POSTHOG_ENABLED?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

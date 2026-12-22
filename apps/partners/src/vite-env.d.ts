/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_PARTNERS_APPLE?: string;
  readonly VITE_SENTRY_DSN?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }

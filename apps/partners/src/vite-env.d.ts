/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_PARTNERS_APPLE?: string;
  readonly VITE_SENTRY_DSN?: string;
  /** Test copy only: where its photos are. */
  readonly VITE_PARTNERS_MEDIA?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }

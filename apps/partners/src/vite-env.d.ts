/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_PARTNERS_APPLE?: string;
  readonly VITE_SENTRY_DSN?: string;
  /** Test copy only: where its photos are. */
  readonly VITE_PARTNERS_MEDIA?: string;
  /** Test copy only: where its Roam Plug Admin is. */
  readonly VITE_PLUG_ADMIN_URL?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }

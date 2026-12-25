/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PLUG_PUBLIC_ORIGIN?: string;
  readonly VITE_PLUG_FLAGS_OPEN?: string;
  /** Where the shops' photos are kept. Only the test copy sets it. */
  readonly VITE_PARTNERS_MEDIA?: string;
  readonly VITE_SENTRY_DSN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

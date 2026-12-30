/** Set by each app's build (Vite). Neither is needed on live. */
interface ImportMetaEnv {
  /** The media address, somewhere else on the test copy. */
  readonly VITE_PARTNERS_MEDIA?: string;
  /** The map files from somewhere else than the media address: only to try them on this computer. */
  readonly VITE_STREET_MAP?: string;
}
interface ImportMeta { readonly env: ImportMetaEnv }
declare module '*.css';

/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the TVmate OP Cloudflare backend, e.g. https://api.example.com. Provider features stay off when unset. */
  readonly VITE_TVMATE_API_URL?: string;
}

declare const __APP_VERSION__: string;

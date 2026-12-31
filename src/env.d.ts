/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the TVMate Cloudflare backend, e.g. https://api.example.com. Provider features stay off when unset. */
  readonly VITE_TVMATE_API_URL?: string;
  /** Temporary pairing route used when no relay is set. Defaults to https://ntfy.sh */
  readonly VITE_TVMATE_NTFY_URL?: string;
  /** The phone-login relay in relay/, e.g. https://tvmate-pair.example.workers.dev */
  readonly VITE_TVMATE_PAIR_URL?: string;
  /** OpenSubtitles.com API key. Online subtitle search stays hidden when unset. */
  readonly VITE_OPENSUBTITLES_KEY?: string;
}

declare const __APP_VERSION__: string;

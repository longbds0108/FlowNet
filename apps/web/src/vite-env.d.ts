/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL of the FlowNet app. Unset while the app is in development. */
  readonly VITE_APP_URL?: string
  /** Public source repository. Unset until one exists. */
  readonly VITE_GITHUB_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

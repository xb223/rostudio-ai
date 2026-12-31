interface ImportMetaEnv {
  VITE_BRIDGE_URL?: string;
  [key: string]: string | undefined;
}

interface ImportMeta {
  env: ImportMetaEnv;
}

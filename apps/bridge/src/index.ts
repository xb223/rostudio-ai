#!/usr/bin/env node
/**
 * RoStudio-AI bridge CLI entry point.
 *
 * Run: `rostudio-bridge` (bin) or `pnpm --filter @rostudio/bridge start`
 */

import { start } from "./server";

const port = parseInt(process.env.PORT ?? "8765", 10);
const host = process.env.HOST ?? "127.0.0.1";

start({ port, host }).catch((err) => {
  console.error("Failed to start bridge:", err);
  process.exit(1);
});

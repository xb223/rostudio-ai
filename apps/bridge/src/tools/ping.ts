/**
 * Ping tool - the "hello world" end-to-end plugin<->bridge handshake.
 *
 * Method: rostudio.tools.ping
 * Params: { message?: string }
 * Result: { pong: string, echo?: string, bridgeTime: number }
 */

import { z } from "zod";
import { registerTool } from "../toolImplementations";

export const pingDefinition = {
  name: "ping",
  description: "Round-trip handshake between the Roblox Studio plugin and the bridge.",
  inputSchema: z.object({
    message: z.string().optional().default("ping"),
  }),
  outputSchema: z.object({
    pong: z.string(),
    echo: z.string().optional(),
    bridgeTime: z.number(),
  }),
};

registerTool(pingDefinition, async (input) => {
  const { message } = (input as { message?: string }) ?? {};
  return {
    pong: "pong",
    echo: message,
    bridgeTime: Date.now(),
  } as const;
});

export default pingDefinition;

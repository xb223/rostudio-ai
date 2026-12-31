declare module "fastify-cors" {
  import { FastifyPluginAsync } from "fastify";
  const cors: FastifyPluginAsync<any>;
  export default cors;
}

declare module "fastify-rate-limit" {
  import { FastifyPluginAsync } from "fastify";
  const rateLimit: FastifyPluginAsync<any>;
  export default rateLimit;
}

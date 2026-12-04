import { handle } from "./handlers.js";
export { Limiter } from "./limiter.js";

export default {
  async fetch(request, env) {
    return handle(request, env);
  },
};

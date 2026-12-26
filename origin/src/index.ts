import { handleApi } from "./http";
import { handleMcp } from "./mcp";

export default {
  fetch(request) {
    const url = new URL(request.url);
    return url.pathname === "/mcp" ? handleMcp(request) : handleApi(request, url);
  },
} satisfies ExportedHandler;

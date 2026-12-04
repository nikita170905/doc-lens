// Writes public/_headers from worker/security.js so static files and API share one policy.
import { writeFileSync } from "node:fs";
import { renderHeadersFile } from "../worker/security.js";
writeFileSync(new URL("../public/_headers", import.meta.url), renderHeadersFile());
console.log("public/_headers written");

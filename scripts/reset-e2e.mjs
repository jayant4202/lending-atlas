// Clears the local e2e database so every end-to-end run starts from an empty schema.
import { rmSync } from "node:fs";
rmSync(new URL("../.wrangler/e2e", import.meta.url), { recursive: true, force: true });
console.log("reset .wrangler/e2e");

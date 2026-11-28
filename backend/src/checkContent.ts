// Usage: npm run check-content [-- path/to/content.json]
import { loadConfig } from "./config.js";
import { ContentError, loadContent } from "./content.js";

const file = process.argv[2] ?? loadConfig().contentPath;
try {
  const r = loadContent(file);
  console.log(r.source === "file" ? `OK: ${file} matches the brief's content.json format` : `NOT FOUND: ${file}`);
  for (const w of r.warnings) console.log(`note: ${w}`);
  process.exit(r.source === "file" ? 0 : 2);
} catch (e) {
  if (e instanceof ContentError) {
    console.error(`INVALID: ${e.message}`);
    process.exit(1);
  }
  throw e;
}

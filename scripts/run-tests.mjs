import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const files = readdirSync(dir)
  .filter((name) => /^test-.*\.ts$/.test(name))
  .sort();

for (const name of files) {
  const result = spawnSync(process.execPath, ["--import", "tsx", `${dir}${name}`], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log(`ok ${files.length} test files`);

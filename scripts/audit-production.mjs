#!/usr/bin/env node
import { execFileSync } from "node:child_process";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

let stdout = "";
try {
  stdout = execFileSync(npm, ["audit", "--omit=dev", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 1024 * 1024 * 20,
  });
} catch (error) {
  stdout = error.stdout?.toString() ?? "";
  if (!stdout.trim()) {
    process.stderr.write(error.stderr?.toString() ?? String(error));
    process.exit(typeof error.status === "number" ? error.status : 1);
  }
}

let report;
try {
  report = JSON.parse(stdout);
} catch (error) {
  process.stderr.write(
    `Unable to parse npm audit --omit=dev --json output: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
}

const vulnerabilities = Object.values(report.vulnerabilities ?? {});
const blocking = vulnerabilities.filter((item) =>
  ["high", "critical"].includes(item.severity),
);

if (blocking.length === 0) {
  console.log("Production audit gate passed: no high or critical findings.");
  process.exit(0);
}

console.error(
  `Production audit gate failed: ${blocking.length} high/critical production vulnerabilit${blocking.length === 1 ? "y" : "ies"} found.`,
);
for (const item of blocking) {
  const via = (item.via ?? [])
    .map((entry) =>
      typeof entry === "string" ? entry : (entry.title ?? entry.name),
    )
    .join("; ");
  console.error(
    `- ${item.name}@${item.range ?? "unknown range"}: ${item.severity}${via ? ` via ${via}` : ""}`,
  );
}
console.error(
  "Release is blocked until upstream production dependencies remediate the PptxGenJS/image-size advisory chain or an approved dependency change removes the high/critical finding.",
);
console.error(
  "Current mitigation limits accepted image inputs to PNG, JPEG, and SVG before export, but it does not make the production audit clean.",
);
process.exit(1);

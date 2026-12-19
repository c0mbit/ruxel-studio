import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const websiteDir = path.resolve(scriptDir, "..");
const repoRoot = path.resolve(websiteDir, "..");
const docsTsPath = path.join(repoRoot, "packages", "shared-types", "src", "docs.ts");
const distDir = path.join(websiteDir, "dist");

function parseDocsRegistry(source) {
  const baseMatch = source.match(/export\s+const\s+DOCS_BASE_URL\s*=\s*"([^"]+)"/);
  if (!baseMatch) {
    throw new Error(`Could not parse DOCS_BASE_URL from ${docsTsPath}`);
  }
  const baseUrl = baseMatch[1];

  const blockMatch = source.match(
    /export\s+const\s+DOCS_URLS\s*=\s*\{([\s\S]*?)\}\s*as\s+const\s*;/,
  );
  if (!blockMatch) {
    throw new Error(`Could not parse DOCS_URLS block from ${docsTsPath}`);
  }

  const entries = [];
  const entryPattern = /([A-Za-z0-9_]+)\s*:\s*(?:`([^`]+)`|"([^"]+)"|'([^']+)')/g;
  let match;
  while ((match = entryPattern.exec(blockMatch[1])) !== null) {
    const key = match[1];
    const rawValue = match[2] ?? match[3] ?? match[4];
    const resolved = rawValue.replace(/\$\{DOCS_BASE_URL\}/g, baseUrl);
    entries.push({ key, url: resolved });
  }

  if (entries.length === 0) {
    throw new Error(`Parsed 0 entries from DOCS_URLS in ${docsTsPath}`);
  }

  return { baseUrl, entries };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectHtmlFiles(dir) {
  const results = [];
  for (const name of readdirSync(dir)) {
    const fullPath = path.join(dir, name);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      results.push(...collectHtmlFiles(fullPath));
    } else if (name.endsWith(".html")) {
      results.push(fullPath);
    }
  }
  return results;
}

function main() {
  if (!existsSync(docsTsPath)) {
    console.error(`Missing docs registry: ${docsTsPath}`);
    process.exit(1);
  }
  if (!existsSync(distDir)) {
    console.error(`Missing build output directory: ${distDir}`);
    process.exit(1);
  }

  const source = readFileSync(docsTsPath, "utf8");
  const { baseUrl, entries } = parseDocsRegistry(source);
  const basePath = new URL(baseUrl).pathname.replace(/\/+$/, "");

  const failures = [];
  let verifiedCount = 0;

  for (const { key, url } of entries) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      failures.push(`[${key}] Invalid URL: ${url}`);
      continue;
    }

    if (parsed.pathname !== basePath && !parsed.pathname.startsWith(`${basePath}/`)) {
      failures.push(`[${key}] URL pathname does not start with ${basePath}: ${url}`);
      continue;
    }

    const relativePath = parsed.pathname.slice(basePath.length).replace(/^\/+|\/+$/g, "");
    const expectedHtml = relativePath
      ? path.join(distDir, ...relativePath.split("/"), "index.html")
      : path.join(distDir, "index.html");

    if (!existsSync(expectedHtml)) {
      failures.push(`[${key}] Missing built HTML file: ${path.relative(websiteDir, expectedHtml)} (${url})`);
      continue;
    }

    if (parsed.hash.length > 1) {
      const fragment = decodeURIComponent(parsed.hash.slice(1));
      const html = readFileSync(expectedHtml, "utf8");
      const idPattern = new RegExp(`\\bid=(?:"${escapeRegExp(fragment)}"|'${escapeRegExp(fragment)}')`);
      if (!idPattern.test(html)) {
        failures.push(
          `[${key}] Missing anchor id="${fragment}" in ${path.relative(websiteDir, expectedHtml)}`,
        );
        continue;
      }
    }

    verifiedCount += 1;
  }

  const pagefindJs = path.join(distDir, "pagefind", "pagefind.js");
  const pagefindUiJs = path.join(distDir, "pagefind", "pagefind-ui.js");
  const hasPagefind = existsSync(pagefindJs) || existsSync(pagefindUiJs);
  if (!hasPagefind) {
    failures.push("Missing Pagefind index script (dist/pagefind/pagefind.js or pagefind-ui.js)");
  }

  const htmlFiles = collectHtmlFiles(distDir);
  const badLinkPattern = /href=["']\/docs\//g;
  for (const filePath of htmlFiles) {
    const html = readFileSync(filePath, "utf8");
    if (badLinkPattern.test(html)) {
      failures.push(
        `Found unprefixed href="/docs/..." link in ${path.relative(websiteDir, filePath)}`,
      );
    }
    badLinkPattern.lastIndex = 0;
  }

  if (failures.length > 0) {
    console.error(`Route verification failed (${verifiedCount}/${entries.length} passed):`);
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    process.exit(1);
  }

  console.log(`${verifiedCount}/${entries.length} routes & anchors verified`);
  console.log(
    `Pagefind verified: ${existsSync(pagefindJs) ? "dist/pagefind/pagefind.js" : "dist/pagefind/pagefind-ui.js"}`,
  );
  console.log(`Scanned ${htmlFiles.length} built HTML files: 0 unprefixed /docs/ links`);
}

main();

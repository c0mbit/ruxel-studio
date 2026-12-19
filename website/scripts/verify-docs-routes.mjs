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

function extractElementIds(html) {
  const ids = new Set();
  const idPattern = /\bid=(?:"([^"]+)"|'([^']+)')/g;
  let match;
  while ((match = idPattern.exec(html)) !== null) {
    ids.add(match[1] ?? match[2]);
  }
  return ids;
}

function resolveDistTarget(basePath, pathname) {
  const rel = pathname.slice(basePath.length).replace(/^\/+|\/+$/g, "");
  if (!rel) {
    const indexPath = path.join(distDir, "index.html");
    return existsSync(indexPath) ? indexPath : null;
  }
  const segments = rel.split("/").map((seg) => decodeURIComponent(seg));
  const dirIndex = path.join(distDir, ...segments, "index.html");
  if (existsSync(dirIndex)) {
    return dirIndex;
  }
  const directFile = path.join(distDir, ...segments);
  if (existsSync(directFile) && statSync(directFile).isFile()) {
    return directFile;
  }
  return null;
}

async function fetchWithRetry(url, timeoutMs = 15000, maxRetries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        redirect: "follow",
        headers: { "User-Agent": "ruxel-studio-docs-verifier/0.7.0" },
      });
      const body = await response.text();
      clearTimeout(timer);
      if (response.status >= 500 && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        continue;
      }
      return { status: response.status, body };
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function verifyLive() {
  if (!existsSync(docsTsPath)) {
    console.error(`Missing docs registry: ${docsTsPath}`);
    process.exit(1);
  }

  const source = readFileSync(docsTsPath, "utf8");
  const { baseUrl, entries } = parseDocsRegistry(source);
  const pageCache = new Map();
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

    const pageUrl = `${parsed.origin}${parsed.pathname}${parsed.search}`;
    if (!pageCache.has(pageUrl)) {
      try {
        const fetched = await fetchWithRetry(pageUrl);
        pageCache.set(pageUrl, {
          status: fetched.status,
          ids: extractElementIds(fetched.body),
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        pageCache.set(pageUrl, { status: 0, ids: new Set(), error: msg });
      }
    }

    const entry = pageCache.get(pageUrl);
    if (entry.status !== 200) {
      failures.push(
        `[${key}] HTTP ${entry.status} for ${url}${entry.error ? ` (${entry.error})` : ""}`,
      );
      continue;
    }

    if (parsed.hash.length > 1) {
      const fragment = decodeURIComponent(parsed.hash.slice(1));
      if (!entry.ids.has(fragment)) {
        failures.push(`[${key}] Missing live anchor id="${fragment}" on ${pageUrl}`);
        continue;
      }
    }

    verifiedCount += 1;
  }

  if (failures.length > 0) {
    console.error(`Live verification failed (${verifiedCount}/${entries.length} passed):`);
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    process.exit(1);
  }

  console.log(
    `Live verification passed: ${verifiedCount}/${entries.length} routes & anchors returned HTTP 200 on ${baseUrl}/ (${pageCache.size} unique pages fetched)`,
  );
}

function verifyLocal() {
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

  const htmlCache = new Map();
  const idsCache = new Map();

  function getHtml(filePath) {
    if (!htmlCache.has(filePath)) {
      htmlCache.set(filePath, readFileSync(filePath, "utf8"));
    }
    return htmlCache.get(filePath);
  }

  function getElementIds(filePath) {
    if (!idsCache.has(filePath)) {
      idsCache.set(filePath, extractElementIds(getHtml(filePath)));
    }
    return idsCache.get(filePath);
  }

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

    const expectedHtml = resolveDistTarget(basePath, parsed.pathname);
    if (!expectedHtml) {
      failures.push(`[${key}] Missing built HTML file for ${url}`);
      continue;
    }

    if (parsed.hash.length > 1) {
      const fragment = decodeURIComponent(parsed.hash.slice(1));
      const ids = getElementIds(expectedHtml);
      if (!ids.has(fragment)) {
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
  const anchorHrefPattern = /<a\b[^>]*\bhref=(?:"([^"]+)"|'([^']+)')/gi;
  let internalLinksChecked = 0;
  let internalAnchorsChecked = 0;
  let unprefixedCount = 0;

  for (const filePath of htmlFiles) {
    const html = getHtml(filePath);
    const relSource = path.relative(websiteDir, filePath);

    if (badLinkPattern.test(html)) {
      unprefixedCount += 1;
      failures.push(`Found unprefixed href="/docs/..." link in ${relSource}`);
    }
    badLinkPattern.lastIndex = 0;

    let match;
    while ((match = anchorHrefPattern.exec(html)) !== null) {
      const rawHref = (match[1] ?? match[2]).trim();
      if (
        !rawHref ||
        rawHref === "#" ||
        rawHref.startsWith("http://") ||
        rawHref.startsWith("https://") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:")
      ) {
        continue;
      }

      if (rawHref.startsWith("#")) {
        const fragment = decodeURIComponent(rawHref.slice(1));
        internalAnchorsChecked += 1;
        if (!getElementIds(filePath).has(fragment)) {
          failures.push(`Broken same-page anchor "#${fragment}" in ${relSource}`);
        }
        continue;
      }

      if (
        rawHref === basePath ||
        rawHref.startsWith(`${basePath}/`) ||
        rawHref.startsWith(`${basePath}#`) ||
        rawHref.startsWith(`${basePath}?`)
      ) {
        const hashIdx = rawHref.indexOf("#");
        const beforeHash = hashIdx >= 0 ? rawHref.slice(0, hashIdx) : rawHref;
        const fragment = hashIdx >= 0 ? rawHref.slice(hashIdx + 1) : "";
        const queryIdx = beforeHash.indexOf("?");
        const pathname = queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash;

        internalLinksChecked += 1;
        const targetPath = resolveDistTarget(basePath, pathname);
        if (!targetPath) {
          failures.push(`Broken internal link "${rawHref}" in ${relSource}`);
          continue;
        }

        if (fragment && targetPath.endsWith(".html")) {
          const decodedFragment = decodeURIComponent(fragment);
          internalAnchorsChecked += 1;
          if (!getElementIds(targetPath).has(decodedFragment)) {
            failures.push(
              `Broken internal anchor "${rawHref}" (missing id="${decodedFragment}") in ${relSource}`,
            );
          }
        }
      }
    }
    anchorHrefPattern.lastIndex = 0;
  }

  if (failures.length > 0) {
    console.error(`Route verification failed (${verifiedCount}/${entries.length} registry passed):`);
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    process.exit(1);
  }

  console.log(`${verifiedCount}/${entries.length} routes & anchors verified`);
  console.log(
    `Crawled ${htmlFiles.length} built HTML files: ${internalLinksChecked} internal links & ${internalAnchorsChecked} internal anchors verified (0 broken, ${unprefixedCount} unprefixed /docs/ links)`,
  );
  console.log(
    `Pagefind verified: ${existsSync(pagefindJs) ? "dist/pagefind/pagefind.js" : "dist/pagefind/pagefind-ui.js"}`,
  );
}

const isLive = process.argv.includes("--live");
if (isLive) {
  await verifyLive();
} else {
  verifyLocal();
}

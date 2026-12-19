import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");

const targets = [
  {
    label: "README.md",
    filePath: path.join(rootDir, "README.md"),
    disallowMarketplaceScrapers: false,
  },
  {
    label: "packages/extension/README.md",
    filePath: path.join(rootDir, "packages", "extension", "README.md"),
    disallowMarketplaceScrapers: true,
  },
];

const disallowedSubstrings = [
  "visual-studio-marketplace",
  "badgen.net",
  "vsmarketplacebadges.dev",
];

const forbiddenSvgPatterns = [
  /retired badge/i,
  /unavailable/i,
  /invalid/i,
  /not found/i,
  /unknown/i,
];

function decodeXmlEntities(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractImageUrls(markdown) {
  const urls = [];
  const pattern = /!\[[^\]]*\]\((https:\/\/[^)\s]+)\)/g;
  let match;
  while ((match = pattern.exec(markdown)) !== null) {
    urls.push(match[1]);
  }
  return urls;
}

function extractRenderedText(svg) {
  const titleMatch = svg.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    const titleText = decodeXmlEntities(titleMatch[1].replace(/\s+/g, " ").trim());
    if (titleText.length > 0) {
      return titleText;
    }
  }

  const parts = [];
  const seen = new Set();
  const textPattern = /<text\b[^>]*>([\s\S]*?)<\/text>/gi;
  let match;
  while ((match = textPattern.exec(svg)) !== null) {
    const raw = match[1].replace(/<[^>]+>/g, "");
    const cleaned = decodeXmlEntities(raw.replace(/\s+/g, " ").trim());
    if (cleaned.length > 0 && !seen.has(cleaned)) {
      seen.add(cleaned);
      parts.push(cleaned);
    }
  }
  if (parts.length > 0) {
    return parts.join(" | ");
  }

  const stripped = decodeXmlEntities(svg.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
  return stripped.length > 120 ? `${stripped.slice(0, 120)}...` : stripped;
}

async function fetchBadge(url, timeoutMs = 15000, maxRetries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "User-Agent": "ruxel-studio-badge-verifier/0.7.1",
        },
      });
      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      const body = await response.text();
      clearTimeout(timer);
      if (response.status >= 500 && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        continue;
      }
      return {
        status: response.status,
        contentType,
        body,
      };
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

async function main() {
  const failures = [];
  const cache = new Map();
  let totalChecked = 0;

  for (const target of targets) {
    const markdown = readFileSync(target.filePath, "utf8");
    const urls = extractImageUrls(markdown);

    if (urls.length === 0) {
      failures.push(`[FAIL] ${target.label} | No Markdown HTTPS image URLs found.`);
      continue;
    }

    if (target.disallowMarketplaceScrapers) {
      const lowerContent = markdown.toLowerCase();
      for (const forbidden of disallowedSubstrings) {
        if (lowerContent.includes(forbidden)) {
          failures.push(
            `[FAIL] ${target.label} | Disallowed Marketplace scraper reference found: ${forbidden}`,
          );
        }
      }
    }

    for (const url of urls) {
      totalChecked += 1;

      if (target.disallowMarketplaceScrapers) {
        const lowerUrl = url.toLowerCase();
        const hit = disallowedSubstrings.find((item) => lowerUrl.includes(item));
        if (hit) {
          failures.push(`[FAIL] ${target.label} | Disallowed URL (${hit}): ${url}`);
          continue;
        }
      }

      let result;
      try {
        if (!cache.has(url)) {
          cache.set(url, await fetchBadge(url));
        }
        result = cache.get(url);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`[FAIL] ${target.label} | Fetch error | ${url} | ${message}`);
        continue;
      }

      if (result.status !== 200) {
        failures.push(`[FAIL] ${target.label} | HTTP ${result.status} | ${url}`);
        continue;
      }

      const isImage =
        result.contentType.includes("image/svg+xml") || result.contentType.includes("image/");
      if (!isImage) {
        failures.push(
          `[FAIL] ${target.label} | Unexpected content-type "${result.contentType}" | ${url}`,
        );
        continue;
      }

      const isSvg = result.contentType.includes("svg") || /<svg\b/i.test(result.body);
      if (isSvg) {
        const matchedForbidden = forbiddenSvgPatterns.find((pattern) => pattern.test(result.body));
        if (matchedForbidden) {
          const snippet = extractRenderedText(result.body);
          failures.push(
            `[FAIL] ${target.label} | Forbidden SVG text (${matchedForbidden}) | ${url} | ${snippet}`,
          );
          continue;
        }
        const renderedText = extractRenderedText(result.body);
        console.log(`[OK] ${target.label} | HTTP ${result.status} | ${url} | ${renderedText}`);
      } else {
        console.log(`[OK] ${target.label} | HTTP ${result.status} | ${url} | ${result.contentType}`);
      }
    }
  }

  if (failures.length > 0) {
    for (const line of failures) {
      console.error(line);
    }
    console.error(`Badge verification failed with ${failures.length} error(s).`);
    process.exit(1);
  }

  console.log(`Badge verification passed (${totalChecked} badge checks, ${cache.size} unique URLs).`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[FAIL] Unhandled verifier error: ${message}`);
  process.exit(1);
});

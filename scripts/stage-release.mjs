import * as child_process from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);
const rootDir = path.resolve(dirname, "..");
const extensionDir = path.join(rootDir, "packages", "extension");
const webviewDir = path.join(rootDir, "packages", "webview");
const sharedTypesDir = path.join(rootDir, "packages", "shared-types");
const extensionBinDir = path.join(extensionDir, "bin");

function parseTargetArg(argv) {
    const targetEq = argv.find((arg) => arg.startsWith("--target="));
    if (targetEq) {
        return targetEq.slice("--target=".length).trim() || null;
    }
    const targetIdx = argv.indexOf("--target");
    if (targetIdx !== -1 && argv[targetIdx + 1]) {
        return argv[targetIdx + 1].trim() || null;
    }
    return null;
}

const rawArgs = process.argv.slice(2);
const targetPlatformArch = parseTargetArg(rawArgs);
const isLocal = rawArgs.includes("--local");
const noBuild = rawArgs.includes("--no-build");

function getLatestRustSourceMtimeMs(baseDir) {
    let latest = 0;
    const checkFile = (filePath) => {
        if (!fs.existsSync(filePath)) {
            return;
        }
        const stat = fs.statSync(filePath);
        if (stat.mtimeMs > latest) {
            latest = stat.mtimeMs;
        }
    };
    const walkDir = (dir) => {
        if (!fs.existsSync(dir)) {
            return;
        }
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.name === "target" || entry.name === "node_modules" || entry.name === ".git") {
                continue;
            }
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walkDir(fullPath);
            } else if (entry.name.endsWith(".rs") || entry.name === "Cargo.toml") {
                checkFile(fullPath);
            }
        }
    };
    checkFile(path.join(baseDir, "Cargo.toml"));
    checkFile(path.join(baseDir, "Cargo.lock"));
    walkDir(path.join(baseDir, "crates"));
    return latest;
}

function checkReleaseBinariesFreshness(releaseDir, binNames, latestSourceMtimeMs) {
    const missing = [];
    const stale = [];
    for (const binName of binNames) {
        const binPath = path.join(releaseDir, binName);
        if (!fs.existsSync(binPath)) {
            missing.push(binName);
            continue;
        }
        const stat = fs.statSync(binPath);
        if (stat.mtimeMs < latestSourceMtimeMs) {
            stale.push(binName);
        }
    }
    return {
        fresh: missing.length === 0 && stale.length === 0,
        missing,
        stale,
    };
}

function runCommand(command, args, cwd) {
    const cmdLine = `${command} ${args.join(" ")}`;
    const result = child_process.spawnSync(cmdLine, {
        cwd,
        stdio: "inherit",
        shell: true,
    });
    if (result.status !== 0) {
        throw new Error(`Command failed: ${cmdLine} (exit code: ${result.status})`);
    }
}

function copyDirectoryRecursive(source, target) {
    if (!fs.existsSync(source)) {
        return;
    }
    fs.mkdirSync(target, { recursive: true });
    const entries = fs.readdirSync(source, { withFileTypes: true });
    for (const entry of entries) {
        const srcPath = path.join(source, entry.name);
        const dstPath = path.join(target, entry.name);
        if (entry.isDirectory()) {
            copyDirectoryRecursive(srcPath, dstPath);
        } else {
            fs.copyFileSync(srcPath, dstPath);
        }
    }
}

function cleanStaleVsixArtifacts(dirs) {
    for (const dir of dirs) {
        if (!fs.existsSync(dir)) {
            continue;
        }
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.isFile() && entry.name.endsWith(".vsix")) {
                const fullPath = path.join(dir, entry.name);
                fs.unlinkSync(fullPath);
                console.log(`Removed stale VSIX artifact: ${fullPath}`);
            }
        }
    }
}

const PLATFORM_ARCH_TO_RUST_TARGET = {
    "win32-x64": "x86_64-pc-windows-msvc",
    "linux-x64": "x86_64-unknown-linux-gnu",
    "darwin-arm64": "aarch64-apple-darwin",
    "darwin-x64": "x86_64-apple-darwin",
};

function getHostPlatformArchKey() {
    const platform = process.platform;
    const arch = process.arch === "ia32" ? "x86" : process.arch;
    return `${platform}-${arch}`;
}

function getBinaryNamesForTarget(targetKey) {
    const isWin = targetKey.startsWith("win32-");
    return isWin
        ? ["rux-daemon.exe", "rux-sync-server.exe"]
        : ["rux-daemon", "rux-sync-server"];
}

function copyTargetBinaries(sourceDir, targetDir, binNames) {
    if (!fs.existsSync(sourceDir)) {
        return 0;
    }
    fs.mkdirSync(targetDir, { recursive: true });
    let copied = 0;
    for (const binName of binNames) {
        const srcBin = path.join(sourceDir, binName);
        if (fs.existsSync(srcBin)) {
            fs.copyFileSync(srcBin, path.join(targetDir, binName));
            copied += 1;
        }
    }
    return copied;
}

function enforceExecutablePermissions(dir) {
    if (process.platform === "win32" || !fs.existsSync(dir)) {
        return;
    }
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            enforceExecutablePermissions(fullPath);
        } else if (!entry.name.endsWith(".exe")) {
            try {
                fs.chmodSync(fullPath, 0o755);
            } catch (err) {
                console.warn(`Warning: failed to set executable mode on ${fullPath}: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
    }
}

console.log("=== Ruxel Studio: Staging Production Extension ===");

cleanStaleVsixArtifacts([rootDir, extensionDir]);

console.log("Compiling @ruxel/shared-types...");
runCommand("npm", ["run", "build"], sharedTypesDir);

console.log("Compiling @ruxel/webview...");
runCommand("npm", ["run", "build"], webviewDir);

console.log("Compiling @ruxel/extension...");
runCommand("npm", ["run", "build"], extensionDir);

const webviewDist = path.join(webviewDir, "dist");
const stagedWebviewDist = path.join(extensionDir, "webview-dist");
const stagedWebviewLegacy = path.join(extensionDir, "dist", "webview");
if (fs.existsSync(webviewDist)) {
    console.log(`Copying webview dist to ${stagedWebviewDist}...`);
    copyDirectoryRecursive(webviewDist, stagedWebviewDist);
    copyDirectoryRecursive(webviewDist, stagedWebviewLegacy);
}

const licenseFiles = ["LICENSE-MIT", "LICENSE-APACHE", "LICENSE.md"];
for (const license of licenseFiles) {
    const src = path.join(rootDir, license);
    if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(extensionDir, license));
    }
}

if (targetPlatformArch) {
    fs.rmSync(extensionBinDir, { recursive: true, force: true });
}
fs.mkdirSync(extensionBinDir, { recursive: true });

const artifactsDir = path.join(rootDir, "artifacts");
if (targetPlatformArch) {
    const targetArtifactDir = path.join(artifactsDir, `bin-${targetPlatformArch}`);
    const targetBinDir = path.join(extensionBinDir, targetPlatformArch);
    const binNames = getBinaryNamesForTarget(targetPlatformArch);
    const rustTriple = PLATFORM_ARCH_TO_RUST_TARGET[targetPlatformArch];
    const tripleReleaseDir = rustTriple ? path.join(rootDir, "target", rustTriple, "release") : null;
    const hostReleaseDir = path.join(rootDir, "target", "release");

    if (fs.existsSync(targetArtifactDir)) {
        console.log(`Staging target binary artifact for ${targetPlatformArch}...`);
        copyDirectoryRecursive(targetArtifactDir, targetBinDir);
    } else if (tripleReleaseDir && copyTargetBinaries(tripleReleaseDir, targetBinDir, binNames) > 0) {
        console.log(`Staged binaries from target/${rustTriple}/release for ${targetPlatformArch}.`);
    } else if (targetPlatformArch === getHostPlatformArchKey()) {
        copyTargetBinaries(hostReleaseDir, targetBinDir, binNames);
    }
} else {
    if (fs.existsSync(artifactsDir)) {
        console.log("Importing CI matrix binary artifacts...");
        const artifactFolders = fs.readdirSync(artifactsDir, { withFileTypes: true });
        for (const folder of artifactFolders) {
            if (folder.isDirectory()) {
                const folderName = folder.name.replace(/^bin-/, "");
                const srcFolder = path.join(artifactsDir, folder.name);
                const dstFolder = path.join(extensionBinDir, folderName);
                copyDirectoryRecursive(srcFolder, dstFolder);
            }
        }
    }

    const targetRelease = path.join(rootDir, "target", "release");
    const hostKey = getHostPlatformArchKey();
    const hostBinNames = getBinaryNamesForTarget(hostKey);
    const shouldCheckHostFreshness = isLocal || !fs.existsSync(artifactsDir);

    if (shouldCheckHostFreshness) {
        const latestSourceMtimeMs = getLatestRustSourceMtimeMs(rootDir);
        const freshness = checkReleaseBinariesFreshness(
            targetRelease,
            hostBinNames,
            latestSourceMtimeMs
        );
        if (!freshness.fresh) {
            const reasons = [];
            if (freshness.missing.length > 0) {
                reasons.push(`missing: ${freshness.missing.join(", ")}`);
            }
            if (freshness.stale.length > 0) {
                reasons.push(`stale: ${freshness.stale.join(", ")}`);
            }
            const summary = reasons.join("; ");
            if (noBuild) {
                throw new Error(
                    `Release binaries in ${targetRelease} are not fresh (${summary}). Run: cargo build --release -p rux-daemon -p rux-sync-server`
                );
            }
            console.log(`Rebuilding release binaries (${summary})...`);
            runCommand("cargo", ["build", "--release", "-p", "rux-daemon", "-p", "rux-sync-server"], rootDir);
        }
    }

    if (fs.existsSync(targetRelease)) {
        const hostBinDir = path.join(extensionBinDir, hostKey);
        fs.mkdirSync(hostBinDir, { recursive: true });

        for (const binName of hostBinNames) {
            const srcBin = path.join(targetRelease, binName);
            if (fs.existsSync(srcBin)) {
                const targetArchPath = path.join(hostBinDir, binName);
                fs.copyFileSync(srcBin, targetArchPath);
                console.log(`Staged binary: ${targetArchPath}`);
            }
            const staleFlatPath = path.join(extensionBinDir, binName);
            if (fs.existsSync(staleFlatPath)) {
                fs.unlinkSync(staleFlatPath);
            }
        }
    }
}

enforceExecutablePermissions(extensionBinDir);

const requiredChecks = [
    path.join(extensionDir, "package.json"),
    path.join(extensionDir, "README.md"),
    path.join(extensionDir, "dist", "extension.js"),
    path.join(extensionDir, "webview-dist", "index.html"),
    path.join(extensionDir, "dist", "webview", "index.html"),
    path.join(extensionDir, "assets", "icon.png"),
];

if (targetPlatformArch) {
    for (const binName of getBinaryNamesForTarget(targetPlatformArch)) {
        requiredChecks.push(path.join(extensionBinDir, targetPlatformArch, binName));
    }
} else if (isLocal || !fs.existsSync(artifactsDir)) {
    const hostKey = getHostPlatformArchKey();
    for (const binName of getBinaryNamesForTarget(hostKey)) {
        requiredChecks.push(path.join(extensionBinDir, hostKey, binName));
    }
}

for (const check of requiredChecks) {
    if (!fs.existsSync(check)) {
        throw new Error(`Release staging failed: missing required file ${check}`);
    }
}

console.log("=== Extension staging completed successfully ===");

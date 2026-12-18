import * as fs from "fs";
import * as path from "path";
import { isPathContainedInRoots } from "./AssetResolver";

export interface ThemeWriteResult {
    readonly success: boolean;
    readonly filePath?: string;
    readonly error?: string;
}

export async function writeThemeFileValidated(
    targetDir: string,
    allowedRoots: readonly string[],
    filename: string,
    content: string,
    writeFileFn: (filePath: string, data: string) => Promise<void> = async (
        filePath,
        data
    ) => {
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        await fs.promises.writeFile(filePath, data, "utf-8");
    }
): Promise<ThemeWriteResult> {
    if (!targetDir || !isPathContainedInRoots(targetDir, allowedRoots)) {
        return {
            success: false,
            error: `Theme export path outside authorized workspace root: ${targetDir}`,
        };
    }

    const safeFilename = path.basename(filename || "theme.rs");
    if (!safeFilename || safeFilename === "." || safeFilename === "..") {
        return {
            success: false,
            error: `Invalid theme filename: ${filename}`,
        };
    }

    const resolvedTarget = path.resolve(targetDir, safeFilename);
    if (!isPathContainedInRoots(resolvedTarget, allowedRoots)) {
        return {
            success: false,
            error: `Resolved theme file path outside authorized workspace root: ${resolvedTarget}`,
        };
    }

    await writeFileFn(resolvedTarget, content);
    return {
        success: true,
        filePath: resolvedTarget,
    };
}

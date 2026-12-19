export const CANVAS_TOOLBAR_BREAKPOINTS = {
    wideMin: 1080,
    mediumMin: 760,
} as const;

export type CanvasToolbarTier = "wide" | "medium" | "narrow";

export function getCanvasToolbarTier(widthPx: number): CanvasToolbarTier {
    if (widthPx >= CANVAS_TOOLBAR_BREAKPOINTS.wideMin) {
        return "wide";
    }
    if (widthPx >= CANVAS_TOOLBAR_BREAKPOINTS.mediumMin) {
        return "medium";
    }
    return "narrow";
}

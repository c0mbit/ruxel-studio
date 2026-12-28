export const Z_INDEX_CANVAS_CONTENT = 10;
export const Z_INDEX_CANVAS_OVERLAY = 20;
export const Z_INDEX_PIN_MARKERS = 30;
export const Z_INDEX_PIN_POPOVER = 35;
export const Z_INDEX_TOOLBAR = 40;
export const Z_INDEX_TOOLBAR_MENU = 45;
export const Z_INDEX_MODAL = 50;

export const CANVAS_OVERLAY_POINTER_EVENTS = "none" as const;

export interface PopoverAnchorRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface ComputeClampedPopoverPositionParams {
    readonly anchorRect: PopoverAnchorRect | null;
    readonly viewportWidth: number;
    readonly viewportHeight: number;
    readonly popoverWidth: number;
    readonly popoverHeight: number;
    readonly margin?: number;
}

export function computeClampedPopoverPosition(
    params: ComputeClampedPopoverPositionParams
): { readonly left: number; readonly top: number } {
    const {
        anchorRect,
        viewportWidth,
        viewportHeight,
        popoverWidth,
        popoverHeight,
        margin = 10,
    } = params;

    const maxLeft = Math.max(margin, viewportWidth - popoverWidth - margin);
    const maxTop = Math.max(margin, viewportHeight - popoverHeight - margin);

    if (!anchorRect) {
        return {
            left: Math.min(Math.max(margin, Math.round(margin)), Math.round(maxLeft)),
            top: Math.min(Math.max(margin, Math.round(margin)), Math.round(maxTop)),
        };
    }

    const gap = 8;
    const fitsRight = anchorRect.x + anchorRect.width + gap + popoverWidth <= viewportWidth - margin;
    const fitsBelow = anchorRect.y + anchorRect.height + gap + popoverHeight <= viewportHeight - margin;

    let preferredLeft: number;
    let preferredTop: number;

    if (fitsRight) {
        preferredLeft = anchorRect.x + anchorRect.width + gap;
        preferredTop = anchorRect.y;
    } else if (fitsBelow) {
        preferredLeft = anchorRect.x;
        preferredTop = anchorRect.y + anchorRect.height + gap;
    } else if (anchorRect.x - gap - popoverWidth >= margin) {
        preferredLeft = anchorRect.x - gap - popoverWidth;
        preferredTop = anchorRect.y;
    } else {
        preferredLeft = anchorRect.x;
        preferredTop = anchorRect.y - gap - popoverHeight;
    }

    const left = Math.min(Math.max(margin, preferredLeft), maxLeft);
    const top = Math.min(Math.max(margin, preferredTop), maxTop);

    return {
        left: Math.round(left),
        top: Math.round(top),
    };
}

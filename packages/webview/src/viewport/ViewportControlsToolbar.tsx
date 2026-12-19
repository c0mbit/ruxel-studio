import { FC, useCallback, useMemo } from "react";
import {
    useViewportStore,
    calculateEffectiveDimensions,
    type DevicePreset,
    DEVICE_PRESETS,
} from "../state/viewportStore";

interface ViewportControlsToolbarProps {
    readonly className?: string;
    readonly onPresetSelected?: (preset: DevicePreset) => void;
}

export const ViewportControlsToolbar: FC<ViewportControlsToolbarProps> = ({
    className = "",
    onPresetSelected,
}) => {
    const deviceMode = useViewportStore((state) => state.deviceMode);
    const orientation = useViewportStore((state) => state.orientation);
    const customDimensions = useViewportStore((state) => state.customDimensions);
    const autoFitScale = useViewportStore((state) => state.autoFitScale);
    const previewScale = useViewportStore((state) => state.previewScale);

    const setDeviceMode = useViewportStore((state) => state.setDeviceMode);
    const toggleOrientation = useViewportStore((state) => state.toggleOrientation);
    const setCustomWidth = useViewportStore((state) => state.setCustomWidth);
    const setCustomHeight = useViewportStore((state) => state.setCustomHeight);
    const setAutoFitScale = useViewportStore((state) => state.setAutoFitScale);
    const resetToDefaultResolution = useViewportStore(
        (state) => state.resetToDefaultResolution
    );

    const effective = useMemo(
        () => calculateEffectiveDimensions(deviceMode, orientation, customDimensions),
        [deviceMode, orientation, customDimensions]
    );

    const handleSelectPreset = useCallback(
        (preset: DevicePreset) => {
            setDeviceMode(preset);
            onPresetSelected?.(preset);
        },
        [setDeviceMode, onPresetSelected]
    );

    const handleWidthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = parseInt(e.target.value, 10);
        if (!isNaN(val) && val > 0) {
            setCustomWidth(val);
        }
    };

    const handleHeightChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = parseInt(e.target.value, 10);
        if (!isNaN(val) && val > 0) {
            setCustomHeight(val);
        }
    };

    return (
        <div
            data-testid="viewport-controls-toolbar"
            role="toolbar"
            aria-label="Viewport preview presets"
            className={`rux-tb-row bg-zinc-900 border-b border-zinc-800 shrink-0 text-xs select-none z-20 ${className}`}
        >
            <div className="rux-tb-group" role="group" aria-label="Device presets">
                <span className="rux-tb-prefix text-[11px] font-semibold text-zinc-400 mr-1 uppercase tracking-wider flex items-center gap-1 whitespace-nowrap shrink-0">
                    <span aria-hidden="true">📱</span>
                    <span>Preview:</span>
                </span>

                <button
                    type="button"
                    data-testid="viewport-mode-mobile"
                    aria-pressed={deviceMode === "mobile"}
                    aria-label="Mobile viewport preset (375 by 812)"
                    onClick={() => handleSelectPreset("mobile")}
                    className={`rux-tb-btn px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border transition-colors ${
                        deviceMode === "mobile"
                            ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                            : "bg-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-700/80 border-zinc-700/60"
                    }`}
                    title="Mobile Viewport (375×812 iPhone Standard)"
                >
                    <svg
                        className="w-3.5 h-3.5 shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                    >
                        <rect x="7" y="2" width="10" height="20" rx="2" />
                        <circle cx="12" cy="18" r="1" />
                    </svg>
                    <span>Mobile</span>
                    <span className="rux-tb-dims text-[10px] opacity-75 font-mono">
                        ({DEVICE_PRESETS.mobile.width}&times;{DEVICE_PRESETS.mobile.height})
                    </span>
                </button>

                <button
                    type="button"
                    data-testid="viewport-mode-tablet"
                    aria-pressed={deviceMode === "tablet"}
                    aria-label="Tablet viewport preset (768 by 1024)"
                    onClick={() => handleSelectPreset("tablet")}
                    className={`rux-tb-btn px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border transition-colors ${
                        deviceMode === "tablet"
                            ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                            : "bg-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-700/80 border-zinc-700/60"
                    }`}
                    title="Tablet Viewport (768×1024 iPad Standard)"
                >
                    <svg
                        className="w-3.5 h-3.5 shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                    >
                        <rect x="4" y="3" width="16" height="18" rx="2" />
                        <circle cx="12" cy="18" r="1" />
                    </svg>
                    <span>Tablet</span>
                    <span className="rux-tb-dims text-[10px] opacity-75 font-mono">
                        ({DEVICE_PRESETS.tablet.width}&times;{DEVICE_PRESETS.tablet.height})
                    </span>
                </button>

                <button
                    type="button"
                    data-testid="viewport-mode-desktop"
                    aria-pressed={deviceMode === "desktop"}
                    aria-label="Desktop viewport preset (1440 by 900)"
                    onClick={() => handleSelectPreset("desktop")}
                    className={`rux-tb-btn px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border transition-colors ${
                        deviceMode === "desktop"
                            ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                            : "bg-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-700/80 border-zinc-700/60"
                    }`}
                    title="Desktop Viewport (1440×900 HD Display)"
                >
                    <svg
                        className="w-3.5 h-3.5 shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                    >
                        <rect x="2" y="3" width="20" height="14" rx="2" />
                        <line x1="8" y1="21" x2="16" y2="21" />
                        <line x1="12" y1="17" x2="12" y2="21" />
                    </svg>
                    <span>Desktop</span>
                    <span className="rux-tb-dims text-[10px] opacity-75 font-mono">
                        ({DEVICE_PRESETS.desktop.width}&times;{DEVICE_PRESETS.desktop.height})
                    </span>
                </button>

                <button
                    type="button"
                    data-testid="viewport-mode-responsive"
                    aria-pressed={deviceMode === "responsive"}
                    aria-label="Responsive custom viewport"
                    onClick={() => handleSelectPreset("responsive")}
                    className={`rux-tb-btn px-2 py-1 rounded text-xs font-medium flex items-center gap-1 border transition-colors ${
                        deviceMode === "responsive"
                            ? "bg-blue-600 text-white border-blue-400 shadow-sm"
                            : "bg-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-700/80 border-zinc-700/60"
                    }`}
                    title="Responsive / Custom Fluid Viewport (Draggable Handles)"
                >
                    <svg
                        className="w-3.5 h-3.5 shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M8 7h8m-8 5h8m-8 5h8M4 5h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V7a2 2 0 012-2z"
                        />
                    </svg>
                    <span className="rux-tb-label-full">Responsive / Custom</span>
                    <span className="rux-tb-label-short">Custom</span>
                </button>
            </div>

            <div className="rux-tb-group" role="group" aria-label="Viewport dimensions">
                <div className="rux-tb-btn flex items-center bg-zinc-950/80 border border-zinc-800 rounded px-1.5 py-0.5 gap-1 font-mono text-[11px] text-zinc-300">
                    {deviceMode === "responsive" ? (
                        <div className="flex items-center gap-1">
                            <span className="text-zinc-500">W:</span>
                            <input
                                type="number"
                                data-testid="custom-width-input"
                                aria-label="Custom viewport width in pixels"
                                title="Custom preview width (px)"
                                value={customDimensions.width}
                                onChange={handleWidthChange}
                                className="w-16 bg-zinc-900 border border-zinc-700/80 rounded px-1.5 text-center text-zinc-200 focus:outline-none focus:border-blue-500 font-mono text-xs tabular-nums shrink-0"
                                min={280}
                                max={3840}
                            />
                            <span className="text-zinc-500">&times;</span>
                            <span className="text-zinc-500">H:</span>
                            <input
                                type="number"
                                data-testid="custom-height-input"
                                aria-label="Custom viewport height in pixels"
                                title="Custom preview height (px)"
                                value={customDimensions.height}
                                onChange={handleHeightChange}
                                className="w-16 bg-zinc-900 border border-zinc-700/80 rounded px-1.5 text-center text-zinc-200 focus:outline-none focus:border-blue-500 font-mono text-xs tabular-nums shrink-0"
                                min={200}
                                max={2560}
                            />
                            <span className="rux-tb-dims text-zinc-500">px</span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-1">
                            <span className="rux-tb-dims text-zinc-400 font-sans font-medium capitalize">
                                {deviceMode}
                            </span>
                            <span className="text-blue-400 font-bold">
                                {effective.width}&times;{effective.height}
                            </span>
                        </div>
                    )}
                </div>

                {deviceMode !== "responsive" && (
                    <button
                        type="button"
                        data-testid="toggle-orientation"
                        aria-label={`Toggle orientation (currently ${orientation})`}
                        onClick={toggleOrientation}
                        className="rux-tb-btn px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs border border-zinc-700/60 transition-colors flex items-center gap-1"
                        title={`Toggle Orientation (Currently ${orientation})`}
                    >
                        <svg
                            className="w-3.5 h-3.5 shrink-0"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                            aria-hidden="true"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                            />
                        </svg>
                        <span className="capitalize">{orientation}</span>
                    </button>
                )}
            </div>

            <div className="rux-tb-group" role="group" aria-label="Scaling controls">
                <button
                    type="button"
                    data-testid="toggle-auto-fit"
                    aria-pressed={autoFitScale}
                    aria-label="Toggle auto-fit preview scaling"
                    onClick={() => setAutoFitScale(!autoFitScale)}
                    className={`rux-tb-btn px-2 py-0.5 rounded text-xs border transition-colors flex items-center gap-1 ${
                        autoFitScale
                            ? "bg-indigo-600/20 border-indigo-500/50 text-indigo-300 font-medium"
                            : "bg-zinc-800/80 border-zinc-700/60 text-zinc-400"
                    }`}
                    title="Scale preview proportionally to fit webview physical bounds"
                >
                    <span aria-hidden="true">🔍</span>
                    <span>Auto-Fit: {autoFitScale ? "ON" : "OFF"}</span>
                </button>

                {previewScale < 0.999 && (
                    <span
                        data-testid="preview-scale-badge"
                        className="rux-tb-btn px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-amber-400 font-mono text-[10px] inline-flex items-center"
                        title={`Proportional scale applied (${Math.round(previewScale * 100)}%) to fit VS Code panel bounds`}
                    >
                        <span className="rux-tb-label-full">Scaled:&nbsp;</span>
                        <span>{Math.round(previewScale * 100)}%</span>
                    </span>
                )}

                {deviceMode === "responsive" && (
                    <button
                        type="button"
                        data-testid="reset-resolution"
                        aria-label="Reset custom viewport to 1200 by 800"
                        onClick={() => resetToDefaultResolution(1200, 800)}
                        className="rux-tb-btn px-2 py-0.5 rounded bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-zinc-100 text-xs border border-zinc-700/60 transition-colors"
                        title="Reset custom viewport to standard dimensions (1200×800)"
                    >
                        Reset
                    </button>
                )}
            </div>
        </div>
    );
};

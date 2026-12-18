import type {
    BorderRadii,
    ColorPalette,
    SpacingScale,
    ThemeConfig,
    TypeScale,
    TypeStyle,
} from "@ruxel/shared-types";

export function resolveActiveScheme(theme?: ThemeConfig | null): "light" | "dark" {
    if (!theme) {
        return "dark";
    }
    return theme.active_scheme === "light" ? "light" : "dark";
}

export function resolveActivePalette(theme?: ThemeConfig | null): ColorPalette | null {
    if (!theme?.color_palettes) {
        return null;
    }
    const scheme = resolveActiveScheme(theme);
    return theme.color_palettes[scheme] ?? theme.color_palettes.dark ?? theme.color_palettes.light ?? null;
}

const COLOR_TOKEN_ALIASES: Readonly<Record<string, keyof ColorPalette>> = {
    text: "on_background",
    text_muted: "on_surface_variant",
    muted: "on_surface_variant",
    border: "outline",
    accent: "tertiary",
    on_accent: "on_tertiary",
};

export const THEME_COLOR_BINDING_OPTIONS: readonly { readonly token: string; readonly label: string }[] = [
    { token: "theme:primary", label: "Primary" },
    { token: "theme:on_primary", label: "On Primary" },
    { token: "theme:secondary", label: "Secondary" },
    { token: "theme:on_secondary", label: "On Secondary" },
    { token: "theme:tertiary", label: "Accent (Tertiary)" },
    { token: "theme:background", label: "Background" },
    { token: "theme:on_background", label: "Text (On Background)" },
    { token: "theme:text_muted", label: "Muted Text" },
    { token: "theme:surface", label: "Surface" },
    { token: "theme:on_surface", label: "On Surface" },
    { token: "theme:surface_variant", label: "Surface Variant" },
    { token: "theme:border", label: "Border (Outline)" },
    { token: "theme:error", label: "Error" },
    { token: "theme:on_error", label: "On Error" },
];

export function resolveColorToken(
    value?: string,
    theme?: ThemeConfig | null
): string | undefined {
    if (!value) {
        return undefined;
    }
    if (value.startsWith("#") || value.startsWith("rgb") || value.startsWith("hsl") || value === "transparent") {
        return value;
    }

    const stripped = value.startsWith("theme:")
        ? value.slice("theme:".length)
        : value.startsWith("theme.")
        ? value.slice("theme.".length)
        : value;

    const canonicalKey = (COLOR_TOKEN_ALIASES[stripped] ?? stripped) as keyof ColorPalette;

    if (theme?.color_palettes) {
        const scheme = resolveActiveScheme(theme);
        const palette = theme.color_palettes[scheme];
        if (palette && canonicalKey in palette) {
            return palette[canonicalKey];
        }
        const altPalette = scheme === "dark" ? theme.color_palettes.light : theme.color_palettes.dark;
        if (altPalette && canonicalKey in altPalette) {
            return altPalette[canonicalKey];
        }
    }

    return value;
}

export function resolveSpacingToken(
    tokenKey?: string,
    theme?: ThemeConfig | null
): number | undefined {
    if (!tokenKey || !theme?.spacing) {
        return undefined;
    }
    const clean = tokenKey.replace(/^theme[:.]spacing[:.]?/, "").replace(/^theme[:.]/, "") as keyof SpacingScale;
    const val = theme.spacing[clean];
    return typeof val === "number" ? val : undefined;
}

export function resolveRadiusToken(
    tokenKey?: string,
    theme?: ThemeConfig | null
): number | undefined {
    if (!tokenKey || !theme?.border_radii) {
        return undefined;
    }
    const clean = tokenKey.replace(/^theme[:.]radii[:.]?/, "").replace(/^theme[:.]/, "") as keyof BorderRadii;
    const val = theme.border_radii[clean];
    return typeof val === "number" ? val : undefined;
}

export function resolveTypographyToken(
    tokenKey?: string,
    theme?: ThemeConfig | null
): TypeStyle | undefined {
    if (!tokenKey || !theme?.typography) {
        return undefined;
    }
    const clean = tokenKey.replace(/^theme[:.]typography[:.]?/, "").replace(/^theme[:.]/, "") as keyof TypeScale;
    return theme.typography[clean];
}

export function resolveShadowTokenCss(
    shadowRef?: string,
    theme?: ThemeConfig | null
): string | undefined {
    if (!shadowRef || !theme?.shadows?.length) {
        return undefined;
    }
    const match = theme.shadows.find((s) => s.name === shadowRef);
    if (!match) {
        return undefined;
    }
    return `${match.offset_x}px ${match.offset_y}px ${match.blur_radius}px ${match.spread_radius}px ${match.color}`;
}

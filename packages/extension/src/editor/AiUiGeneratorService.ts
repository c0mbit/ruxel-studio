import {
    type RuxDocument,
    type TargetFramework,
    type WidgetNode,
    type WidgetType,
    createDefaultStarterDocument,
    parseRuxDocument,
} from "@ruxel/shared-types";

export type AiProvider = "local" | "openai" | "anthropic" | "gemini";

export interface AiGeneratorConfig {
    readonly provider: AiProvider;
    readonly endpoint: string;
    readonly model: string;
}

export interface AiSecretStore {
    get(key: string): Promise<string | undefined> | Thenable<string | undefined>;
}

export interface AiGenerationRequest {
    readonly requestId: string;
    readonly prompt: string;
    readonly mode: "replace" | "insert";
    readonly targetParentId?: string;
    readonly targetFramework?: TargetFramework;
}

export interface AiGenerationResponse {
    readonly requestId: string;
    readonly success: boolean;
    readonly mode: "replace" | "insert";
    readonly targetParentId?: string;
    readonly document?: RuxDocument;
    readonly widgetNode?: WidgetNode;
    readonly provider?: AiProvider;
    readonly model?: string;
    readonly error?: string;
}

export interface FetchResponseLike {
    readonly ok: boolean;
    readonly status: number;
    readonly statusText?: string;
    json(): Promise<unknown>;
    text(): Promise<string>;
}

export type FetchLike = (
    url: string,
    init?: {
        readonly method?: string;
        readonly headers?: Record<string, string>;
        readonly body?: string;
        readonly signal?: AbortSignal;
    }
) => Promise<FetchResponseLike>;

const VALID_WIDGET_TYPES: ReadonlySet<string> = new Set<WidgetType>([
    "v_box",
    "h_box",
    "anchor_pane",
    "border_pane",
    "grid",
    "scroll_pane",
    "split_pane",
    "tab_pane",
    "accordion",
    "button",
    "label",
    "text_input",
    "checkbox",
    "radio_button",
    "slider",
    "progress_bar",
    "combo_box",
    "table_view",
    "data_grid",
    "tree_view",
    "menu_bar",
    "menu",
    "menu_item",
    "menu_separator",
    "rectangle",
    "circle",
    "ellipse",
    "line",
    "path",
    "chart",
    "line_chart",
    "bar_chart",
    "pie_chart",
    "scatter_chart",
    "viewport3_d",
    "canvas3_d",
    "image",
    "custom_component",
    "conditional_node",
    "generic_widget",
]);

const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
    "__proto__",
    "constructor",
    "prototype",
    "_order",
]);

const MAX_DEPTH = 20;
const MAX_NODES = 500;

function sanitizeRecord(obj: unknown): Record<string, unknown> {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        return {};
    }
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (FORBIDDEN_KEYS.has(k) || v === undefined) {
            continue;
        }
        clean[k] = v;
    }
    return clean;
}

function sanitizeNodeId(rawId: unknown, widgetType: WidgetType, state: { counter: number; usedIds: Set<string> }): string {
    const baseRaw =
        typeof rawId === "string"
            ? rawId
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9_]+/g, "_")
                  .replace(/^_+|_+$/g, "")
            : "";
    let candidate = baseRaw && !/^[0-9]/.test(baseRaw) ? baseRaw : `ai_${widgetType}_${++state.counter}`;
    while (state.usedIds.has(candidate)) {
        candidate = `${baseRaw || `ai_${widgetType}`}_${++state.counter}`;
    }
    state.usedIds.add(candidate);
    return candidate;
}

export function normalizeWidgetNode(
    raw: unknown,
    state: { counter: number; usedIds: Set<string> } = { counter: 0, usedIds: new Set<string>() },
    depth: number = 0
): WidgetNode {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("AI output node must be a JSON object.");
    }
    if (depth > MAX_DEPTH) {
        throw new Error(`AI generated widget tree exceeded maximum depth of ${MAX_DEPTH}.`);
    }
    if (state.usedIds.size >= MAX_NODES) {
        throw new Error(`AI generated widget tree exceeded maximum node limit of ${MAX_NODES}.`);
    }

    const record = raw as Record<string, unknown>;
    const rawChildren = Array.isArray(record.children) ? record.children : [];
    const rawType = String(record.widget_type ?? record.type ?? "").trim();
    const widgetType: WidgetType = VALID_WIDGET_TYPES.has(rawType)
        ? (rawType as WidgetType)
        : rawChildren.length > 0
        ? "v_box"
        : "label";

    const id = sanitizeNodeId(record.id, widgetType, state);
    const properties = sanitizeRecord(record.properties ?? record.props);
    const layout = record.layout && typeof record.layout === "object" ? sanitizeRecord(record.layout) : undefined;
    const events = record.events && typeof record.events === "object" ? sanitizeRecord(record.events) : {};
    const bindings = record.bindings && typeof record.bindings === "object" ? sanitizeRecord(record.bindings) : {};
    const animations = Array.isArray(record.animations) ? record.animations : [];

    const children: WidgetNode[] = rawChildren
        .slice(0, MAX_NODES)
        .map((child) => normalizeWidgetNode(child, state, depth + 1));

    return {
        id,
        widget_type: widgetType,
        ...(typeof record.slot === "string" ? { slot: record.slot } : {}),
        properties: properties as WidgetNode["properties"],
        ...(layout ? { layout: layout as WidgetNode["layout"] } : {}),
        events: events as WidgetNode["events"],
        bindings: bindings as WidgetNode["bindings"],
        animations: animations as WidgetNode["animations"],
        children,
    };
}

export function extractJsonFromLlmOutput(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new Error("AI model returned an empty response.");
    }

    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

    const firstBrace = candidate.indexOf("{");
    if (firstBrace === -1) {
        throw new Error("AI response did not contain a JSON object.");
    }

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = firstBrace; i < candidate.length; i++) {
        const ch = candidate[i];
        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (ch === "\\") {
                escaped = true;
            } else if (ch === "\"") {
                inString = false;
            }
            continue;
        }
        if (ch === "\"") {
            inString = true;
        } else if (ch === "{") {
            depth++;
        } else if (ch === "}") {
            depth--;
            if (depth === 0) {
                return candidate.slice(firstBrace, i + 1);
            }
        }
    }

    throw new Error("AI response contained an unclosed JSON object.");
}

export function buildAiSystemPrompt(
    mode: "replace" | "insert",
    targetFramework: TargetFramework = "iced"
): string {
    const allowedTypes = Array.from(VALID_WIDGET_TYPES).join(", ");
    if (mode === "replace") {
        return [
            "You are a UI architect for Ruxel Studio.",
            `Target framework: ${targetFramework}.`,
            "Return ONLY valid JSON matching the RuxDocument schema with no markdown fences or explanation.",
            "Required structure: { \"metadata\": { \"app_name\": \"string\", \"target_frameworks\": [\"" + targetFramework + "\"] }, \"window\": { \"title\": \"string\", \"initial_width\": 800, \"initial_height\": 600 }, \"root\": WidgetNode }.",
            "Each WidgetNode has: { \"id\": \"snake_case_id\", \"widget_type\": \"...\", \"properties\": { \"text\": \"...\", \"background_color\": \"#hex\" }, \"layout\": { \"container\": { \"type\": \"flex\", \"direction\": \"column\", \"gap\": 12 } }, \"events\": {}, \"bindings\": {}, \"animations\": [], \"children\": [] }.",
            `Valid widget_type values: ${allowedTypes}.`,
        ].join(" ");
    }

    return [
        "You are a UI architect for Ruxel Studio.",
        `Target framework: ${targetFramework}.`,
        "Return ONLY a single valid WidgetNode JSON object with no markdown fences or explanation.",
        "WidgetNode schema: { \"id\": \"snake_case_id\", \"widget_type\": \"v_box\", \"properties\": { \"text\": \"...\", \"background_color\": \"#hex\" }, \"layout\": { \"container\": { \"type\": \"flex\", \"direction\": \"column\", \"gap\": 12 } }, \"events\": {}, \"bindings\": {}, \"animations\": [], \"children\": [] }.",
        `Valid widget_type values: ${allowedTypes}.`,
    ].join(" ");
}

function redactSecret(text: string, secret?: string): string {
    if (!secret || secret.length < 4) {
        return text;
    }
    return text.split(secret).join("[REDACTED]");
}

function extractTextFromProviderPayload(provider: AiProvider, payload: unknown): string {
    if (!payload || typeof payload !== "object") {
        throw new Error("Invalid JSON response from AI endpoint.");
    }
    const obj = payload as Record<string, unknown>;

    if (provider === "anthropic") {
        const content = Array.isArray(obj.content) ? obj.content : [];
        const textPart = content.find(
            (part) => part && typeof part === "object" && (part as Record<string, unknown>).type === "text"
        ) as Record<string, unknown> | undefined;
        if (textPart && typeof textPart.text === "string") {
            return textPart.text;
        }
    } else if (provider === "gemini") {
        const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
        const first = candidates[0] as Record<string, unknown> | undefined;
        const content = first?.content as Record<string, unknown> | undefined;
        const parts = Array.isArray(content?.parts) ? content.parts : [];
        const textPart = parts.find(
            (p) => p && typeof p === "object" && typeof (p as Record<string, unknown>).text === "string"
        ) as Record<string, unknown> | undefined;
        if (textPart && typeof textPart.text === "string") {
            return textPart.text;
        }
    } else {
        const choices = Array.isArray(obj.choices) ? obj.choices : [];
        const first = choices[0] as Record<string, unknown> | undefined;
        const message = first?.message as Record<string, unknown> | undefined;
        if (message && typeof message.content === "string") {
            return message.content;
        }
        if (typeof first?.text === "string") {
            return first.text;
        }
    }

    throw new Error(`Unexpected response payload structure from ${provider} AI provider.`);
}

export class AiUiGeneratorService {
    private readonly getConfig: () => AiGeneratorConfig;
    private readonly secrets: AiSecretStore;
    private readonly fetchFn: FetchLike;
    private readonly activeControllers = new Map<string, AbortController>();

    constructor(deps: {
        readonly getConfig: () => AiGeneratorConfig;
        readonly secrets: AiSecretStore;
        readonly fetchFn?: FetchLike;
    }) {
        this.getConfig = deps.getConfig;
        this.secrets = deps.secrets;
        this.fetchFn = deps.fetchFn ?? (globalThis.fetch as unknown as FetchLike);
    }

    public cancel(requestId: string): boolean {
        const ctrl = this.activeControllers.get(requestId);
        if (!ctrl) {
            return false;
        }
        ctrl.abort();
        this.activeControllers.delete(requestId);
        return true;
    }

    public dispose(): void {
        for (const ctrl of this.activeControllers.values()) {
            ctrl.abort();
        }
        this.activeControllers.clear();
    }

    public async generate(request: AiGenerationRequest): Promise<AiGenerationResponse> {
        const prompt = request.prompt?.trim();
        if (!prompt) {
            return {
                requestId: request.requestId,
                success: false,
                mode: request.mode,
                targetParentId: request.targetParentId,
                error: "Prompt cannot be empty.",
            };
        }

        const config = this.getConfig();
        const provider: AiProvider = config.provider || "local";
        const model = config.model?.trim() || "llama3.2";
        const secretKeyName = `ruxel.ai.apiKey.${provider}`;
        const apiKey = (await this.secrets.get(secretKeyName))?.trim();

        if (provider !== "local" && !apiKey) {
            return {
                requestId: request.requestId,
                success: false,
                mode: request.mode,
                targetParentId: request.targetParentId,
                provider,
                model,
                error: `API key not configured for ${provider}. Run "Ruxel Studio: Set AI Provider API Key" to store it in VS Code SecretStorage.`,
            };
        }

        const controller = new AbortController();
        this.activeControllers.set(request.requestId, controller);
        const timeout = setTimeout(() => controller.abort(), 60000);

        try {
            const systemPrompt = buildAiSystemPrompt(request.mode, request.targetFramework);
            const { url, headers, body } = this.buildHttpRequest(
                provider,
                config.endpoint,
                model,
                systemPrompt,
                prompt,
                apiKey
            );

            const resp = await this.fetchFn(url, {
                method: "POST",
                headers,
                body: JSON.stringify(body),
                signal: controller.signal,
            });

            if (!resp.ok) {
                const errText = await resp.text().catch(() => "");
                throw new Error(
                    `AI provider (${provider}) returned HTTP ${resp.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`
                );
            }

            const payload = await resp.json();
            const rawText = extractTextFromProviderPayload(provider, payload);
            const jsonText = extractJsonFromLlmOutput(rawText);
            const parsedRaw = JSON.parse(jsonText) as Record<string, unknown>;

            if (request.mode === "replace") {
                const candidateDoc = parsedRaw.root && typeof parsedRaw.root === "object"
                    ? parsedRaw
                    : { ...createDefaultStarterDocument("GeneratedUi"), root: parsedRaw };
                const parsedDoc = parseRuxDocument(JSON.stringify(candidateDoc));
                if (!parsedDoc) {
                    throw new Error("Parsed AI JSON could not be validated as a RuxDocument.");
                }
                const normalizedRoot = normalizeWidgetNode(parsedDoc.root);
                const finalDoc: RuxDocument = {
                    ...parsedDoc,
                    root: normalizedRoot,
                };
                return {
                    requestId: request.requestId,
                    success: true,
                    mode: "replace",
                    document: finalDoc,
                    provider,
                    model,
                };
            }

            const rawNode = parsedRaw.root && typeof parsedRaw.root === "object"
                ? parsedRaw.root
                : parsedRaw;
            const widgetNode = normalizeWidgetNode(rawNode);
            return {
                requestId: request.requestId,
                success: true,
                mode: "insert",
                targetParentId: request.targetParentId,
                widgetNode,
                provider,
                model,
            };
        } catch (error) {
            const rawMsg =
                error instanceof Error && error.name === "AbortError"
                    ? "AI UI generation cancelled or timed out."
                    : error instanceof Error
                    ? error.message
                    : String(error);
            return {
                requestId: request.requestId,
                success: false,
                mode: request.mode,
                targetParentId: request.targetParentId,
                provider,
                model,
                error: redactSecret(rawMsg, apiKey),
            };
        } finally {
            clearTimeout(timeout);
            this.activeControllers.delete(request.requestId);
        }
    }

    private buildHttpRequest(
        provider: AiProvider,
        configuredEndpoint: string,
        model: string,
        systemPrompt: string,
        userPrompt: string,
        apiKey?: string
    ): {
        readonly url: string;
        readonly headers: Record<string, string>;
        readonly body: unknown;
    } {
        const endpointTrimmed = configuredEndpoint?.trim();

        if (provider === "anthropic") {
            const url =
                endpointTrimmed && endpointTrimmed.includes("anthropic.com")
                    ? endpointTrimmed
                    : "https://api.anthropic.com/v1/messages";
            return {
                url,
                headers: {
                    "Content-Type": "application/json",
                    "x-api-key": apiKey ?? "",
                    "anthropic-version": "2023-06-01",
                },
                body: {
                    model,
                    max_tokens: 4096,
                    system: systemPrompt,
                    messages: [{ role: "user", content: userPrompt }],
                },
            };
        }

        if (provider === "gemini") {
            const url =
                endpointTrimmed && endpointTrimmed.includes("generativelanguage.googleapis.com")
                    ? endpointTrimmed
                    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
                          model
                      )}:generateContent`;
            return {
                url,
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": apiKey ?? "",
                },
                body: {
                    systemInstruction: { parts: [{ text: systemPrompt }] },
                    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
                    generationConfig: {
                        responseMimeType: "application/json",
                    },
                },
            };
        }

        if (provider === "openai") {
            const url =
                endpointTrimmed && endpointTrimmed.includes("openai.com")
                    ? endpointTrimmed
                    : "https://api.openai.com/v1/chat/completions";
            return {
                url,
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${apiKey ?? ""}`,
                },
                body: {
                    model,
                    temperature: 0.2,
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: userPrompt },
                    ],
                },
            };
        }

        const localUrl = endpointTrimmed || "http://127.0.0.1:11434/v1/chat/completions";
        return {
            url: localUrl,
            headers: {
                "Content-Type": "application/json",
                ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            },
            body: {
                model,
                temperature: 0.2,
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt },
                ],
            },
        };
    }
}

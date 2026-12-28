import assert from "node:assert/strict";
import test from "node:test";
import { isSafeImageSource } from "../src/viewport/DomWidgetRenderer";

test("isSafeImageSource blocks XSS data/javascript URIs and allows safe raster/http sources", () => {
    assert.equal(isSafeImageSource("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(isSafeImageSource("data:image/svg+xml;base64,PHN2Zz4="), false);
    assert.equal(isSafeImageSource("javascript:alert(1)"), false);
    assert.equal(isSafeImageSource(""), false);
    assert.equal(isSafeImageSource("https://example.com/logo.png"), true);
    assert.equal(isSafeImageSource("http://localhost:8080/preview.png"), true);
    assert.equal(isSafeImageSource("https://file+.vscode-resource.vscode-cdn.net/logo.png"), true);
    assert.equal(isSafeImageSource("vscode-resource://authority/logo.png"), true);
    assert.equal(isSafeImageSource("vscode-webview-resource://authority/logo.png"), true);
    assert.equal(isSafeImageSource("data:image/png;base64,iVBORw0KGgo="), true);
    assert.equal(isSafeImageSource("data:image/webp;base64,UklGR"), true);
});

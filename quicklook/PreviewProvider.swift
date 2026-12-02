// Quick Look preview for Markdown files (Leertaste im Finder).
//
// A data-based preview: the Markdown is rendered to HTML by render.js (the app's own parser
// and helpers, bundled by scripts/build-quicklook.js) running in JavaScriptCore. Quick Look
// shows that HTML. The extension reads only the previewed file (images are named, not shown),
// and the page allows no scripts and no network access (Content-Security-Policy).

import Foundation
import JavaScriptCore
import os
import QuickLookUI
import UniformTypeIdentifiers

private let log = Logger(subsystem: "app.markdowner.editor.quicklook", category: "preview")

@objc(PreviewProvider)
final class PreviewProvider: QLPreviewProvider, QLPreviewingController {
    func providePreview(for request: QLFilePreviewRequest) async throws -> QLPreviewReply {
        let fileURL = request.fileURL
        let started = Date()
        let markdown = try Self.readText(fileURL)

        let body: String
        var usesMath = false
        do {
            let rendered = try MarkdownRenderer.shared.render(markdown)
            body = rendered.html
            usesMath = rendered.usesMath
        } catch {
            log.error("Rendern fehlgeschlagen: \(String(describing: error), privacy: .public)")
            // Never leave the user with an empty window: fall back to the source text.
            body = "<pre class=\"md-source\">\(Page.escape(markdown))</pre>"
        }
        log.info("Vorschau in \(Int(Date().timeIntervalSince(started) * 1000)) ms")

        let html = Page.build(title: fileURL.lastPathComponent, body: body, math: usesMath)
        return QLPreviewReply(dataOfContentType: .html, contentSize: CGSize(width: 820, height: 1000)) { reply in
            reply.stringEncoding = .utf8
            reply.title = fileURL.lastPathComponent
            return Data(html.utf8)
        }
    }

    private static func readText(_ url: URL) throws -> String {
        let data = try Data(contentsOf: url)
        if let text = String(data: data, encoding: .utf8) { return text }
        return String(decoding: data, as: UTF8.self)
    }
}

/// Runs render.js in one JavaScriptCore context, reused for every preview of this process.
final class MarkdownRenderer {
    static let shared = MarkdownRenderer()

    struct Result: Decodable { let html: String; let usesMath: Bool }
    struct RenderError: Error { let message: String }

    private let queue = DispatchQueue(label: "app.markdowner.quicklook.render")
    private var context: JSContext?
    private var lastException: String?

    func render(_ markdown: String) throws -> Result {
        try queue.sync {
            let context = try loadContext()
            lastException = nil
            let json = context.objectForKeyedSubscript("MarkdownerQuickLook")?
                .objectForKeyedSubscript("render")?
                .call(withArguments: [markdown])
            if let message = lastException { throw RenderError(message: message) }
            guard let json, json.isString, let text = json.toString() else {
                throw RenderError(message: "render.js lieferte kein Ergebnis")
            }
            return try JSONDecoder().decode(Result.self, from: Data(text.utf8))
        }
    }

    private func loadContext() throws -> JSContext {
        if let context { return context }
        guard let url = Bundle(for: PreviewProvider.self).url(forResource: "render", withExtension: "js"),
              let script = try? String(contentsOf: url, encoding: .utf8),
              let context = JSContext()
        else { throw RenderError(message: "render.js fehlt") }
        context.exceptionHandler = { [weak self] _, exception in
            self?.lastException = exception?.toString() ?? "Unbekannter Fehler"
        }
        context.evaluateScript(script, withSourceURL: url)
        if let message = lastException { throw RenderError(message: message) }
        self.context = context
        return context
    }
}

enum Page {
    private static func resource(_ name: String, _ ext: String) -> String {
        guard let url = Bundle(for: PreviewProvider.self).url(forResource: name, withExtension: ext),
              let text = try? String(contentsOf: url, encoding: .utf8)
        else { return "" }
        return text
    }

    private static let css = resource("preview", "css")
    private static let katexCss = resource("katex", "css")

    static func escape(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\"", with: "&quot;")
    }

    static func build(title: String, body: String, math: Bool) -> String {
        """
        <!doctype html>
        <html lang="de"><head><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">
        <title>\(escape(title))</title>
        <style>\(css)</style>
        \(math ? "<style>\(katexCss)</style>" : "")
        </head><body>
        \(body)
        </body></html>
        """
    }
}

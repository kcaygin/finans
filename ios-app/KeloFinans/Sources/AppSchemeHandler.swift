import Foundation
import WebKit

final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let remotePricesURL = URL(string: "https://kcaygin.github.io/finans/prices.json")!
    private var activeTasks: [ObjectIdentifier: URLSessionDataTask] = [:]
    private let lock = NSLock()

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "KFT", code: 400))
            return
        }

        var path = url.path
        if path.isEmpty || path == "/" {
            path = "/index.html"
        }

        // Fiyatlar için önce canlı GitHub Pages verisini çek, çevrimdışıysa paketteki kopyaya dön
        if path == "/prices.json" {
            let task = URLSession.shared.dataTask(with: remotePricesURL) { [weak self] data, response, error in
                guard let self = self else { return }
                let id = ObjectIdentifier(urlSchemeTask)
                self.lock.lock()
                let cancelled = self.activeTasks[id] == nil
                self.activeTasks.removeValue(forKey: id)
                self.lock.unlock()
                if cancelled { return }

                if let data = data, let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
                    self.respond(urlSchemeTask, url: url, data: data, mimeType: "application/json")
                } else {
                    self.serveBundledFile(relativePath: "prices.json", originalURL: url, task: urlSchemeTask)
                }
            }
            lock.lock()
            activeTasks[ObjectIdentifier(urlSchemeTask)] = task
            lock.unlock()
            task.resume()
            return
        }

        let cleanRel = path.hasPrefix("/") ? String(path.dropFirst()) : path
        serveBundledFile(relativePath: cleanRel, originalURL: url, task: urlSchemeTask)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        let id = ObjectIdentifier(urlSchemeTask)
        lock.lock()
        let task = activeTasks.removeValue(forKey: id)
        lock.unlock()
        task?.cancel()
    }

    private func serveBundledFile(relativePath: String, originalURL: URL, task: WKURLSchemeTask) {
        guard let webRoot = Bundle.main.url(forResource: "WebApp", withExtension: nil) else {
            task.didFailWithError(NSError(domain: "KFT", code: 500, userInfo: [NSLocalizedDescriptionKey: "WebApp klasörü bulunamadı"]))
            return
        }
        let targetURL = webRoot.appendingPathComponent(relativePath).standardizedFileURL
        guard targetURL.path.hasPrefix(webRoot.standardizedFileURL.path),
              let data = try? Data(contentsOf: targetURL) else {
            let resp = HTTPURLResponse(url: originalURL, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!
            task.didReceive(resp)
            task.didFinish()
            return
        }
        respond(task, url: originalURL, data: data, mimeType: Self.mimeType(for: targetURL.pathExtension))
    }

    private func respond(_ task: WKURLSchemeTask, url: URL, data: Data, mimeType: String) {
        let headers: [String: String] = [
            "Content-Type": mimeType,
            "Content-Length": "\(data.count)",
            "Cache-Control": "no-store"
        ]
        if let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(resp)
            task.didReceive(data)
            task.didFinish()
        }
    }

    private static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "json", "webmanifest": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        default: return "application/octet-stream"
        }
    }
}

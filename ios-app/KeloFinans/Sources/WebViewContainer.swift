import SwiftUI
import UIKit
import WebKit

struct WebViewContainer: UIViewRepresentable {
    @ObservedObject var authManager: BiometricAuthManager

    func makeCoordinator() -> Coordinator {
        Coordinator(authManager: authManager)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(AppSchemeHandler(), forURLScheme: "kft")
        config.allowsInlineMediaPlayback = true

        let bridgeScript = WKUserScript(
            source: Self.bridgeJavaScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        config.userContentController.addUserScript(bridgeScript)
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "kftNative")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 9.0/255.0, green: 11.0/255.0, blue: 16.0/255.0, alpha: 1)
        webView.scrollView.backgroundColor = webView.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = true

        if let startURL = URL(string: "kft://app/index.html") {
            webView.load(URLRequest(url: startURL))
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    private static let bridgeJavaScript = """
    (function() {
      var seq = 0;
      function call(action, payload) {
        return window.webkit.messageHandlers.kftNative.postMessage({
          id: ++seq,
          action: action,
          payload: payload || {}
        });
      }
      window.KFTNative = {
        isNativeIOS: true,
        haptic: function(style) { return call('haptic', { style: style || 'light' }); },
        keychainGet: function(key) { return call('keychainGet', { key: key }); },
        keychainSet: function(key, value) { return call('keychainSet', { key: key, value: value }); },
        keychainDelete: function(key) { return call('keychainDelete', { key: key }); },
        getBiometricEnabled: function() { return call('getBiometricEnabled'); },
        setBiometricEnabled: function(enabled) { return call('setBiometricEnabled', { enabled: Boolean(enabled) }); },
        shareFile: function(filename, content, mimeType) {
          return call('shareFile', { filename: filename, content: content, mimeType: mimeType || 'text/plain' });
        }
      };
    })();
    """

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
        private let authManager: BiometricAuthManager

        init(authManager: BiometricAuthManager) {
            self.authManager = authManager
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if let url = navigationAction.request.url,
               let scheme = url.scheme?.lowercased(),
               scheme == "http" || scheme == "https" {
                if navigationAction.navigationType == .linkActivated {
                    UIApplication.shared.open(url)
                    decisionHandler(.cancel)
                    return
                }
            }
            decisionHandler(.allow)
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
            guard let dict = message.body as? [String: Any],
                  let action = dict["action"] as? String else {
                replyHandler(nil, "Geçersiz köprü mesajı")
                return
            }
            let payload = dict["payload"] as? [String: Any] ?? [:]

            switch action {
            case "haptic":
                let style = (payload["style"] as? String) ?? "light"
                DispatchQueue.main.async {
                    switch style {
                    case "success":
                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                    case "warning":
                        UINotificationFeedbackGenerator().notificationOccurred(.warning)
                    case "medium":
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    default:
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    }
                }
                replyHandler(true, nil)

            case "keychainGet":
                let key = (payload["key"] as? String) ?? ""
                replyHandler(KeychainHelper.get(key), nil)

            case "keychainSet":
                let key = (payload["key"] as? String) ?? ""
                let value = (payload["value"] as? String) ?? ""
                replyHandler(KeychainHelper.set(key, value: value), nil)

            case "keychainDelete":
                let key = (payload["key"] as? String) ?? ""
                replyHandler(KeychainHelper.delete(key), nil)

            case "getBiometricEnabled":
                DispatchQueue.main.async {
                    replyHandler(self.authManager.isEnabled, nil)
                }

            case "setBiometricEnabled":
                let enabled = (payload["enabled"] as? Bool) ?? false
                DispatchQueue.main.async {
                    if enabled {
                        Task {
                            let ok = await self.authManager.authenticate(reason: "Face ID / Touch ID kilidini etkinleştir")
                            self.authManager.isEnabled = ok
                            replyHandler(ok, nil)
                        }
                    } else {
                        self.authManager.isEnabled = false
                        self.authManager.isUnlocked = true
                        replyHandler(true, nil)
                    }
                }

            case "shareFile":
                let filename = (payload["filename"] as? String) ?? "kelo-finans.txt"
                let content = (payload["content"] as? String) ?? ""
                DispatchQueue.main.async {
                    self.presentShareSheet(filename: filename, content: content)
                    replyHandler(true, nil)
                }

            default:
                replyHandler(nil, "Bilinmeyen aksiyon: \(action)")
            }
        }

        @MainActor
        private func presentShareSheet(filename: String, content: String) {
            let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
            do {
                try content.write(to: tempURL, atomically: true, encoding: .utf8)
                let activity = UIActivityViewController(activityItems: [tempURL], applicationActivities: nil)
                if let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
                   let root = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController {
                    var top = root
                    while let presented = top.presentedViewController {
                        top = presented
                    }
                    activity.popoverPresentationController?.sourceView = top.view
                    top.present(activity, animated: true)
                }
            } catch {
                // Paylaşım dosyası yazılamazsa sessizce geç
            }
        }
    }
}

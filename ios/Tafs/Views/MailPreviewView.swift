import SwiftUI
import WebKit

/// A brand kit's draft drawn as the real mail (`POST /v1/brand/preview`, contracts/README.md): tafs cloud's HTML, in a web
/// view that runs no script and loads nothing. JavaScript is off; a content rule list blocks every URL but `data:` (the
/// logo comes inlined); and the navigation delegate lets through only the preview's own load, cancelling every link, form
/// and redirect. Until the rule list is compiled nothing is loaded, so the HTML is never drawn with the network open.
struct MailPreviewView: UIViewRepresentable {
    let html: String

    /// Every URL blocked, then `data:` let through: the logo is inlined, and nothing else is ever fetched.
    static let rules = #"[{"trigger":{"url-filter":".*"},"action":{"type":"block"}},{"trigger":{"url-filter":"^data:"},"action":{"type":"ignore-previous-rules"}}]"#

    /// Only the preview's own HTML loads: the first, programmatic load, of `about:blank`. A link, a form, a redirect, any
    /// other URL: cancelled.
    static func allows(_ type: WKNavigationType, url: URL?) -> Bool {
        type == .other && (url == nil || url?.absoluteString == "about:blank")
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.websiteDataStore = .nonPersistent()
        config.dataDetectorTypes = []
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = .clear
        context.coordinator.view = view
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.show(html)
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        weak var view: WKWebView?
        private var rules: WKContentRuleList?
        private var compiling = false
        private var shown: String?
        private var pending: String?

        func show(_ html: String) {
            guard html != shown else { return }
            pending = html
            if rules == nil { compile() } else { load() }
        }

        /// The rule list first; a list that doesn't compile leaves the preview undrawn, never drawn with the network open.
        private func compile() {
            guard !compiling else { return }
            compiling = true
            WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "tafs.brand-preview", encodedContentRuleList: MailPreviewView.rules) { [weak self] list, _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.compiling = false
                    guard let list else { return }
                    self.rules = list
                    self.view?.configuration.userContentController.add(list)
                    self.load()
                }
            }
        }

        private func load() {
            guard rules != nil, let html = pending, let view else { return }
            pending = nil
            shown = html
            view.loadHTMLString(html, baseURL: nil)
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            decisionHandler(MailPreviewView.allows(action.navigationType, url: action.request.url) ? .allow : .cancel)
        }
    }
}

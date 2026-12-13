import SwiftUI
import WebKit
import UserNotifications
#if os(iOS)
import BackgroundTasks
#endif

private final class PythonRunner {
    static let shared = PythonRunner()
    private let queue = DispatchQueue(label: "com.coxerhub.shop.tasks")
    private let resources = Bundle.main.resourceURL!.appendingPathComponent("app")
    private let storage = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("com.coxerhub.shop")
    private final class Result { var bytes: Data? }
    func run(_ value: String, callback: @escaping (Data?) -> Void) {
        queue.async {
            let slot = Result()
            do {
                try FileManager.default.createDirectory(at: self.storage, withIntermediateDirectories: true)
                #if os(iOS)
                let home = Bundle.main.bundleURL.appendingPathComponent("python").path
                #else
                let home = "/Library/Frameworks/Python.framework/Versions/3.14"
                #endif
                if cxh_boot(home, self.resources.path, self.storage.path) != 0 {
                    _ = value.withCString { ptr in
                        cxh_call(ptr, value.utf8.count, Unmanaged.passUnretained(slot).toOpaque()) { box, bytes, n in
                            guard let box, let bytes else { return }
                            Unmanaged<Result>.fromOpaque(box).takeUnretainedValue().bytes = Data(bytes: bytes, count: n)
                        }
                    }
                }
            } catch {}
            DispatchQueue.main.async { callback(slot.bytes) }
        }
    }
}

private enum Schedule {
    static let key = "com.coxerhub.shop.check"
    static var enabled: Bool { UserDefaults.standard.bool(forKey: key) }
    static func change(_ on: Bool) {
        UserDefaults.standard.set(on, forKey: key)
        if on { UNUserNotificationCenter.current().requestAuthorization(options: [.alert,.sound]) { _,_ in } }
        #if os(iOS)
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: key)
        if on { submit() }
        #endif
    }
    #if os(iOS)
    static func submit() {
        let request = BGAppRefreshTaskRequest(identifier: key)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 900)
        do { try BGTaskScheduler.shared.submit(request) }
        catch { NSLog("COXERHUB background scheduling unavailable") }
    }
    #endif
    static func check(_ done: @escaping (Bool) -> Void) {
        guard enabled else { done(true); return }
        PythonRunner.shared.run(#"{"id":0,"action":"scheduled"}"#) { bytes in
            guard let bytes, let data = try? JSONSerialization.jsonObject(with: bytes) as? [String:Any],
                  data["ok"] as? Bool == true else {done(false); return}
            if enabled && data["notify"] as? Bool == true {
                let content = UNMutableNotificationContent()
                content.title = "COXERHUB"
                content.body = data["lang"] as? String == "en" ? "Check open orders and stock." : "Проверьте незавершённые заказы и остатки."
                content.sound = .default
                UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: key, content: content, trigger: nil), withCompletionHandler: nil)
            }
            done(true)
        }
    }
}
#if os(iOS)
private final class Delegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey:Any]? = nil) -> Bool {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Schedule.key, using: .main) { task in
            if Schedule.enabled { Schedule.submit() }
            var completed = false
            let finish: (Bool) -> Void = { success in
                if !completed { completed = true; task.setTaskCompleted(success: success) }
            }
            task.expirationHandler = { DispatchQueue.main.async { finish(false) } }
            Schedule.check(finish)
        }
        return true
    }
}
#else
private final class Delegate: NSObject, NSApplicationDelegate {
    private var timer: Timer?
    func applicationDidFinishLaunching(_ notification: Notification) {
        timer = Timer.scheduledTimer(withTimeInterval: 900, repeats: true) { _ in Schedule.check { _ in } }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {true}
}
#endif
private final class LocalBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigation: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        let target = Bundle.main.resourceURL!.appendingPathComponent("app/index.html")
        decisionHandler(navigation.request.url?.standardizedFileURL == target.standardizedFileURL ? .allow : .cancel)
    }
    func userContentController(_ content: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let raw = message.body as? String, raw.utf8.count <= 2097152, let web = message.webView else {return}
        PythonRunner.shared.run(raw) { [weak web] bytes in
            guard let bytes else {web?.evaluateJavaScript("document.body.innerText='COXERHUB · Python runtime unavailable'");return}
            if let data = try? JSONSerialization.jsonObject(with: bytes) as? [String:Any],
               let view = data["view"] as? [String:Any], let flag = view["background"] as? Bool, flag != Schedule.enabled {
                Schedule.change(flag)
            }
            web?.evaluateJavaScript("window.cxhReceive('\(bytes.base64EncodedString())')")
        }
    }
}
private func buildView() -> WKWebView {
    let c = WKWebViewConfiguration()
    let receiver = LocalBridge()
    c.userContentController.add(receiver, name:"cxh")
    c.websiteDataStore = .nonPersistent()
    let web = WKWebView(frame:.zero,configuration:c)
    web.navigationDelegate = receiver
    let page = Bundle.main.resourceURL!.appendingPathComponent("app/index.html")
    web.loadFileURL(page,allowingReadAccessTo:page)
    return web
}
#if os(iOS)
private struct Panel: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {buildView()}
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
#else
private struct Panel: NSViewRepresentable {
    func makeNSView(context: Context) -> WKWebView {buildView()}
    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
#endif
@main struct Shop: App {
    #if os(iOS)
    @UIApplicationDelegateAdaptor(Delegate.self) private var delegate
    #else
    @NSApplicationDelegateAdaptor(Delegate.self) private var delegate
    #endif
    var body: some Scene {
        WindowGroup("COXERHUB") {
            #if os(iOS)
            Panel()
            #else
            Panel().frame(minWidth: 360, idealWidth: 1200, minHeight: 500, idealHeight: 820)
            #endif
        }
        #if os(macOS)
        .commands { CommandGroup(replacing:.newItem) {} }
        #endif
    }
}

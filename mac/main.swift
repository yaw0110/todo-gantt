// 时段待办 · macOS 外壳
// WKWebView 通过自定义 scheme（todogantt://app/）读取包内的网页文件；
// 数据经 JS 桥写到 ~/Library/Application Support/TodoGantt/data.json，不依赖浏览器存储。
import Cocoa
import UniformTypeIdentifiers
import WebKit

let scheme = "todogantt"
let env = ProcessInfo.processInfo.environment

// ---------- 包内文件 ----------

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    let root: URL
    init(root: URL) { self.root = root.standardizedFileURL }

    static let mime: [String: String] = [
        "html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json",
        "svg": "image/svg+xml", "png": "image/png", "ico": "image/x-icon",
    ]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(NSError(domain: NSURLErrorDomain, code: NSURLErrorFileDoesNotExist))
            return
        }
        let type = Self.mime[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let headers = ["Content-Type": "\(type); charset=utf-8", "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// ---------- App ----------

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    /// 最近一次由 App 自己写入 / 读到的内容；目录变化时内容不同才算外部（CLI / agent）改动
    var lastSeen: String?
    var dirWatcher: DispatchSourceFileSystemObject?
    var pendingReload: DispatchWorkItem?

    lazy var dataDir: URL = {
        if let dir = env["TODO_GANTT_DATA_DIR"] { return URL(fileURLWithPath: dir, isDirectory: true) }
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("TodoGantt", isDirectory: true)
    }()
    var dataURL: URL { dataDir.appendingPathComponent("data.json") }

    var webRoot: URL {
        if let dir = env["TODO_GANTT_WEB_ROOT"] { return URL(fileURLWithPath: dir, isDirectory: true) }
        return Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
        // 每次启动留一份上次的数据，误操作时还能找回
        if FileManager.default.fileExists(atPath: dataURL.path) {
            let bak = dataDir.appendingPathComponent("data.backup.json")
            try? FileManager.default.removeItem(at: bak)
            try? FileManager.default.copyItem(at: dataURL, to: bak)
        }

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(root: webRoot), forURLScheme: scheme)
        config.websiteDataStore = .nonPersistent()
        let savedText = try? String(contentsOf: dataURL, encoding: .utf8)
        lastSeen = savedText
        let saved = savedText.map(jsString) ?? "null"
        let boot = "window.__TODO_GANTT_NATIVE__ = { initial: \(saved), platform: 'macos' };"
        let ucc = config.userContentController
        ucc.addUserScript(WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        for name in ["store", "exportFile", "ready"] { ucc.add(self, name: name) }

        webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = self
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1120, height: 720),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "时段待办"
        window.minSize = NSSize(width: 680, height: 460)
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("TodoGanttWindow") // 换了名字：旧版记住的大窗口不再沿用
        let zoom = UserDefaults.standard.double(forKey: "pageZoom")
        if zoom > 0 { webView.pageZoom = zoom }
        window.makeKeyAndOrderFront(nil)

        watchDataDir()
        let query = env["TODO_GANTT_QUERY"] ?? ""
        webView.load(URLRequest(url: URL(string: "\(scheme)://app/index.html\(query)")!))
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // JS → 原生
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        switch message.name {
        case "store":
            guard let text = message.body as? String else { return }
            lastSeen = text
            do {
                try text.data(using: .utf8)!.write(to: dataURL, options: .atomic)
            } catch {
                NSLog("TodoGantt: 保存失败 \(error)")
                webView.evaluateJavaScript("window.todoApp && document.getElementById('banner') && (document.getElementById('banner').hidden = false, document.getElementById('banner').textContent = '数据没能写入磁盘：请及时导出备份。')")
            }
        case "exportFile":
            guard let body = message.body as? [String: Any], let name = body["name"] as? String,
                  let content = body["content"] as? String else { return }
            let panel = NSSavePanel()
            panel.nameFieldStringValue = name
            panel.allowedContentTypes = [.json]
            panel.beginSheetModal(for: window) { resp in
                guard resp == .OK, let url = panel.url else { return }
                try? content.data(using: .utf8)!.write(to: url, options: .atomic)
            }
        case "ready":
            runSnapshotIfRequested()
        default:
            break
        }
    }

    // ---------- 外部改动：CLI / MCP 写了 data.json 就推给页面 ----------

    func watchDataDir() {
        let fd = open(dataDir.path, O_EVTONLY)
        guard fd >= 0 else { return }
        let src = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: [.write, .rename, .delete], queue: .main)
        src.setEventHandler { [weak self] in self?.scheduleReload() }
        src.setCancelHandler { close(fd) }
        src.resume()
        dirWatcher = src
    }

    func scheduleReload() {
        pendingReload?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.reloadIfExternal() }
        pendingReload = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: work)
    }

    func reloadIfExternal() {
        guard let text = try? String(contentsOf: dataURL, encoding: .utf8), text != lastSeen else { return }
        lastSeen = text
        webView.evaluateJavaScript("window.todoApp && window.todoApp.externalUpdate(\(jsString(text)))")
    }

    // <input type=file> → NSOpenPanel
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.json]
        panel.beginSheetModal(for: window) { resp in completionHandler(resp == .OK ? panel.urls : nil) }
    }

    // 外部链接交给系统浏览器
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, url.scheme != scheme {
            if ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    // 网页进程崩了就重载
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // ---------- 菜单 ----------

    @objc func js(_ sender: NSMenuItem) {
        guard let code = sender.representedObject as? String else { return }
        webView.evaluateJavaScript("window.todoApp && window.todoApp.\(code)")
    }

    @objc func reloadPage(_ sender: Any?) { webView.reload() }

    // 界面缩放（⌘= / ⌘- / ⌘0），记住上次的比例
    func setZoom(_ z: CGFloat) {
        let v = min(1.6, max(0.7, (z * 20).rounded() / 20))
        webView.pageZoom = v
        UserDefaults.standard.set(Double(v), forKey: "pageZoom")
    }
    @objc func zoomIn(_ sender: Any?) { setZoom(webView.pageZoom + 0.1) }
    @objc func zoomOut(_ sender: Any?) { setZoom(webView.pageZoom - 0.1) }
    @objc func zoomReset(_ sender: Any?) { setZoom(1) }

    @objc func openDataFolder(_ sender: Any?) { NSWorkspace.shared.activateFileViewerSelecting([dataURL]) }

    func item(_ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, js: String? = nil) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: action, keyEquivalent: key)
        it.keyEquivalentModifierMask = mods
        if let js { it.target = self; it.representedObject = js }
        return it
    }

    func buildMenu() {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let top = NSMenuItem()
            let menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            top.submenu = menu
            main.addItem(top)
        }
        add("时段待办", [
            item("关于 时段待办", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            item("隐藏 时段待办", #selector(NSApplication.hide(_:)), "h"),
            item("隐藏其他", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            .separator(),
            item("退出 时段待办", #selector(NSApplication.terminate(_:)), "q"),
        ])
        let dataFolder = item("在访达中显示数据文件", #selector(openDataFolder(_:)))
        dataFolder.target = self
        add("文件", [
            item("新建任务", #selector(js(_:)), "n", js: "newTask()"),
            .separator(),
            item("导入…", #selector(js(_:)), "o", js: "importData()"),
            item("导出…", #selector(js(_:)), "e", js: "exportData()"),
            dataFolder,
            .separator(),
            item("关闭窗口", #selector(NSWindow.performClose(_:)), "w"),
        ])
        add("编辑", [
            item("撤销", Selector(("undo:")), "z"),
            item("重做", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("剪切", #selector(NSText.cut(_:)), "x"),
            item("拷贝", #selector(NSText.copy(_:)), "c"),
            item("粘贴", #selector(NSText.paste(_:)), "v"),
            item("全选", #selector(NSText.selectAll(_:)), "a"),
            .separator(),
            item("撤销上一步任务改动", #selector(js(_:)), "z", [.command, .option], js: "undo()"),
        ])
        let reload = item("重新载入", #selector(reloadPage(_:)), "r")
        reload.target = self
        let zin = item("放大", #selector(zoomIn(_:)), "=")
        let zout = item("缩小", #selector(zoomOut(_:)), "-")
        let zreset = item("实际大小", #selector(zoomReset(_:)), "0")
        [zin, zout, zreset].forEach { $0.target = self }
        add("显示", [
            item("日视图", #selector(js(_:)), "1", js: "setView('day')"),
            item("周视图", #selector(js(_:)), "2", js: "setView('week')"),
            .separator(),
            item("今天", #selector(js(_:)), "t", js: "today()"),
            item("上一天 / 上一周", #selector(js(_:)), "[", js: "prev()"),
            item("下一天 / 下一周", #selector(js(_:)), "]", js: "next()"),
            .separator(),
            zin,
            zout,
            zreset,
            .separator(),
            reload,
            item("进入全屏幕", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        add("窗口", [
            item("最小化", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("缩放", #selector(NSWindow.performZoom(_:))),
        ])
        NSApp.mainMenu = main
    }

    // ---------- 自检：TODO_GANTT_SNAPSHOT=xx.png 时截图（可先执行 TODO_GANTT_EVAL），然后退出 ----------

    func runSnapshotIfRequested() {
        guard let out = env["TODO_GANTT_SNAPSHOT"] else { return }
        let shoot = {
            let delay = Double(env["TODO_GANTT_SNAPSHOT_DELAY"] ?? "") ?? 0.8
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                self.webView.takeSnapshot(with: nil) { image, _ in
                    if let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                       let png = rep.representation(using: .png, properties: [:]) {
                        try? png.write(to: URL(fileURLWithPath: out))
                    }
                    self.webView.evaluateJavaScript("document.getElementById('list').innerText") { r, _ in
                        print("LIST:", (r as? String ?? "").replacingOccurrences(of: "\n", with: " | "))
                        NSApp.terminate(nil)
                    }
                }
            }
        }
        if let code = env["TODO_GANTT_EVAL"] {
            webView.evaluateJavaScript(code) { r, err in
                if let err { print("EVAL ERROR:", err) } else if let r { print("EVAL:", r) }
                shoot()
            }
        } else {
            shoot()
        }
    }
}

func jsString(_ s: String) -> String {
    let data = try! JSONSerialization.data(withJSONObject: s, options: [.fragmentsAllowed])
    return String(data: data, encoding: .utf8)!
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()

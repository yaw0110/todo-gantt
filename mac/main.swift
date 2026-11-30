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

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuItemValidation, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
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

    /// 服务模式：连接的「时段待办服务」地址（菜单「文件 → 连接服务器…」设置）；nil = 用本机数据
    var serverURL: URL? {
        if let s = env["TODO_GANTT_SERVER"] { return URL(string: s) }
        return UserDefaults.standard.url(forKey: "serverURL")
    }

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
        config.websiteDataStore = .default() // 服务模式的登录 cookie 要留着
        let ucc = config.userContentController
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

        loadContent(token: env["TODO_GANTT_SERVER_TOKEN"])
        NSApp.activate(ignoringOtherApps: true)
    }

    // ---------- 本机模式 / 服务模式 ----------

    /// 每次载入 / 重新载入本机页面前，把「当前」文件内容注入页面（不能在启动时固定，否则 ⌘R 后页面拿到旧数据）
    func prepareLocalBoot() {
        let ucc = webView.configuration.userContentController
        ucc.removeAllUserScripts()
        let text = try? String(contentsOf: dataURL, encoding: .utf8)
        lastSeen = text
        let saved = text.map(jsString) ?? "null"
        // 只给本机页面（todogantt://）注入；服务模式的页面拿不到本机数据
        let boot = "if (location.protocol === '\(scheme):') window.__TODO_GANTT_NATIVE__ = { initial: \(saved), platform: 'macos' };"
        ucc.addUserScript(WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    /// 按当前模式载入页面；token 非空时先用它登录服务（之后靠 cookie）
    func loadContent(token: String? = nil) {
        if let server = serverURL {
            dirWatcher?.cancel()
            dirWatcher = nil
            webView.configuration.userContentController.removeAllUserScripts()
            window.title = "时段待办 · \(server.host ?? server.absoluteString)"
            if let token, !token.isEmpty {
                var req = URLRequest(url: server.appendingPathComponent("login"))
                req.httpMethod = "POST"
                req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
                let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
                req.httpBody = "token=\(token.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")".data(using: .utf8)
                webView.load(req)
            } else {
                webView.load(URLRequest(url: server))
            }
        } else {
            window.title = "时段待办"
            if dirWatcher == nil { watchDataDir() }
            prepareLocalBoot()
            let query = env["TODO_GANTT_QUERY"] ?? ""
            webView.load(URLRequest(url: URL(string: "\(scheme)://app/index.html\(query)")!))
        }
    }

    func reloadContent() {
        if serverURL == nil { prepareLocalBoot() }
        webView.reload()
    }

    @objc func connectServer(_ sender: Any?) {
        let alert = NSAlert()
        alert.messageText = "连接时段待办服务"
        alert.informativeText = "填服务地址（例如 http://192.168.1.10:8080）和访问口令。连上后这台 Mac 和 Windows、浏览器、agent 用同一份数据；本机数据保留不动，随时可以切回。"
        let box = NSStackView(frame: NSRect(x: 0, y: 0, width: 320, height: 56))
        box.orientation = .vertical
        box.spacing = 8
        let urlField = NSTextField(string: serverURL?.absoluteString ?? "http://")
        let tokenField = NSSecureTextField(string: "")
        tokenField.placeholderString = "访问口令（TODO_GANTT_TOKEN）"
        [urlField, tokenField].forEach { $0.widthAnchor.constraint(equalToConstant: 320).isActive = true; box.addArrangedSubview($0) }
        alert.accessoryView = box
        alert.addButton(withTitle: "连接")
        alert.addButton(withTitle: "取消")
        alert.window.initialFirstResponder = urlField
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        var text = urlField.stringValue.trimmingCharacters(in: .whitespaces)
        if !text.hasSuffix("/") { text += "/" }
        guard let url = URL(string: text), ["http", "https"].contains(url.scheme ?? ""), url.host != nil else {
            let bad = NSAlert()
            bad.messageText = "地址不对"
            bad.informativeText = "要以 http:// 或 https:// 开头。"
            bad.runModal()
            return
        }
        UserDefaults.standard.set(url, forKey: "serverURL")
        loadContent(token: tokenField.stringValue)
    }

    @objc func useLocalData(_ sender: Any?) {
        UserDefaults.standard.removeObject(forKey: "serverURL")
        loadContent()
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(useLocalData(_:)) { item.state = serverURL == nil ? .on : .off }
        if item.action == #selector(openDataFolder(_:)) { return serverURL == nil }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // JS → 原生
    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        switch message.name {
        case "store":
            guard serverURL == nil, let text = message.body as? String else { return }
            save(text)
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

    // ---------- 写文件：与 CLI / MCP 共用锁，且不覆盖还没合并的外部改动 ----------

    /// 与 src/node/datafile.js 同一把锁（data.json.lock，O_EXCL 创建）；拿不到返回 nil
    func withDataLock<T>(_ body: () -> T) -> T? {
        let lockPath = dataURL.path + ".lock"
        let deadline = Date().addingTimeInterval(2)
        while true {
            let fd = open(lockPath, O_CREAT | O_EXCL | O_WRONLY, 0o644)
            if fd >= 0 {
                let pid = "\(getpid())"
                _ = pid.withCString { write(fd, $0, strlen($0)) }
                close(fd)
                defer { unlink(lockPath) }
                return body()
            }
            if errno != EEXIST { return body() } // 建不了锁文件（权限等）就不加锁照常写
            if let attrs = try? FileManager.default.attributesOfItem(atPath: lockPath),
               let modified = attrs[.modificationDate] as? Date, Date().timeIntervalSince(modified) > 15 {
                unlink(lockPath) // 上次异常退出留下的锁
                continue
            }
            if Date() > deadline { return nil }
            usleep(20_000)
        }
    }

    func save(_ text: String, attempt: Int = 0) {
        enum Outcome { case written, conflict(current: String, base: String?), failed(Error) }
        let outcome = withDataLock { () -> Outcome in
            let current = try? String(contentsOf: dataURL, encoding: .utf8)
            // 文件在我们上次看到之后被 CLI / agent 改过、页面还没合并：不能覆盖
            if let current, current != lastSeen { return .conflict(current: current, base: lastSeen) }
            do {
                try text.data(using: .utf8)!.write(to: dataURL, options: .atomic)
                lastSeen = text
                return .written
            } catch {
                return .failed(error)
            }
        }
        switch outcome {
        case .written:
            break
        case .none:
            // 锁被 CLI 占着：稍后重试，最多 10 次
            if attempt < 10 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { self.save(text, attempt: attempt + 1) }
            } else {
                showBanner("数据文件一直被占用，刚才的改动没能写入：请稍后再改一次，或导出备份。")
            }
        case .conflict(let current, let base)?:
            // 交给页面做三方合并（base = 双方共同的起点），合并完页面会再存一次
            lastSeen = current
            pendingReload?.cancel()
            webView.evaluateJavaScript("window.todoApp && window.todoApp.externalUpdate(\(jsString(current)), \(base.map(jsString) ?? "null"), true)")
        case .failed(let error)?:
            NSLog("TodoGantt: 保存失败 \(error)")
            showBanner("数据没能写入磁盘：请及时导出备份。")
        }
    }

    func showBanner(_ message: String) {
        webView.evaluateJavaScript("(b => { if (b) { b.hidden = false; b.textContent = \(jsString(message)); } })(document.getElementById('banner'))")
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
        // 测试钩子：TODO_GANTT_WATCH_DELAY 把发现外部改动的延迟拉长，用来稳定复现「同时写」
        let delay = Double(env["TODO_GANTT_WATCH_DELAY"] ?? "") ?? 0.15
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    func reloadIfExternal() {
        guard serverURL == nil, let text = try? String(contentsOf: dataURL, encoding: .utf8), text != lastSeen else { return }
        let base = lastSeen
        lastSeen = text
        webView.evaluateJavaScript("window.todoApp && window.todoApp.externalUpdate(\(jsString(text)), \(base.map(jsString) ?? "null"))")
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
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        let sameServer = serverURL.map { $0.scheme == url.scheme && $0.host == url.host && $0.port == url.port } ?? false
        if url.scheme == scheme || sameServer || url.scheme == "about" || url.scheme == "blob" { return decisionHandler(.allow) }
        if ["http", "https", "mailto"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }

    // 网页进程崩了就重载
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { reloadContent() }

    // 服务连不上时给个说明，而不是白屏
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard let server = serverURL else { return }
        let html = """
        <meta charset="utf-8"><body style="font:14px -apple-system,sans-serif;display:grid;place-items:center;height:90vh;color:#555">
        <div style="max-width:420px;line-height:1.6"><h3>连不上时段待办服务</h3><p>\(server.absoluteString)</p>
        <p>\(error.localizedDescription)</p><p>确认服务在运行、地址正确后按 ⌘R 重试，或在菜单「文件」里切回本机数据。</p></div>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // ---------- 菜单 ----------

    @objc func js(_ sender: NSMenuItem) {
        guard let code = sender.representedObject as? String else { return }
        webView.evaluateJavaScript("window.todoApp && window.todoApp.\(code)")
    }

    @objc func reloadPage(_ sender: Any?) {
        if serverURL != nil, webView.url?.scheme != "http", webView.url?.scheme != "https" { loadContent() } else { reloadContent() }
    }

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
        let connect = item("连接服务器…", #selector(connectServer(_:)))
        let local = item("使用本机数据", #selector(useLocalData(_:)))
        [connect, local].forEach { $0.target = self }
        add("文件", [
            item("新建任务", #selector(js(_:)), "n", js: "newTask()"),
            .separator(),
            item("导入…", #selector(js(_:)), "o", js: "importData()"),
            item("导出…", #selector(js(_:)), "e", js: "exportData()"),
            dataFolder,
            .separator(),
            connect,
            local,
            .separator(),
            item("关闭窗口", #selector(NSWindow.performClose(_:)), "w"),
        ])
        add("编辑", [
            // ⌘Z 统一交给页面：输入框里撤销文字，其它时候撤销任务改动
            item("撤销", #selector(js(_:)), "z", js: "smartUndo()"),
            item("重做", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("剪切", #selector(NSText.cut(_:)), "x"),
            item("拷贝", #selector(NSText.copy(_:)), "c"),
            item("粘贴", #selector(NSText.paste(_:)), "v"),
            item("全选", #selector(NSText.selectAll(_:)), "a"),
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
            item("报表", #selector(js(_:)), "3", js: "setView('report')"),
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

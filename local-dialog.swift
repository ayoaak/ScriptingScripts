import AppKit
import Foundation

// Native local input. The result is piped directly into the Python parent;
// it is never passed in a process argument or written to a log.
let app = NSApplication.shared
app.setActivationPolicy(.regular)
app.finishLaunching()
let args = CommandLine.arguments
let mode = args.count > 1 ? args[1] : "input"
let prompt = args.count > 2 ? args[2] : "请输入"
let alert = NSAlert()
alert.messageText = "Rex · Telegram 本机验证"
alert.informativeText = mode == "qr"
    ? "在已登录的手机 Telegram 中打开：设置 → 设备 → 连接桌面设备，扫描下方二维码并确认登录。\n二维码会自动更新。此窗口中的确定按钮用于关闭并取消扫码。"
    : prompt
alert.alertStyle = mode == "error" ? .warning : .informational
alert.addButton(withTitle: "确定")
var field: NSTextField? = nil
if mode == "qr" {
    let qrImage = NSImage(contentsOfFile: prompt)
    let side = qrImage?.size.width ?? 424
    let imageView = NSImageView(frame: NSRect(x: 0, y: 0, width: side, height: side))
    imageView.image = qrImage
    imageView.imageScaling = .scaleNone
    alert.accessoryView = imageView
}
if mode == "input" || mode == "secret" {
    alert.addButton(withTitle: "取消")
    let entry = mode == "secret"
        ? NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 420, height: 28))
        : NSTextField(frame: NSRect(x: 0, y: 0, width: 420, height: 28))
    entry.font = NSFont.systemFont(ofSize: 15)
    alert.accessoryView = entry
    alert.window.initialFirstResponder = entry
    field = entry
}
alert.window.title = "Rex · Telegram 本机验证"
alert.window.level = .floating
alert.window.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
alert.window.center()
alert.window.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
let response = alert.runModal()
let result: [String: Any] = [
    "cancelled": response != .alertFirstButtonReturn,
    "value": field?.stringValue ?? ""
]
if let data = try? JSONSerialization.data(withJSONObject: result),
   let text = String(data: data, encoding: .utf8) {
    print(text)
}

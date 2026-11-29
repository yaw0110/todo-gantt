// 画 1024×1024 的 App 图标：圆角底 + 三根甘特条 + 一条「现在」红线。用法：swift make-icon.swift out.png
import AppKit

let size = 1024.0
let img = NSImage(size: NSSize(width: size, height: size))
img.lockFocus()
let ctx = NSGraphicsContext.current!.cgContext
let inset = 100.0
let rect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
let bg = NSBezierPath(roundedRect: rect, xRadius: 185, yRadius: 185)
ctx.saveGState()
bg.addClip()
NSGradient(colors: [NSColor(srgbRed: 0.36, green: 0.47, blue: 0.98, alpha: 1), NSColor(srgbRed: 0.25, green: 0.31, blue: 0.80, alpha: 1)])!
    .draw(in: rect, angle: -90)
// 网格竖线
NSColor(white: 1, alpha: 0.13).setFill()
for i in 1..<5 { NSBezierPath(rect: CGRect(x: rect.minX + Double(i) * rect.width / 5, y: rect.minY, width: 6, height: rect.height)).fill() }
// 三根条
let bars: [(Double, Double, Double, NSColor)] = [
    (0.12, 0.62, 0.68, .white),
    (0.34, 0.86, 0.47, NSColor(srgbRed: 1, green: 0.84, blue: 0.45, alpha: 1)),
    (0.22, 0.58, 0.26, NSColor(srgbRed: 0.55, green: 0.93, blue: 0.80, alpha: 1)),
]
for (x0, x1, y, color) in bars {
    color.setFill()
    let r = CGRect(x: rect.minX + rect.width * x0, y: rect.minY + rect.height * y - 52, width: rect.width * (x1 - x0), height: 104)
    NSBezierPath(roundedRect: r, xRadius: 52, yRadius: 52).fill()
}
// 现在线
NSColor(srgbRed: 1, green: 0.35, blue: 0.38, alpha: 1).setFill()
NSBezierPath(roundedRect: CGRect(x: rect.minX + rect.width * 0.5 - 9, y: rect.minY + 70, width: 18, height: rect.height - 140), xRadius: 9, yRadius: 9).fill()
NSBezierPath(ovalIn: CGRect(x: rect.minX + rect.width * 0.5 - 30, y: rect.maxY - 120, width: 60, height: 60)).fill()
ctx.restoreGState()
img.unlockFocus()

let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))

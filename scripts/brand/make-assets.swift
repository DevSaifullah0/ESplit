// Generates every shipping raster for the ESplit brand mark: app icons (iOS,
// Android) and the launch-screen coin (iOS @1x-@3x, Android densities). The
// mark is a coin split into two halves; src/ui/Logo.tsx draws the same
// geometry in-app, and src/ui/Splash.tsx continues the launch screen.
//
// Run from the repo root:  swift scripts/brand/make-assets.swift
import AppKit
import CoreGraphics

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
  CGColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
          blue: CGFloat(hex & 0xFF) / 255, alpha: a)
}

// Brand palette (keep in sync with src/theme/colors.ts `brand`).
let midnight = rgb(0x071C17), deepEmerald = rgb(0x103D32), gradTop = rgb(0x164A3C)
let softWhite = rgb(0xF5F7F4), mint = rgb(0x35C98A), champagne = rgb(0xC5A46D)

/// Split coin of diameter `d` centred at `c`; same proportions as LogoMark (gap = 8% of size).
func drawCoin(_ ctx: CGContext, center c: CGPoint, d: CGFloat) {
  let g = d * 0.08, r = d / 2 - g / 2
  for (side, color) in [(CGFloat(-1), softWhite), (CGFloat(1), mint)] {
    let cx = c.x + side * g / 2
    let p = CGMutablePath()
    p.move(to: CGPoint(x: cx, y: c.y + r))
    // Left half sweeps through 180°, right half through 0°.
    p.addArc(center: CGPoint(x: cx, y: c.y), radius: r, startAngle: .pi / 2, endAngle: -.pi / 2, clockwise: side > 0)
    p.closeSubpath()
    ctx.setFillColor(color)
    ctx.addPath(p)
    ctx.fillPath()
  }
}

enum Shape { case square, rounded, circle, none }

func render(_ px: Int, bg: Bool, shape: Shape, coin: CGFloat, to path: String, rule: Bool = false) {
  let ctx = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  let full = CGRect(x: 0, y: 0, width: px, height: px)
  let size = CGFloat(px)
  if bg {
    ctx.saveGState()
    switch shape {
    case .square: ctx.addRect(full)
    case .rounded: ctx.addPath(CGPath(roundedRect: full, cornerWidth: size * 0.22, cornerHeight: size * 0.22, transform: nil))
    case .circle: ctx.addEllipse(in: full)
    case .none: break
    }
    ctx.clip()
    let grad = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!, colors: [gradTop, deepEmerald, midnight] as CFArray,
                          locations: [0, 0.55, 1])!
    ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: size), end: CGPoint(x: size, y: 0), options: [])
    ctx.restoreGState()
  }
  drawCoin(ctx, center: CGPoint(x: size / 2, y: size / 2), d: coin)
  if rule {
    // A short champagne rule under the coin: the brand accent, used sparingly.
    ctx.setFillColor(champagne)
    let w = coin * 0.32, h = max(2, coin * 0.035)
    ctx.addPath(CGPath(roundedRect: CGRect(x: (size - w) / 2, y: size / 2 - coin / 2 - coin * 0.16 - h, width: w, height: h),
                       cornerWidth: h / 2, cornerHeight: h / 2, transform: nil))
    ctx.fillPath()
  }
  let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
  try! FileManager.default.createDirectory(atPath: (path as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
  print("wrote", path)
}

// iOS app icon: single 1024 universal image, opaque, system applies the mask.
render(1024, bg: true, shape: .square, coin: 520, to: "ios/ESplit/Images.xcassets/AppIcon.appiconset/AppIcon-1024.png", rule: true)

// Launch coin: 96 x 96 pt on the deep emerald launch background (same in light and dark).
for scale in [1, 2, 3] {
  let suffix = scale == 1 ? "" : "@\(scale)x"
  for name in ["light", "dark"] {
    render(96 * scale, bg: false, shape: .none, coin: CGFloat(96 * scale),
           to: "ios/ESplit/Images.xcassets/SplashMark.imageset/splash-\(name)\(suffix).png")
  }
}

// Android launcher icons (legacy square + round).
let densities: [(String, Int)] = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]
for (d, px) in densities {
  let base = "android/app/src/main/res/mipmap-\(d)"
  render(px, bg: true, shape: .rounded, coin: CGFloat(px) * 0.5, to: "\(base)/ic_launcher.png", rule: true)
  render(px, bg: true, shape: .circle, coin: CGFloat(px) * 0.46, to: "\(base)/ic_launcher_round.png", rule: true)
}
// Launch coin (96dp, pre-12 layer-list) and the Android 12+ splash icon
// (288dp canvas; only the inner 192dp circle shows, so the coin is 96dp).
let dpScale: [(String, CGFloat)] = [("mdpi", 1), ("hdpi", 1.5), ("xhdpi", 2), ("xxhdpi", 3), ("xxxhdpi", 4)]
for (d, f) in dpScale {
  for dir in ["drawable-\(d)", "drawable-night-\(d)"] {
    render(Int(96 * f), bg: false, shape: .none, coin: 96 * f, to: "android/app/src/main/res/\(dir)/splash_mark.png")
    render(Int(288 * f), bg: false, shape: .none, coin: 96 * f, to: "android/app/src/main/res/\(dir)/splash_icon.png")
  }
}

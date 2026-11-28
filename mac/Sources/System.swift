// The Mac pieces Morph uses: the clipboard, the app in front, pressing ⌘V, and global shortcuts.
import AppKit
import ApplicationServices
import Carbon

enum Clip {
    static let own = NSPasteboard.PasteboardType("dev.morph.own")
    static var pb: NSPasteboard { NSPasteboard.general }

    /// Goes up by one with every copy, in any app. Looking at it reads nothing.
    static func changeCount() -> Int { pb.changeCount }
    /// The formats on the clipboard (names only, no content).
    static func types() -> [String] { (pb.types ?? []).map { $0.rawValue } }

    /// What was copied, as HTML and text. Apps that only offer RTF (Notes, TextEdit, Pages) are read as HTML too.
    static func read() -> [String: Any] {
        let t = types()
        var html = pb.string(forType: .html) ?? ""
        if html.isEmpty, let rtf = pb.data(forType: .rtf) ?? pb.data(forType: .rtfd), rtf.count < 5_000_000,
           let a = NSAttributedString(rtf: rtf, documentAttributes: nil) ?? NSAttributedString(rtfd: rtf, documentAttributes: nil) {
            html = Clip.html(from: a)
        }
        let text = pb.string(forType: .string) ?? ""
        return ["types": t, "text": String(text.prefix(2_000_000)), "html": String(html.prefix(5_000_000))]
    }

    /// Plain HTML from formatted text (what Notes, TextEdit and Pages copy): paragraphs, lists, bold, italic,
    /// underline, strike-through, code and links. (The Mac's own HTML export puts formatting in CSS classes.)
    static func html(from a: NSAttributedString) -> String {
        let ns = a.string as NSString
        let esc = { (t: String) -> String in t.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;") }
        var out = ""
        var list: String? = nil // "ul" or "ol" while inside a list
        ns.enumerateSubstrings(in: NSRange(location: 0, length: ns.length), options: [.byParagraphs]) { _, range, _, _ in
            var body = ""
            a.enumerateAttributes(in: range, options: []) { attrs, r, _ in
                var t = esc(ns.substring(with: r))
                if let f = attrs[.font] as? NSFont {
                    let tr = f.fontDescriptor.symbolicTraits
                    let fm = NSFontManager.shared.traits(of: f)
                    // Bold or italic by the font, or drawn bold (a thicker outline) when the font has no bold face.
                    let bold = tr.contains(.bold) || fm.contains(.boldFontMask) || (attrs[.strokeWidth] as? Double ?? 0) < 0
                    if tr.contains(.monoSpace) || fm.contains(.fixedPitchFontMask) { t = "<code>" + t + "</code>" }
                    if tr.contains(.italic) || fm.contains(.italicFontMask) || (attrs[.obliqueness] as? Double ?? 0) > 0 { t = "<i>" + t + "</i>" }
                    if bold { t = "<b>" + t + "</b>" }
                }
                if (attrs[.underlineStyle] as? Int ?? 0) != 0 && attrs[.link] == nil { t = "<u>" + t + "</u>" }
                if (attrs[.strikethroughStyle] as? Int ?? 0) != 0 { t = "<s>" + t + "</s>" }
                if let l = attrs[.link] { let u = (l as? URL)?.absoluteString ?? (l as? String) ?? ""; if !u.isEmpty { t = "<a href=\"" + esc(u) + "\">" + t + "</a>" } }
                body += t
            }
            let style = range.length > 0 ? a.attribute(.paragraphStyle, at: range.location, effectiveRange: nil) as? NSParagraphStyle : nil
            if let tl = style?.textLists.last {
                let kind = tl.markerFormat.rawValue.contains("decimal") ? "ol" : "ul"
                if list != kind { if let l = list { out += "</\(l)>" }; out += "<\(kind)>"; list = kind }
                // The list marker is part of the text ("\t•\t"): leave it out.
                if let m = body.range(of: #"^\t[^\t]*\t"#, options: .regularExpression) { body.removeSubrange(m) }
                out += "<li>" + body + "</li>"
            } else {
                if let l = list { out += "</\(l)>"; list = nil }
                if !body.trimmingCharacters(in: .whitespaces).isEmpty { out += "<p>" + body + "</p>" }
            }
        }
        if let l = list { out += "</\(l)>" }
        return out
    }

    /// Puts both versions on the clipboard: HTML (and RTF made from it, for Mac apps that prefer RTF) and plain text,
    /// marked as Morph's own so it is never taken for a new copy.
    static func write(html: String, text: String) -> Bool {
        let item = NSPasteboardItem()
        var ok = true
        if !html.isEmpty { ok = item.setString(html, forType: .html) && ok }
        if !text.isEmpty { ok = item.setString(text, forType: .string) && ok }
        // RTF (for Mac apps that prefer it) is made only when an app asks for it: making it takes WebKit, which is
        // slow for a big table, and most apps take the HTML or the text.
        if !html.isEmpty && html.utf8.count < 2_000_000 {
            RTFProvider.shared.html = html
            item.setDataProvider(RTFProvider.shared, forTypes: [.rtf])
        }
        item.setData(Data(), forType: own)
        item.setString(Bundle.main.bundleIdentifier ?? "dev.morph.app", forType: NSPasteboard.PasteboardType("org.nspasteboard.source"))
        pb.clearContents()
        return pb.writeObjects([item]) && ok && (!html.isEmpty || !text.isEmpty)
    }

    /// RTF from HTML, the moment an app asks for it.
    static func rtf(from html: String) -> Data? {
        // WebKit reads the HTML; a big table can take it longer than its own short default time limit.
        guard let a = try? NSAttributedString(data: Data(html.utf8), options: [.documentType: NSAttributedString.DocumentType.html, .characterEncoding: String.Encoding.utf8.rawValue, .timeout: 30], documentAttributes: nil) else {
            Log.write("[morph] could not make RTF from a \(html.utf8.count / 1024) KB copy; apps get HTML and text")
            return nil
        }
        return try? a.data(from: NSRange(location: 0, length: a.length), documentAttributes: [.documentType: NSAttributedString.DocumentType.rtf])
    }
}

final class RTFProvider: NSObject, NSPasteboardItemDataProvider {
    static let shared = RTFProvider()
    var html = ""
    func pasteboard(_ pasteboard: NSPasteboard?, item: NSPasteboardItem, provideDataForType type: NSPasteboard.PasteboardType) {
        guard type == .rtf else { return }
        let make = { Clip.rtf(from: self.html) }
        // AppKit asks on the main thread; WebKit's HTML reader needs it.
        let data = Thread.isMainThread ? make() : DispatchQueue.main.sync(execute: make)
        if let d = data { item.setData(d, forType: .rtf) }
    }
    func pasteboardFinishedWithDataProvider(_ pasteboard: NSPasteboard) {}
}

enum Front {
    /// The app in front: its bundle id, its name, and the title of its front window (the title needs Accessibility;
    /// without it, the title is empty and Morph goes by the app alone).
    static func now() -> [String: String] {
        guard let app = NSWorkspace.shared.frontmostApplication else { return [:] }
        var title = ""
        if AXIsProcessTrusted() {
            let ax = AXUIElementCreateApplication(app.processIdentifier)
            AXUIElementSetMessagingTimeout(ax, 0.25)
            var win: CFTypeRef?
            if AXUIElementCopyAttributeValue(ax, kAXFocusedWindowAttribute as CFString, &win) == .success, let w = win, CFGetTypeID(w) == AXUIElementGetTypeID() {
                var t: CFTypeRef?
                if AXUIElementCopyAttributeValue(w as! AXUIElement, kAXTitleAttribute as CFString, &t) == .success, let s = t as? String { title = String(s.prefix(300)) }
            }
        }
        return ["app": app.bundleIdentifier ?? app.localizedName ?? "", "name": app.localizedName ?? "", "title": title]
    }
}

enum Keys {
    /// Presses ⌘V in the app in front. Needs Accessibility; false without it.
    static func pasteCommandV() -> Bool {
        guard AXIsProcessTrusted() else { return false }
        let src = CGEventSource(stateID: .combinedSessionState)
        let v = CGKeyCode(kVK_ANSI_V)
        guard let down = CGEvent(keyboardEventSource: src, virtualKey: v, keyDown: true),
              let up = CGEvent(keyboardEventSource: src, virtualKey: v, keyDown: false) else { return false }
        down.flags = .maskCommand
        up.flags = .maskCommand
        down.post(tap: .cgSessionEventTap)
        up.post(tap: .cgSessionEventTap)
        return true
    }
}

/// Global shortcuts (Carbon hot keys: they need no permission).
final class Hotkeys {
    static let shared = Hotkeys()
    var onPress: ((String) -> Void)?
    private var refs: [EventHotKeyRef] = []
    private var ids: [UInt32: String] = [:]
    private var installed = false

    private func install() {
        guard !installed else { return }
        installed = true
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, event, _ -> OSStatus in
            var hk = EventHotKeyID()
            let st = GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &hk)
            if st == noErr, let id = Hotkeys.shared.ids[hk.id] { DispatchQueue.main.async { Hotkeys.shared.onPress?(id) } }
            return noErr
        }, 1, &spec, nil, nil)
    }

    /// Registers these shortcuts instead of the current ones. Returns the ids another app already holds.
    func set(_ list: [(String, String)]) -> [String] {
        install()
        refs.forEach { UnregisterEventHotKey($0) }
        refs = []
        ids = [:]
        var failed: [String] = []
        for (n, (id, accel)) in list.prefix(10).enumerated() {
            guard let (code, mods) = Hotkeys.parse(accel) else { failed.append(id); continue }
            var ref: EventHotKeyRef?
            let hid = EventHotKeyID(signature: OSType(0x4D52_5048), id: UInt32(n + 1)) // "MRPH"
            let st = RegisterEventHotKey(code, mods, hid, GetApplicationEventTarget(), 0, &ref)
            if st == noErr, let r = ref { refs.append(r); ids[UInt32(n + 1)] = id } else { failed.append(id) }
        }
        return failed
    }

    /// "<Control><Alt>v" → key code and Carbon modifiers.
    static func parse(_ accel: String) -> (UInt32, UInt32)? {
        var mods: UInt32 = 0
        var rest = accel
        let names: [(String, Int)] = [("<Control>", controlKey), ("<Alt>", optionKey), ("<Shift>", shiftKey), ("<Super>", cmdKey)]
        var changed = true
        while changed {
            changed = false
            for (n, m) in names where rest.hasPrefix(n) { mods |= UInt32(m); rest.removeFirst(n.count); changed = true }
        }
        guard mods != 0, let code = keyCodes[rest.lowercased()] else { return nil }
        return (UInt32(code), mods)
    }
    static let keyCodes: [String: Int] = [
        "a": kVK_ANSI_A, "b": kVK_ANSI_B, "c": kVK_ANSI_C, "d": kVK_ANSI_D, "e": kVK_ANSI_E, "f": kVK_ANSI_F, "g": kVK_ANSI_G,
        "h": kVK_ANSI_H, "i": kVK_ANSI_I, "j": kVK_ANSI_J, "k": kVK_ANSI_K, "l": kVK_ANSI_L, "m": kVK_ANSI_M, "n": kVK_ANSI_N,
        "o": kVK_ANSI_O, "p": kVK_ANSI_P, "q": kVK_ANSI_Q, "r": kVK_ANSI_R, "s": kVK_ANSI_S, "t": kVK_ANSI_T, "u": kVK_ANSI_U,
        "v": kVK_ANSI_V, "w": kVK_ANSI_W, "x": kVK_ANSI_X, "y": kVK_ANSI_Y, "z": kVK_ANSI_Z,
        "0": kVK_ANSI_0, "1": kVK_ANSI_1, "2": kVK_ANSI_2, "3": kVK_ANSI_3, "4": kVK_ANSI_4, "5": kVK_ANSI_5, "6": kVK_ANSI_6,
        "7": kVK_ANSI_7, "8": kVK_ANSI_8, "9": kVK_ANSI_9,
        "f1": kVK_F1, "f2": kVK_F2, "f3": kVK_F3, "f4": kVK_F4, "f5": kVK_F5, "f6": kVK_F6, "f7": kVK_F7, "f8": kVK_F8,
        "f9": kVK_F9, "f10": kVK_F10, "f11": kVK_F11, "f12": kVK_F12,
    ]
}

/// The Mac's permissions Morph needs, and where to change them.
enum Permissions {
    /// Reading what other apps copied (macOS 15.4 and newer may ask first): allow, ask, deny, default or none.
    static func pasteAccess() -> String {
        #if compiler(>=6.1)
        if #available(macOS 15.4, *) {
            switch NSPasteboard.general.accessBehavior {
            case .alwaysAllow: return "allow"
            case .ask: return "ask"
            case .alwaysDeny: return "deny"
            case .default: return "default"
            @unknown default: return "default"
            }
        }
        #endif
        return "none"
    }
    /// Opens the right page of System Settings. For Accessibility, the Mac first adds Morph to the list and asks.
    static func open(_ what: String) {
        var url = "x-apple.systempreferences:com.apple.preference.security?Privacy"
        if what == "ax" {
            if !AXIsProcessTrusted() {
                let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
                _ = AXIsProcessTrustedWithOptions(opts)
            }
            url = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
        } else if what == "paste" {
            url = "x-apple.systempreferences:com.apple.preference.security?Privacy_Pasteboard"
        }
        if let u = URL(string: url) { NSWorkspace.shared.open(u) }
    }
}

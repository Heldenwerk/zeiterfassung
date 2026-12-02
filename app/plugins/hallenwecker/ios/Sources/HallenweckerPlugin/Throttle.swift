import Foundation

// Höchstens eine Erinnerung pro Ort und Art (Ankunft/Abfahrt) in 30 Minuten, sonst nervt GPS-Zittern am Rand
enum Throttle {
    static let pause: TimeInterval = 30 * 60

    static func shouldNotify(last: Date?, now: Date) -> Bool {
        guard let last = last else { return true }
        return now.timeIntervalSince(last) >= pause
    }
}

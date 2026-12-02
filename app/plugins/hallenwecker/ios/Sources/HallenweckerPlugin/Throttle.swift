import Foundation

// Höchstens eine Erinnerung pro Ort und Art (Ankunft/Abfahrt) in 30 Minuten, sonst nervt GPS-Zittern am Rand
enum Throttle {
    static let pause: TimeInterval = 30 * 60

    static func shouldNotify(last: Date?, now: Date) -> Bool {
        guard let last = last else { return true }
        return now.timeIntervalSince(last) >= pause
    }

    // Einstempeln nur morgens (5:00 bis 8:59), Feierabend nur 14:00 bis 21:59: tagsüber fährt man eingestempelt zur Baustelle
    static func inWindow(kind: String, minuteOfDay: Int) -> Bool {
        if kind == "arrive" { return minuteOfDay >= 5 * 60 && minuteOfDay < 9 * 60 }
        return minuteOfDay >= 14 * 60 && minuteOfDay < 22 * 60
    }

    static func minuteOfDay(_ d: Date) -> Int {
        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
        return (c.hour ?? 0) * 60 + (c.minute ?? 0)
    }
}

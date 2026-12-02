// Prüft die Erinnerungs-Sperre (gleiche drei Fälle wie ThrottleTest auf Android).
// Läuft im CI ohne Capacitor: swiftc Throttle.swift main.swift
import Foundation

let t = Date(timeIntervalSince1970: 1_764_000_000)
precondition(Throttle.shouldNotify(last: nil, now: t), "erste Erinnerung kommt")
precondition(!Throttle.shouldNotify(last: t, now: t.addingTimeInterval(29 * 60)), "nach 29 Minuten keine")
precondition(Throttle.shouldNotify(last: t, now: t.addingTimeInterval(30 * 60)), "nach 30 Minuten wieder")
// Einstempeln nur 5:00 bis 8:59, Feierabend nur 14:00 bis 21:59 (Minuten seit Mitternacht)
let m = { (h: Int, min: Int) in h * 60 + min }
precondition(!Throttle.inWindow(kind: "arrive", minuteOfDay: m(4, 59)), "Ankunft 4:59 nein")
precondition(Throttle.inWindow(kind: "arrive", minuteOfDay: m(5, 0)), "Ankunft 5:00 ja")
precondition(Throttle.inWindow(kind: "arrive", minuteOfDay: m(8, 59)), "Ankunft 8:59 ja")
precondition(!Throttle.inWindow(kind: "arrive", minuteOfDay: m(9, 0)), "Ankunft 9:00 nein")
precondition(!Throttle.inWindow(kind: "leave", minuteOfDay: m(13, 59)), "Abfahrt 13:59 nein")
precondition(Throttle.inWindow(kind: "leave", minuteOfDay: m(14, 0)), "Abfahrt 14:00 ja")
precondition(Throttle.inWindow(kind: "leave", minuteOfDay: m(21, 59)), "Abfahrt 21:59 ja")
precondition(!Throttle.inWindow(kind: "leave", minuteOfDay: m(22, 0)), "Abfahrt 22:00 nein")
precondition(!Throttle.inWindow(kind: "leave", minuteOfDay: m(7, 0)), "Abfahrt 7:00 nein")
print("Throttle ok")

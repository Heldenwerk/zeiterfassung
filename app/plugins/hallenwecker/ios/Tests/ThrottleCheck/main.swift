// Prüft die Erinnerungs-Sperre (gleiche drei Fälle wie ThrottleTest auf Android).
// Läuft im CI ohne Capacitor: swiftc Throttle.swift main.swift
import Foundation

let t = Date(timeIntervalSince1970: 1_764_000_000)
precondition(Throttle.shouldNotify(last: nil, now: t), "erste Erinnerung kommt")
precondition(!Throttle.shouldNotify(last: t, now: t.addingTimeInterval(29 * 60)), "nach 29 Minuten keine")
precondition(Throttle.shouldNotify(last: t, now: t.addingTimeInterval(30 * 60)), "nach 30 Minuten wieder")
print("Throttle ok")

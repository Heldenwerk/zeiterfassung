import CoreLocation
import Foundation
import UIKit
import UserNotifications

// Überwacht die Stempelorte als Regionen. Läuft auch, wenn iOS die App nur im Hintergrund für ein Ortsereignis startet,
// darum startet AppDelegate ihn (RegionMonitor.shared.start()) und nicht erst die Web-Seite. Es geht nichts an einen Server.
public final class RegionMonitor: NSObject, CLLocationManagerDelegate, UNUserNotificationCenterDelegate {
    public static let shared = RegionMonitor()

    static let maxRegions = 20   // iOS-Grenze pro App
    private let manager = CLLocationManager()
    private let defaults = UserDefaults(suiteName: "hallenwecker") ?? .standard
    private var authWaiters: [() -> Void] = []

    // Antippen einer Erinnerung: Plugin reicht es als reminderTap an die Seite weiter
    var onTap: ((String) -> Void)?

    override private init() {
        super.init()
        manager.delegate = self
    }

    public func start() {
        UNUserNotificationCenter.current().delegate = self
    }

    // MARK: Speicher (bleibt auf dem Gerät)

    private var places: [[String: Any]] {
        get { (try? JSONSerialization.jsonObject(with: defaults.data(forKey: "places") ?? Data("[]".utf8))) as? [[String: Any]] ?? [] }
        set { defaults.set(try? JSONSerialization.data(withJSONObject: newValue), forKey: "places") }
    }
    private var clockedIn: [String: Bool] {
        get { defaults.dictionary(forKey: "clockedIn") as? [String: Bool] ?? [:] }
        set { defaults.set(newValue, forKey: "clockedIn") }
    }
    private var texts: [String: String] {
        get { defaults.dictionary(forKey: "texts") as? [String: String] ?? [:] }
        set { defaults.set(newValue, forKey: "texts") }
    }

    // MARK: Schnittstelle fürs Plugin

    func setPlaces(_ list: [[String: Any]]) {
        places = list
        for r in manager.monitoredRegions { manager.stopMonitoring(for: r) }
        // mehr als 20 Orte: die ersten 20
        for p in list.prefix(Self.maxRegions) {
            guard let id = p["id"] as? String, let lat = (p["lat"] as? NSNumber)?.doubleValue, let lng = (p["lng"] as? NSNumber)?.doubleValue else { continue }
            let r = max((p["r"] as? NSNumber)?.doubleValue ?? 100, 100)
            let region = CLCircularRegion(center: CLLocationCoordinate2D(latitude: lat, longitude: lng), radius: min(r, manager.maximumRegionMonitoringDistance), identifier: id)
            region.notifyOnEntry = true
            region.notifyOnExit = true
            manager.startMonitoring(for: region)
        }
    }

    func setState(clockedIn: [String: Bool], texts: [String: String]) {
        self.clockedIn = clockedIn
        self.texts = texts
        // inzwischen eingestempelt: geplante Ankunfts-Erinnerungen dieser Firma streichen
        let ids = places.filter { clockedIn[$0["firmId"] as? String ?? ""] == true }.compactMap { $0["id"] as? String }.map { "\($0):arrive" }
        if !ids.isEmpty { UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ids) }
    }

    func disable() {
        for r in manager.monitoredRegions { manager.stopMonitoring(for: r) }
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
        for k in ["places", "clockedIn", "texts", "last"] { defaults.removeObject(forKey: k) }
    }

    func locationState() -> String {
        switch manager.authorizationStatus {
        case .authorizedAlways: return "always"
        case .authorizedWhenInUse: return "whenInUse"
        default: return "denied"
        }
    }

    func notificationState(_ done: @escaping (String) -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { s in
            let ok = s.authorizationStatus == .authorized || s.authorizationStatus == .provisional
            done(ok ? "granted" : "denied")
        }
    }

    // erst „beim Verwenden“, dann „immer“, dann Benachrichtigungen
    func requestPermissions(_ done: @escaping () -> Void) {
        DispatchQueue.main.async {
            switch self.manager.authorizationStatus {
            case .notDetermined:
                self.waitForAuth { self.requestAlways(done) }
                self.manager.requestWhenInUseAuthorization()
            case .authorizedWhenInUse:
                self.requestAlways(done)
            default:
                self.requestNotifications(done)
            }
        }
    }

    private func requestAlways(_ done: @escaping () -> Void) {
        guard manager.authorizationStatus == .authorizedWhenInUse else { return requestNotifications(done) }
        // iOS zeigt die Frage nach „Immer“ nur einmal. Kommt keine Abfrage, ändert sich nichts und kein Rückruf kommt:
        // dann nach kurzer Zeit weiter, sonst wenn die App nach der Abfrage wieder aktiv ist.
        var finished = false
        let finish = { if !finished { finished = true; self.requestNotifications(done) } }
        var asked = false
        let resign = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in asked = true }
        let active = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in if asked { finish() } }
        manager.requestAlwaysAuthorization()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { if !asked { finish() } }
        DispatchQueue.main.asyncAfter(deadline: .now() + 120) { finish() }
        waitForAuth { finish() }
        // Beobachter nach dem Ende wieder lösen
        DispatchQueue.main.asyncAfter(deadline: .now() + 121) {
            NotificationCenter.default.removeObserver(resign)
            NotificationCenter.default.removeObserver(active)
        }
    }

    private func requestNotifications(_ done: @escaping () -> Void) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in
            DispatchQueue.main.async {
                self.setPlaces(self.places)   // mit neuer Berechtigung neu anmelden
                done()
            }
        }
    }

    private func waitForAuth(_ fn: @escaping () -> Void) { authWaiters.append(fn) }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager.authorizationStatus != .notDetermined else { return }
        let waiting = authWaiters
        authWaiters = []
        waiting.forEach { $0() }
    }

    // MARK: Regionen

    public func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) { handle(region.identifier, kind: "arrive") }
    public func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) { handle(region.identifier, kind: "leave") }

    // iOS kennt kein „Verweilen“: die Ankunfts-Erinnerung kommt mit 3 Minuten Vorlauf und wird gestrichen,
    // wenn man vorher wieder wegfährt oder einstempelt
    static let arriveDelay: TimeInterval = 3 * 60

    private func handle(_ id: String, kind: String) {
        if kind == "leave" {
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["\(id):arrive"])
            // nur vorbeigefahren (raus, bevor die Erinnerung kam): Sperre für die Ankunft wieder aufheben
            var last = defaults.dictionary(forKey: "last") as? [String: Double] ?? [:]
            if let t = last["\(id):arrive"], Date().timeIntervalSince1970 - t < Self.arriveDelay {
                last["\(id):arrive"] = nil
                defaults.set(last, forKey: "last")
            }
        }
        guard let p = places.first(where: { ($0["id"] as? String) == id }) else { return }
        let firmId = p["firmId"] as? String ?? ""
        let isIn = clockedIn[firmId] ?? false
        if (kind == "arrive") == isIn { return }   // Ankunft, aber schon eingestempelt, oder Abfahrt ohne Einstempeln
        let key = "\(id):\(kind)"
        var last = defaults.dictionary(forKey: "last") as? [String: Double] ?? [:]
        let now = Date()
        let delay = kind == "arrive" ? Self.arriveDelay : 0
        // Zeitfenster gilt für den Moment, in dem die Mitteilung erscheint
        guard Throttle.inWindow(kind: kind, minuteOfDay: Throttle.minuteOfDay(now.addingTimeInterval(delay))) else { return }
        guard Throttle.shouldNotify(last: last[key].map { Date(timeIntervalSince1970: $0) }, now: now) else { return }
        last[key] = now.timeIntervalSince1970
        defaults.set(last, forKey: "last")

        let fallback = kind == "arrive" ? "{p}: Einstempeln?" : "{p}: Feierabend stempeln?"
        let content = UNMutableNotificationContent()
        content.title = p["firmName"] as? String ?? ""
        content.body = (texts[kind] ?? fallback).replacingOccurrences(of: "{p}", with: p["name"] as? String ?? "")
        content.sound = .default
        content.userInfo = ["firmId": firmId]
        let trigger = delay > 0 ? UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false) : nil
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: key, content: content, trigger: trigger))
    }

    // MARK: Benachrichtigungen

    public func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }

    public func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        if let firmId = response.notification.request.content.userInfo["firmId"] as? String {
            if let tap = onTap { tap(firmId) } else { pendingTap = firmId }
        }
        completionHandler()
    }

    // Antippen beim Kaltstart, bevor das Plugin geladen ist
    var pendingTap: String?
}

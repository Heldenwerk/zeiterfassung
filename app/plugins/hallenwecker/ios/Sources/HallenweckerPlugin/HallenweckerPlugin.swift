import Capacitor
import Foundation

// Schnittstelle für die Web-App (native.js): setPlaces, setState, disable, Berechtigungen, Ereignis reminderTap
@objc(HallenweckerPlugin)
public class HallenweckerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HallenweckerPlugin"
    public let jsName = "Hallenwecker"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setPlaces", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise)
    ]

    private let monitor = RegionMonitor.shared

    override public func load() {
        monitor.start()
        monitor.onTap = { [weak self] firmId in self?.notifyListeners("reminderTap", data: ["firmId": firmId], retainUntilConsumed: true) }
        if let firmId = monitor.pendingTap {
            monitor.pendingTap = nil
            notifyListeners("reminderTap", data: ["firmId": firmId], retainUntilConsumed: true)
        }
    }

    @objc func setPlaces(_ call: CAPPluginCall) {
        let places = call.getArray("places", JSObject.self) ?? []
        DispatchQueue.main.async {
            self.monitor.setPlaces(places.map { $0 as [String: Any] })
            call.resolve()
        }
    }

    @objc func setState(_ call: CAPPluginCall) {
        let clockedIn = (call.getObject("clockedIn") ?? [:]).compactMapValues { $0 as? Bool }
        let texts = (call.getObject("texts") ?? [:]).compactMapValues { $0 as? String }
        monitor.setState(clockedIn: clockedIn, texts: texts)
        call.resolve()
    }

    @objc func disable(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.monitor.disable()
            call.resolve()
        }
    }

    @objc override public func checkPermissions(_ call: CAPPluginCall) {
        resolveState(call)
    }

    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        monitor.requestPermissions { self.resolveState(call) }
    }

    private func resolveState(_ call: CAPPluginCall) {
        let location = monitor.locationState()
        monitor.notificationState { notifications in
            call.resolve(["location": location, "notifications": notifications])
        }
    }
}

import Capacitor
import CoreLocation
import Foundation

/// Records the running trip's route with the screen locked or another app in front.
/// "While using the app" is enough: the recording starts from the open app and iOS shows its blue location sign.
/// Same calls and the same point file as the Android recorder (TripRecorderPlugin.java). See src/services/tripRecorder.ts.
@objc(TripRecorderPlugin)
public class TripRecorderPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "TripRecorderPlugin"
    public let jsName = "TripRecorder"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPoints", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "discard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "askNotifications", returnType: CAPPluginReturnPromise)
    ]

    private static let maxTripSeconds: TimeInterval = 12 * 60 * 60
    private static let heartbeatSeconds: TimeInterval = 30
    private static let minMoveMetres: CLLocationDistance = 10
    private static let maxAccuracyMetres: CLLocationAccuracy = 100

    // Used on the main thread only.
    private var manager: CLLocationManager?
    private var tripId: String?
    private var startedAt = Date()
    private var lastSaved: CLLocation?

    // MARK: calls from the page

    @objc func start(_ call: CAPPluginCall) {
        guard let id = call.getString("tripId"), Self.isSafeId(id), let startedMs = call.getDouble("startedAt") else {
            call.reject("tripId and startedAt are needed", "BAD_CALL")
            return
        }
        let started = Date(timeIntervalSince1970: startedMs / 1000)
        guard Date().timeIntervalSince(started) <= Self.maxTripSeconds else {
            call.reject("The trip is too old to record", "TOO_LONG")
            return
        }
        DispatchQueue.main.async {
            let m = self.manager ?? CLLocationManager()
            guard Self.isAllowed(m) else {
                call.reject("Location permission denied", "NO_PERMISSION")
                return
            }
            if self.manager != nil && self.tripId == id {
                call.resolve()
                return
            }
            Self.deleteFiles(except: id)
            self.tripId = id
            self.startedAt = started
            self.lastSaved = nil
            m.delegate = self
            m.desiredAccuracy = kCLLocationAccuracyBestForNavigation
            m.distanceFilter = kCLDistanceFilterNone
            m.activityType = .automotiveNavigation
            m.pausesLocationUpdatesAutomatically = false
            m.allowsBackgroundLocationUpdates = true
            m.showsBackgroundLocationIndicator = true
            m.startUpdatingLocation()
            self.manager = m
            call.resolve()
        }
    }

    @objc func getPoints(_ call: CAPPluginCall) {
        guard let id = call.getString("tripId"), Self.isSafeId(id) else {
            call.reject("tripId is needed", "BAD_CALL")
            return
        }
        let after = max(0, call.getInt("after") ?? 0)
        DispatchQueue.main.async {
            var points: [JSObject] = []
            var next = 0
            if let data = try? Data(contentsOf: Self.file(id)) {
                let lines = data.split(separator: 0x0A, omittingEmptySubsequences: false).dropLast(data.last == 0x0A ? 1 : 0)
                next = lines.count
                for line in lines.dropFirst(after) {
                    // A half-written line from a killed app is skipped.
                    if let p = try? JSONSerialization.jsonObject(with: Data(line)) as? [String: Any],
                       let js = JSTypes.coerceDictionaryToJSObject(p) {
                        points.append(js)
                    }
                }
            }
            let m = self.manager ?? CLLocationManager()
            call.resolve([
                "points": points,
                "next": next,
                "recording": self.manager != nil && self.tripId == id,
                "locationOn": CLLocationManager.locationServicesEnabled(),
                "allowed": Self.isAllowed(m)
            ])
        }
    }

    @objc func discard(_ call: CAPPluginCall) {
        let id = call.getString("tripId")
        DispatchQueue.main.async {
            if id == nil || id == self.tripId {
                self.stop()
            }
            if let id = id {
                if Self.isSafeId(id) {
                    try? FileManager.default.removeItem(at: Self.file(id))
                }
            } else {
                Self.deleteFiles(except: nil)
            }
            call.resolve()
        }
    }

    /// iOS shows its own location sign; no notification is used.
    @objc func askNotifications(_ call: CAPPluginCall) {
        call.resolve()
    }

    // MARK: locations

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let id = tripId else { return }
        if Date().timeIntervalSince(startedAt) > Self.maxTripSeconds {
            // A trip nobody ended: stop using the location, the route up to here is kept.
            stop()
            return
        }
        for location in locations {
            save(location, tripId: id)
        }
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // No fix yet, or location is off: iOS keeps trying. The trip end marks the gap.
    }

    private func save(_ location: CLLocation, tripId id: String) {
        guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= Self.maxAccuracyMetres else { return }
        // iOS first hands over the last place it knew, which can be from before the trip.
        guard location.timestamp >= startedAt.addingTimeInterval(-10) else { return }
        if let last = lastSaved {
            let since = location.timestamp.timeIntervalSince(last.timestamp)
            // Standing still: one point every 30 s proves the recording is alive.
            if since <= 0 || (location.distance(from: last) < Self.minMoveMetres && since < Self.heartbeatSeconds) { return }
        }
        var point: [String: Any] = [
            "lat": (location.coordinate.latitude * 1e6).rounded() / 1e6,
            "lon": (location.coordinate.longitude * 1e6).rounded() / 1e6,
            "timestamp": Int64((location.timestamp.timeIntervalSince1970 * 1000).rounded()),
            "accuracy": (location.horizontalAccuracy * 10).rounded() / 10
        ]
        if location.speed >= 0 { point["speed"] = (location.speed * 10).rounded() / 10 }
        if location.course >= 0 { point["heading"] = location.course.rounded() }
        if Self.append(point, to: Self.file(id)) {
            lastSaved = location
        }
    }

    private func stop() {
        manager?.stopUpdatingLocation()
        manager?.allowsBackgroundLocationUpdates = false
        manager?.delegate = nil
        manager = nil
        tripId = nil
        lastSaved = nil
    }

    // MARK: the point file

    private static func isSafeId(_ id: String) -> Bool {
        return id.range(of: "^[A-Za-z0-9_-]{1,64}$", options: .regularExpression) != nil
    }

    private static func isAllowed(_ manager: CLLocationManager) -> Bool {
        return manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways
    }

    private static var folder: URL {
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("trip-recorder", isDirectory: true)
    }

    private static func file(_ id: String) -> URL {
        return folder.appendingPathComponent("\(id).jsonl")
    }

    private static func append(_ point: [String: Any], to url: URL) -> Bool {
        guard var line = try? JSONSerialization.data(withJSONObject: point) else { return false }
        line.append(0x0A)
        let fm = FileManager.default
        do {
            if !fm.fileExists(atPath: url.path) {
                try fm.createDirectory(at: folder, withIntermediateDirectories: true)
                // Writable while the phone is locked, and never copied to iCloud.
                var dir = folder
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try? dir.setResourceValues(values)
                try line.write(to: url, options: .completeFileProtectionUntilFirstUserAuthentication)
                return true
            }
            let handle = try FileHandle(forUpdating: url)
            defer { try? handle.close() }
            let end = try handle.seekToEnd()
            if end > 0 {
                try handle.seek(toOffset: end - 1)
                // Killed half-way through a line: start a new line, so only that one point is lost.
                if try handle.read(upToCount: 1)?.first != 0x0A {
                    line.insert(0x0A, at: 0)
                }
            }
            try handle.seekToEnd()
            try handle.write(contentsOf: line)
            return true
        } catch {
            return false
        }
    }

    private static func deleteFiles(except id: String?) {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        for f in files where id == nil || f.lastPathComponent != "\(id!).jsonl" {
            try? FileManager.default.removeItem(at: f)
        }
    }
}

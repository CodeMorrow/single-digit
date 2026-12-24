// Spike (slice 7 step 0), to be replaced by step 2: can the watch mark with a double tap, stay up
// with the wrist down, and how good are its GPS and battery?
import CoreLocation
import HealthKit
import SwiftUI
import WatchKit

@main
struct SpikeApp: App {
    @StateObject private var spike = Spike()
    var body: some Scene { WindowGroup { SpikeView(spike: spike) } }
}

final class Spike: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var fix: CLLocation?
    @Published var marks: [String] = []
    @Published var running = false
    @Published var problem: String?
    @Published var startBattery: Int?
    private var lastMark: CLLocation?
    private let location = CLLocationManager()
    private let health = HKHealthStore()
    private var session: HKWorkoutSession?
    // a new time here after a walk means watchOS restarted the app
    let launched = Date()

    var battery: Int {
        WKInterfaceDevice.current().isBatteryMonitoringEnabled = true
        return Int((WKInterfaceDevice.current().batteryLevel * 100).rounded())
    }

    override init() {
        super.init()
        location.delegate = self
        location.desiredAccuracy = kCLLocationAccuracyBest
        location.requestWhenInUseAuthorization()
    }

    @MainActor func start() async {
        problem = nil
        do {
            try await health.requestAuthorization(toShare: [.workoutType()], read: [])
            let config = HKWorkoutConfiguration()
            config.activityType = .golf
            config.locationType = .outdoor
            let session = try HKWorkoutSession(healthStore: health, configuration: config)
            session.startActivity(with: Date())
            self.session = session
            location.allowsBackgroundLocationUpdates = true
            location.startUpdatingLocation()
            startBattery = battery
            running = true
        } catch {
            problem = error.localizedDescription
        }
    }

    // no workout builder, so test walks are never saved to Health
    func stop() {
        location.stopUpdatingLocation()
        session?.end()
        session = nil
        running = false
    }

    func mark() {
        guard let fix, fix.horizontalAccuracy >= 0, -fix.timestamp.timeIntervalSinceNow < 10 else {
            WKInterfaceDevice.current().play(.failure)
            problem = "No fresh GPS fix"
            return
        }
        let yards = { (metres: Double) in Int((metres * 1.09361).rounded()) }
        let moved = lastMark.map { "\(yards(fix.distance(from: $0))) yd" } ?? "first"
        marks.insert("\(marks.count + 1). \(moved) ±\(yards(fix.horizontalAccuracy)) · \(battery)%", at: 0)
        lastMark = fix
        problem = nil
        WKInterfaceDevice.current().play(.success)
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        fix = locations.last
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        problem = error.localizedDescription
    }
}

struct SpikeView: View {
    @ObservedObject var spike: Spike

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                if spike.running {
                    Button("Mark") { spike.mark() }
                        .handGestureShortcut(.primaryAction)
                        .buttonStyle(.borderedProminent)
                    if let fix = spike.fix {
                        Text("GPS ±\(Int((fix.horizontalAccuracy * 1.09361).rounded())) yd")
                    } else {
                        Text("Waiting for GPS")
                    }
                } else {
                    Button("Start") { Task { await spike.start() } }
                }
                if let problem = spike.problem { Text(problem).foregroundStyle(.orange) }
                ForEach(spike.marks, id: \.self) { Text($0) }
                if let start = spike.startBattery { Text("Battery \(start)% → \(spike.battery)%") }
                Text("Open since \(spike.launched.formatted(date: .omitted, time: .shortened))")
                    .font(.footnote)
                if spike.running { Button("End", role: .destructive) { spike.stop() } }
            }
        }
    }
}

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

final class Spike: NSObject, ObservableObject, CLLocationManagerDelegate, HKWorkoutSessionDelegate {
    @Published var fix: CLLocation?
    // saved, so a walk's results survive watchOS restarting the app
    @Published var marks = UserDefaults.standard.stringArray(forKey: "marks") ?? [] {
        didSet { UserDefaults.standard.set(marks, forKey: "marks") }
    }
    @Published var running = false
    @Published var problem: String?
    private var starting = false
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
        guard !starting, !running else { return }
        starting = true
        defer { starting = false }
        problem = nil
        do {
            try await health.requestAuthorization(toShare: [.workoutType()], read: [])
            // a denied request doesn't throw
            guard health.authorizationStatus(for: .workoutType()) == .sharingAuthorized else {
                problem = "Allow workouts in Health settings"
                return
            }
            let config = HKWorkoutConfiguration()
            config.activityType = .golf
            config.locationType = .outdoor
            let session = try HKWorkoutSession(healthStore: health, configuration: config)
            session.delegate = self
            session.startActivity(with: Date())
            self.session = session
            location.allowsBackgroundLocationUpdates = true
            location.startUpdatingLocation()
            lastMark = nil
            marks.insert("Start \(Date().formatted(date: .omitted, time: .shortened)) · \(battery)%", at: 0)
            running = true
        } catch {
            problem = error.localizedDescription
        }
    }

    // no workout builder, so test walks are never saved to Health
    func stop() {
        location.stopUpdatingLocation()
        let ending = session
        session = nil
        ending?.end()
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
        marks.insert("\(moved) ±\(yards(fix.horizontalAccuracy)) · \(battery)%", at: 0)
        lastMark = fix
        problem = nil
        WKInterfaceDevice.current().play(.success)
    }

    // another workout app, or watchOS, can end the session: say so, or it looks like the app just didn't stay up
    private func sessionLost(_ lost: HKWorkoutSession, _ why: String) {
        DispatchQueue.main.async {
            guard lost === self.session else { return } // our own End
            self.stop()
            self.problem = why
            self.marks.insert("\(why) \(Date().formatted(date: .omitted, time: .shortened))", at: 0)
            WKInterfaceDevice.current().play(.failure)
        }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        if toState == .ended || toState == .stopped { sessionLost(workoutSession, "Workout ended") }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        sessionLost(workoutSession, error.localizedDescription)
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
                        // counts up if updates stop
                        Text(fix.timestamp, style: .relative).font(.footnote)
                    } else {
                        Text("Waiting for GPS")
                    }
                } else {
                    Button("Start") { Task { await spike.start() } }
                }
                if let problem = spike.problem { Text(problem).foregroundStyle(.orange) }
                // by position: two marks can read the same
                ForEach(Array(spike.marks.enumerated()), id: \.offset) { Text($0.element) }
                Text("Battery now \(spike.battery)%")
                Text("Open since \(spike.launched.formatted(date: .omitted, time: .shortened))")
                    .font(.footnote)
                if spike.running { Button("End", role: .destructive) { spike.stop() } }
            }
        }
    }
}

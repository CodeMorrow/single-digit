/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: "watch",
  name: "SingleDigitWatch",
  displayName: "Single Digit",
  icon: "../../assets/images/icon.png",
  bundleIdentifier: ".watch",
  // the owner's watch runs 27.3.1; no older watchOS is supported (ARCHITECTURE slice 7)
  deploymentTarget: "27.0",
  frameworks: ["SwiftUI", "HealthKit", "CoreLocation"],
  entitlements: { "com.apple.developer.healthkit": true },
};

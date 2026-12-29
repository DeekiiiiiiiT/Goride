import Capacitor
import UIKit

/// The app's page, plus the plugins that live in this project (not in a package).
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TripRecorderPlugin())
    }
}

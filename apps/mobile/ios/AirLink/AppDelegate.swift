import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider

/**
 * The app delegate owns the React Native factory; the scene delegate owns the
 * window.
 *
 * iOS and iPadOS 27 require the UIScene lifecycle for an app built with the 27
 * SDK: without a scene manifest and a scene delegate UIKit raises a runtime
 * issue the moment the first scene is created, and the app is killed on launch
 * (`UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`, App Review's
 * crash on an iPad Air). Before, the window was made here in
 * `didFinishLaunching`; a window now needs its scene, which does not exist yet.
 *
 * The factory is still built here, at launch, because it is the thing the
 * rest of the app expects to exist, and a scene delegate cannot create it
 * before it has been asked for the app delegate's.
 */
@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?
  /// The interface, running with nowhere to be drawn. See `startWithoutScene`.
  private var waitingRootView: UIView?
  private var sceneStarted = false

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    recordDistribution()

    // Asked on the next turn of the run loop and not here: with the scene
    // lifecycle the app counts as being in the background during launch, even
    // when somebody has just tapped its icon.
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
      guard let self, !self.sceneStarted, application.applicationState == .background else { return }
      self.startWithoutScene()
    }
    return true
  }

  /**
   * Run AirLink with no window.
   *
   * iOS relaunches the app in the background when a friend's phone connects or
   * writes to it after the process was thrown out of memory. No scene is made
   * for that, and React Native used to start only from one, so nothing ran:
   * the radio was never picked up again and the message was lost. The view made
   * here is the one the window adopts if the person opens the app later.
   */
  private func startWithoutScene() {
    guard waitingRootView == nil, let factory = reactNativeFactory else { return }
    let view = factory.rootViewFactory.view(withModuleName: "AirLink", initialProperties: nil, launchOptions: nil)
    view.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
    waitingRootView = view
  }

  /// Called by the scene delegate. Returns the running interface, if there is one.
  func takeRootView() -> UIView? {
    sceneStarted = true
    defer { waitingRootView = nil }
    return waitingRootView
  }

  /**
   * Tells the JavaScript side which channel this build reached the phone
   * through, so a crash report can be filed under Debug, TestFlight or App
   * Store. Read with `Settings.get('AirLinkDistribution')`. A TestFlight build
   * carries a sandbox receipt; an App Store build does not.
   */
  private func recordDistribution() {
#if DEBUG
    let channel = "debug"
#else
    let channel = Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt" ? "testflight" : "production"
#endif
    UserDefaults.standard.set(channel, forKey: "AirLinkDistribution")
  }

  func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let configuration = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
    configuration.delegateClass = SceneDelegate.self
    return configuration
  }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
      let appDelegate = UIApplication.shared.delegate as? AppDelegate,
      let factory = appDelegate.reactNativeFactory
    else { return }

    let window = UIWindow(windowScene: windowScene)
    self.window = window

    // Already running since a background launch. Starting it a second time would
    // put two copies of the app on one set of radios.
    if let running = appDelegate.takeRootView(), let delegate = appDelegate.reactNativeDelegate {
      let controller = delegate.createRootViewController()
      delegate.setRootView(running, toRootViewController: controller)
      window.rootViewController = controller
      window.makeKeyAndVisible()
      Self.deliver(connectionOptions)
      return
    }

    // `startReactNative` installs the root view controller and makes the window
    // key and visible. A universal link that launched the app arrives here,
    // not in the app delegate; handing it over as launch options is what
    // `Linking.getInitialURL()` reads.
    factory.startReactNative(
      withModuleName: "AirLink",
      in: window,
      launchOptions: Self.launchOptions(from: connectionOptions)
    )
  }

  /// A universal link (https://ale-newport.github.io/airlink/games/...) while running.
  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard userActivity.activityType == NSUserActivityTypeBrowsingWeb else { return }
    _ = RCTLinkingManager.application(UIApplication.shared, continue: userActivity) { _ in }
  }

  /// A custom-scheme URL while running. AirLink registers none today; kept so
  /// one added later reaches JavaScript without another native change.
  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let context = URLContexts.first else { return }
    _ = RCTLinkingManager.application(UIApplication.shared, open: context.url, options: [:])
  }

  /// A link that opened an app which was already running reaches JavaScript as
  /// an event: there is no initial URL left to read.
  private static func deliver(_ options: UIScene.ConnectionOptions) {
    if let activity = options.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb }) {
      _ = RCTLinkingManager.application(UIApplication.shared, continue: activity) { _ in }
    } else if let url = options.urlContexts.first?.url {
      _ = RCTLinkingManager.application(UIApplication.shared, open: url, options: [:])
    }
  }

  private static func launchOptions(from options: UIScene.ConnectionOptions) -> [UIApplication.LaunchOptionsKey: Any]? {
    if let activity = options.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb }) {
      return [
        .userActivityDictionary: [
          "UIApplicationLaunchOptionsUserActivityKey": activity,
          UIApplication.LaunchOptionsKey.userActivityType.rawValue: activity.activityType,
        ] as [String: Any]
      ]
    }
    if let url = options.urlContexts.first?.url {
      return [.url: url]
    }
    return nil
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }
}

import Foundation
import LocalAuthentication
import SwiftUI

@MainActor
final class BiometricAuthManager: ObservableObject {
    private static let enabledKey = "kft_biometric_lock_enabled"

    @Published var isEnabled: Bool {
        didSet { UserDefaults.standard.set(isEnabled, forKey: Self.enabledKey) }
    }
    @Published var isUnlocked: Bool
    @Published var lastError: String?

    init() {
        let saved = UserDefaults.standard.bool(forKey: Self.enabledKey)
        self.isEnabled = saved
        self.isUnlocked = !saved
    }

    func lockIfEnabled() {
        if isEnabled {
            isUnlocked = false
        }
    }

    func authenticate(reason: String = "Kürşat Finans kasasını açmak için doğrula") async -> Bool {
        let context = LAContext()
        context.localizedFallbackTitle = "Parola Kullan"
        var error: NSError?

        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            lastError = error?.localizedDescription ?? "Biyometrik doğrulama kullanılamıyor"
            return false
        }

        do {
            let ok = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)
            if ok {
                isUnlocked = true
                lastError = nil
            }
            return ok
        } catch {
            lastError = error.localizedDescription
            return false
        }
    }
}

import SwiftUI

@main
struct KeloFinansApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var authManager = BiometricAuthManager()

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 9.0/255.0, green: 11.0/255.0, blue: 16.0/255.0)
                    .ignoresSafeArea()

                WebViewContainer(authManager: authManager)
                    .ignoresSafeArea()

                // Uygulama arka plana veya Çoklu Görev ekranına geçince bakiye gizleme
                if scenePhase != .active && authManager.isEnabled {
                    Rectangle()
                        .fill(.ultraThinMaterial)
                        .ignoresSafeArea()
                        .overlay {
                            VStack(spacing: 12) {
                                Image(systemName: "lock.shield.fill")
                                    .font(.system(size: 42))
                                    .foregroundStyle(Color(red: 223.0/255.0, green: 180.0/255.0, blue: 100.0/255.0))
                                Text("Kürşat Finans")
                                    .font(.headline)
                                    .foregroundStyle(.white)
                            }
                        }
                }

                // Face ID / Touch ID Kilit Ekranı
                if authManager.isEnabled && !authManager.isUnlocked {
                    ZStack {
                        Color(red: 9.0/255.0, green: 11.0/255.0, blue: 16.0/255.0)
                            .ignoresSafeArea()
                        VStack(spacing: 18) {
                            Image(systemName: "faceid")
                                .font(.system(size: 52, weight: .light))
                                .foregroundStyle(Color(red: 43.0/255.0, green: 182.0/255.0, blue: 134.0/255.0))
                            Text("Kürşat Finans Kilitli")
                                .font(.title2.bold())
                                .foregroundStyle(.white)
                            if let err = authManager.lastError {
                                Text(err)
                                    .font(.caption)
                                    .foregroundStyle(.red.opacity(0.85))
                                    .multilineTextAlignment(.center)
                                    .padding(.horizontal, 28)
                            }
                            Button {
                                Task { await authManager.authenticate() }
                            } label: {
                                Label("Face ID ile Aç", systemImage: "lock.open.fill")
                                    .font(.headline)
                                    .padding(.horizontal, 24)
                                    .padding(.vertical, 13)
                                    .background(Color(red: 43.0/255.0, green: 182.0/255.0, blue: 134.0/255.0))
                                    .foregroundStyle(Color(red: 9.0/255.0, green: 11.0/255.0, blue: 16.0/255.0))
                                    .clipShape(Capsule())
                            }
                        }
                    }
                    .task {
                        if authManager.isEnabled && !authManager.isUnlocked {
                            await authManager.authenticate()
                        }
                    }
                }
            }
            .onChange(of: scenePhase) { phase in
                if phase == .background {
                    authManager.lockIfEnabled()
                } else if phase == .active && authManager.isEnabled && !authManager.isUnlocked {
                    Task { await authManager.authenticate() }
                }
            }
        }
    }
}

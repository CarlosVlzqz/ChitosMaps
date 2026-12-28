import Capacitor
import Foundation
import Security

@objc(ChitosStoragePlugin)
public class ChitosStoragePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ChitosStoragePlugin"
    public let jsName = "ChitosStorage"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    private enum StorageError: Error { case invalid }
    private let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "app.chitos.maps",
        kSecAttrAccount as String: "session"
    ]

    private func file(_ key: String) throws -> URL {
        guard ["places", "alarm"].contains(key) else { throw StorageError.invalid }
        let manager = FileManager.default
        var folder = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                     appropriateFor: nil, create: true).appendingPathComponent("Chitos")
        try manager.createDirectory(at: folder, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        return folder.appendingPathComponent(key)
    }

    private func removeSession() throws {
        let result = SecItemDelete(query as CFDictionary)
        guard result == errSecSuccess || result == errSecItemNotFound else { throw StorageError.invalid }
    }

    private func readSession() throws -> Data? {
        // A Keychain item may outlive an uninstall. Require the local installation's cache.
        guard FileManager.default.fileExists(atPath: try file("places").path) else {
            try removeSession()
            return nil
        }
        var search = query
        search[kSecReturnData as String] = true
        var data: CFTypeRef?
        let result = SecItemCopyMatching(search as CFDictionary, &data)
        if result == errSecItemNotFound { return nil }
        guard result == errSecSuccess, let value = data as? Data else { throw StorageError.invalid }
        return value
    }

    @objc public func read(_ call: CAPPluginCall) {
        do {
            guard let key = call.getString("key") else { throw StorageError.invalid }
            let data: Data?
            if key == "session" {
                data = try readSession()
            } else {
                let url = try file(key)
                data = FileManager.default.fileExists(atPath: url.path) ? try Data(contentsOf: url) : nil
            }
            guard let bytes = data else { call.resolve([:]); return }
            call.resolve(["value": String(decoding: bytes, as: UTF8.self)])
        } catch { call.reject("Device storage unavailable") }
    }

    @objc public func write(_ call: CAPPluginCall) {
        do {
            guard let key = call.getString("key"), let value = call.getString("value")
                else { throw StorageError.invalid }
            let data = Data(value.utf8)
            if key == "session" {
                var item = query
                item[kSecValueData as String] = data
                item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
                try removeSession()
                guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw StorageError.invalid }
            } else {
                try data.write(to: file(key), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
            call.resolve()
        } catch { call.reject("Device storage unavailable") }
    }

    @objc public func clear(_ call: CAPPluginCall) {
        do {
            try removeSession()
            for key in ["places", "alarm"] {
                let url = try file(key)
                if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
            }
            call.resolve()
        } catch { call.reject("Device storage unavailable") }
    }
}

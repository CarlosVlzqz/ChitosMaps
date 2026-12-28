package app.chitos.storage

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@CapacitorPlugin(name = "ChitosStorage")
class ChitosStoragePlugin : Plugin() {
    private val keys = listOf("session", "places", "alarm")
    private val alias = "chitos.device.v1"
    private val vault by lazy { KeyStore.getInstance("AndroidKeyStore").apply { load(null) } }

    private fun secret(): SecretKey {
        (vault.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build())
        return generator.generateKey()
    }

    private fun file(key: String): AtomicFile {
        require(key in keys)
        return AtomicFile(File(context.noBackupFilesDir, "chitos.$key"))
    }

    @Synchronized
    private fun perform(call: PluginCall, block: () -> JSObject) {
        try {
            call.resolve(block())
        } catch (_: Exception) {
            call.reject("Device storage unavailable")
        }
    }

    @PluginMethod
    fun read(call: PluginCall) = perform(call) {
        val key = requireNotNull(call.getString("key"))
        val source = file(key)
        val result = JSObject()
        if (source.baseFile.exists()) {
            val data = source.readFully()
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, data, 0, 12))
            cipher.updateAAD(key.toByteArray())
            result.put("value", String(cipher.doFinal(data, 12, data.size - 12), Charsets.UTF_8))
        }
        result
    }

    @PluginMethod
    fun write(call: PluginCall) = perform(call) {
        val key = requireNotNull(call.getString("key"))
        val target = file(key)
        val value = requireNotNull(call.getString("value"))
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secret())
        cipher.updateAAD(key.toByteArray())
        require(cipher.iv.size == 12)
        val data = cipher.iv + cipher.doFinal(value.toByteArray())
        val output = target.startWrite()
        try {
            output.write(data)
            target.finishWrite(output)
        } catch (e: Exception) {
            target.failWrite(output)
            throw e
        }
        JSObject()
    }

    @PluginMethod
    fun clear(call: PluginCall) = perform(call) {
        vault.deleteEntry(alias)
        keys.forEach { file(it).delete() }
        JSObject()
    }
}

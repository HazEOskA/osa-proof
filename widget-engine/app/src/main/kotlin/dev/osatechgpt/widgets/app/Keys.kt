package dev.osatechgpt.widgets.app

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import dev.osatechgpt.widgets.HumanKey
import dev.osatechgpt.widgets.Secrets
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private val store: KeyStore get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

/** Gate 0: each signature needs the person's fingerprint, face or screen lock, right then. The private key cannot leave the phone. */
object Gate0 {
    private const val ALIAS = "osa.gate0"
    val key = HumanKey { digest, signature -> store.getCertificate(ALIAS)?.publicKey?.let { HumanKey.of(it).verify(digest, signature) } ?: false }
    fun ready(c: Context) = c.getSystemService(KeyguardManager::class.java).isDeviceSecure
    private fun make() = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply {
        initialize(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256)
            .setUserAuthenticationRequired(true).setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL).build())
    }.generateKeyPair()
    /** A signature that is open but cannot sign yet: it still needs the person. */
    fun signer(): Signature {
        if (!store.containsAlias(ALIAS)) make()
        fun open() = Signature.getInstance("SHA256withECDSA").apply { initSign(store.getKey(ALIAS, null) as PrivateKey) }
        return try { open() } catch (e: KeyPermanentlyInvalidatedException) { store.deleteEntry(ALIAS); make(); open() }
    }
    fun ask(activity: Activity, title: String, digest: String, done: (ByteArray?, String?) -> Unit) {
        if (!ready(activity)) return done(null, "Najpierw ustaw blokadę ekranu w telefonie")
        val signer = try { signer() } catch (e: Exception) { return done(null, "Nie udało się otworzyć klucza: ${e.javaClass.simpleName}") }
        BiometricPrompt.Builder(activity).setTitle("Gate 0").setSubtitle(title).setAllowedAuthenticators(Authenticators.BIOMETRIC_STRONG or Authenticators.DEVICE_CREDENTIAL).build()
            .authenticate(BiometricPrompt.CryptoObject(signer), CancellationSignal(), activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) {
                    val bytes = runCatching { r.cryptoObject!!.signature!!.run { update(digest.toByteArray()); sign() } }
                    done(bytes.getOrNull(), bytes.exceptionOrNull()?.let { "Klucz odmówił podpisu" })
                }
                override fun onAuthenticationError(code: Int, text: CharSequence) = done(null, text.toString())
            })
    }
}

/** Tokens, encrypted with a key that stays in the Keystore. The database holds only their names. */
class KeystoreSecrets(c: Context) : Secrets {
    private val prefs = c.getSharedPreferences("secrets", Context.MODE_PRIVATE)
    @Synchronized private fun key(): SecretKey = store.getKey("osa.secrets", null) as SecretKey? ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
        init(KeyGenParameterSpec.Builder("osa.secrets", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
    }.generateKey()
    fun write(ref: String, value: String) { val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()); updateAAD(ref.toByteArray()) }
        prefs.edit().putString(ref, Base64.encodeToString(c.iv + c.doFinal(value.toByteArray()), Base64.NO_WRAP)).apply() }
    override fun read(ref: String): String? = prefs.getString(ref, null)?.let { runCatching { val b = Base64.decode(it, Base64.NO_WRAP)
        Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12)); updateAAD(ref.toByteArray()); String(doFinal(b, 12, b.size - 12)) } }.getOrNull() }
}

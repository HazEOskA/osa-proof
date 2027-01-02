package dev.osatechgpt.osaproof;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// P0-02 (v51): bezpieczny magazyn sekretów na Androidzie, bez płatnych
// zależności. AES-256-GCM, klucz generowany i trzymany w Android
// Keystore (nie opuszcza urządzenia), szyfrogram (IV || ciphertext)
// w prywatnych SharedPreferences "osa-secure-store". Plaintext tokenów
// nie ląduje już w Preferences WebView ani localStorage. Błąd Keystore
// = reject (fail-closed po stronie JS), nigdy cichy zapis plaintext.
@CapacitorPlugin(name = "OsaSecureStore")
public class SecureStorePlugin extends Plugin {

    private static final String KEY_ALIAS = "osa-secure-store-v1";
    private static final String PREFS = "osa-secure-store";
    private static final int GCM_TAG_BITS = 128;
    private static final int GCM_IV_BYTES = 12;

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return gen.generateKey();
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static boolean validKey(String key) {
        return key != null && key.matches("[A-Za-z0-9._-]{1,80}");
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject out = new JSObject();
        try {
            getOrCreateKey();
            out.put("available", true);
            out.put("backend", "android-keystore");
        } catch (Exception e) {
            out.put("available", false);
            out.put("backend", "unavailable");
        }
        call.resolve(out);
    }

    @PluginMethod
    public void get(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) { call.reject("Nieprawidłowy klucz sekretu"); return; }
        try {
            String stored = prefs().getString(key, null);
            JSObject out = new JSObject();
            if (stored == null) {
                out.put("value", (String) null);
                call.resolve(out);
                return;
            }
            byte[] blob = Base64.decode(stored, Base64.NO_WRAP);
            byte[] iv = new byte[GCM_IV_BYTES];
            System.arraycopy(blob, 0, iv, 0, GCM_IV_BYTES);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] plain = cipher.doFinal(blob, GCM_IV_BYTES, blob.length - GCM_IV_BYTES);
            out.put("value", new String(plain, StandardCharsets.UTF_8));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Bezpieczny magazyn sekretów: odczyt nieudany (fail-closed).", e);
        }
    }

    @PluginMethod
    public void set(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (!validKey(key) || value == null) { call.reject("Nieprawidłowy klucz lub wartość sekretu"); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] iv = cipher.getIV();
            byte[] cipherText = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] blob = new byte[iv.length + cipherText.length];
            System.arraycopy(iv, 0, blob, 0, iv.length);
            System.arraycopy(cipherText, 0, blob, iv.length, cipherText.length);
            boolean ok = prefs().edit()
                    .putString(key, Base64.encodeToString(blob, Base64.NO_WRAP))
                    .commit();
            if (!ok) { call.reject("Bezpieczny magazyn sekretów: zapis nieudany (fail-closed)."); return; }
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("Bezpieczny magazyn sekretów: zapis nieudany (fail-closed).", e);
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) { call.reject("Nieprawidłowy klucz sekretu"); return; }
        prefs().edit().remove(key).commit();
        call.resolve(new JSObject().put("ok", true));
    }
}

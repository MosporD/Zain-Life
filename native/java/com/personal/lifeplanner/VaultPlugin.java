package com.personal.lifeplanner;

import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Password vault helpers (MyLifePlanner only; the Zain Life build ships no vault.js, so nothing calls this):
 *   load / store / remove  the vault file, already encrypted by vault.js, kept in noBackupFilesDir so
 *                          Android never copies it to a cloud backup.
 *   bio*                   fingerprint/face unlock: an AES-256-GCM key in the Android Keystore that can only
 *                          be used after a strong biometric check (BiometricPrompt + CryptoObject). It wraps
 *                          the vault's data key; adding a new fingerprint invalidates it.
 *   secure                 FLAG_SECURE on the window while the vault is open (no screenshots, blank in Recents).
 *   copySecret             copies a password marked sensitive (hidden from the clipboard preview on Android 13+)
 *                          and clears it again after a delay.
 */
@CapacitorPlugin(name = "Vault")
public class VaultPlugin extends Plugin {
    private static final String KEY_ALIAS = "lifeplanner_vault_bio";
    private static final String FILE = "vault.json";
    private final Handler main = new Handler(Looper.getMainLooper());
    private Runnable pendingClear = null;

    private File file() { return new File(getContext().getNoBackupFilesDir(), FILE); }

    @PluginMethod
    public void load(PluginCall call) {
        JSObject res = new JSObject();
        File f = file();
        if (!f.exists()) { res.put("data", null); call.resolve(res); return; }
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[(int) f.length()];
            int n = 0;
            while (n < buf.length) { int k = in.read(buf, n, buf.length - n); if (k < 0) break; n += k; }
            res.put("data", new String(buf, 0, n, StandardCharsets.UTF_8));
            call.resolve(res);
        } catch (Exception e) { call.reject("Could not read the vault"); }
    }

    /** Writes to a temp file first, then renames, so a crash mid-write never leaves half a vault. */
    @PluginMethod
    public void store(PluginCall call) {
        String data = call.getString("data");
        if (data == null) { call.reject("No data"); return; }
        File f = file(), tmp = new File(f.getParentFile(), FILE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(data.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        } catch (Exception e) { call.reject("Could not save the vault"); return; }
        if (!tmp.renameTo(f)) { call.reject("Could not save the vault"); return; }
        call.resolve();
    }

    @PluginMethod
    public void remove(PluginCall call) {
        //noinspection ResultOfMethodCallIgnored
        file().delete();
        deleteKey();
        call.resolve();
    }

    /* ---------------- biometric unlock ---------------- */
    private boolean bioReady() {
        return BiometricManager.from(getContext()).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
    }
    private KeyStore ks() throws Exception { KeyStore k = KeyStore.getInstance("AndroidKeyStore"); k.load(null); return k; }
    private void deleteKey() { try { ks().deleteEntry(KEY_ALIAS); } catch (Exception ignored) { } }

    @PluginMethod
    public void bioStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("available", bioReady());
        boolean has = false;
        try { has = ks().containsAlias(KEY_ALIAS); } catch (Exception ignored) { }
        res.put("enrolled", has);
        call.resolve(res);
    }

    private SecretKey newKey() throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        else b.setUserAuthenticationValidityDurationSeconds(-1);   // every use needs a fresh biometric check
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(b.build());
        return g.generateKey();
    }

    private interface Done { void run(Cipher c) throws Exception; }

    private void prompt(PluginCall call, Cipher cipher, String title, Done done) {
        main.post(() -> {
            try {
                BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setNegativeButtonText(call.getString("cancel", "Use password"))
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .build();
                BiometricPrompt p = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult r) {
                        try {
                            BiometricPrompt.CryptoObject co = r.getCryptoObject();
                            if (co == null || co.getCipher() == null) { call.reject("No cipher", "failed"); return; }
                            done.run(co.getCipher());
                        } catch (Exception e) { call.reject("Biometric unlock failed", "failed"); }
                    }
                    @Override public void onAuthenticationError(int code, @NonNull CharSequence msg) { call.reject(msg.toString(), "cancelled"); }
                });
                p.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
            } catch (Exception e) { call.reject("Biometric prompt failed", "failed"); }
        });
    }

    /** {secret, title}: wraps the secret (base64) with a new biometric-bound key. Resolves {iv, ct}. */
    @PluginMethod
    public void bioEnable(PluginCall call) {
        String secret = call.getString("secret");
        if (secret == null || !bioReady()) { call.reject("Biometrics not available", "unavailable"); return; }
        try {
            deleteKey();
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, newKey());
            byte[] plain = Base64.decode(secret, Base64.NO_WRAP);
            prompt(call, c, call.getString("title", "Turn on fingerprint unlock"), ci -> {
                byte[] ct = ci.doFinal(plain);
                Arrays.fill(plain, (byte) 0);
                JSObject res = new JSObject();
                res.put("iv", Base64.encodeToString(ci.getIV(), Base64.NO_WRAP));
                res.put("ct", Base64.encodeToString(ct, Base64.NO_WRAP));
                call.resolve(res);
            });
        } catch (Exception e) { call.reject("Could not set up biometric unlock", "failed"); }
    }

    /** {iv, ct, title}: asks for a biometric check and resolves {secret}. Rejects with code "invalidated" when a
     *  new fingerprint was added (the key is then gone and the password is needed). */
    @PluginMethod
    public void bioUnlock(PluginCall call) {
        String iv = call.getString("iv"), ct = call.getString("ct");
        if (iv == null || ct == null) { call.reject("Nothing to unlock", "failed"); return; }
        try {
            SecretKey k = (SecretKey) ks().getKey(KEY_ALIAS, null);
            if (k == null) { call.reject("Biometric key missing", "invalidated"); return; }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            byte[] data = Base64.decode(ct, Base64.NO_WRAP);
            prompt(call, c, call.getString("title", "Unlock passwords"), ci -> {
                byte[] plain = ci.doFinal(data);
                JSObject res = new JSObject();
                res.put("secret", Base64.encodeToString(plain, Base64.NO_WRAP));
                Arrays.fill(plain, (byte) 0);
                call.resolve(res);
            });
        } catch (KeyPermanentlyInvalidatedException e) {
            deleteKey();
            call.reject("Fingerprints changed", "invalidated");
        } catch (Exception e) { call.reject("Biometric unlock failed", "failed"); }
    }

    @PluginMethod
    public void bioDisable(PluginCall call) { deleteKey(); call.resolve(); }

    /* ---------------- screen + clipboard ---------------- */
    @PluginMethod
    public void secure(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        main.post(() -> {
            if (getActivity() == null) return;
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        });
        call.resolve();
    }

    /** {text, clearMs}: copy, marked sensitive; cleared after clearMs (default 30 s) if it is still ours. */
    @PluginMethod
    public void copySecret(PluginCall call) {
        String text = call.getString("text", "");
        int clearMs = call.getInt("clearMs", 30000);
        main.post(() -> {
            ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null) { call.reject("No clipboard"); return; }
            ClipData clip = ClipData.newPlainText("", text);
            PersistableBundle extras = new PersistableBundle();
            if (Build.VERSION.SDK_INT >= 33) extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
            else extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
            clip.getDescription().setExtras(extras);
            cm.setPrimaryClip(clip);
            if (pendingClear != null) main.removeCallbacks(pendingClear);
            pendingClear = () -> {
                try {
                    ClipData now = cm.getPrimaryClip();
                    // In the background Android may not let us read the clipboard (null): clear it anyway.
                    boolean ours = now == null || now.getItemCount() == 0 || text.contentEquals(now.getItemAt(0).coerceToText(getContext()));
                    if (!ours) return;
                    if (Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip(); else cm.setPrimaryClip(ClipData.newPlainText("", ""));
                } catch (Exception ignored) { }
                pendingClear = null;
            };
            main.postDelayed(pendingClear, Math.max(5000, clearMs));
            call.resolve();
        });
    }
}

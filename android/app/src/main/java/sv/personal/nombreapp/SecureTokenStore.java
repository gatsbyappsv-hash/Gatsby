package sv.personal.nombreapp;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.Nullable;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Almacenamiento cifrado de tokens por cuenta de Gmail en Android Keystore (EncryptedSharedPreferences).
 * Soporta hasta 3 cuentas simultáneas sin sobrescribirse entre sí.
 * Nunca escribe tokens en texto plano ni en logs.
 */
public final class SecureTokenStore {

    private static final String PREFS_NAME = "michi_secure_gmail_store";
    private static final String KEY_ACCOUNTS_SET = "gmail_accounts_set";
    private static final String KEY_TOKEN_PREFIX = "gmail_token_";
    private static final String KEY_LAST_BG_SYNC_MS = "gmail_last_bg_sync_ms";
    // Claves heredadas de una sola cuenta (limpiadas al migrar/borrar)
    private static final String LEGACY_KEY_ACCESS_TOKEN = "gmail_access_token";
    private static final String LEGACY_KEY_CONNECTED = "gmail_connected";

    private SecureTokenStore() {}

    @Nullable
    private static SharedPreferences getPrefs(Context context) {
        try {
            MasterKey masterKey = new MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build();
            return EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            );
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.US);
    }

    public static void saveAccountToken(Context context, String email, String accessToken) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null || email == null || email.trim().isEmpty()) return;
        String normalized = normalizeEmail(email);
        Set<String> accounts = new HashSet<>(getConnectedEmails(context));
        accounts.add(normalized);
        prefs.edit()
            .putString(KEY_TOKEN_PREFIX + normalized, accessToken)
            .putStringSet(KEY_ACCOUNTS_SET, accounts)
            .remove(LEGACY_KEY_ACCESS_TOKEN)
            .remove(LEGACY_KEY_CONNECTED)
            .apply();
    }

    @Nullable
    public static String getAccountToken(Context context, String email) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null || email == null || email.trim().isEmpty()) return null;
        String normalized = normalizeEmail(email);
        return prefs.getString(KEY_TOKEN_PREFIX + normalized, null);
    }

    public static void clearAccountTokenOnly(Context context, String email) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null || email == null || email.trim().isEmpty()) return;
        String normalized = normalizeEmail(email);
        prefs.edit().remove(KEY_TOKEN_PREFIX + normalized).apply();
    }

    public static void removeAccount(Context context, String email) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null || email == null || email.trim().isEmpty()) return;
        String normalized = normalizeEmail(email);
        Set<String> accounts = new HashSet<>(getConnectedEmails(context));
        accounts.remove(normalized);
        prefs.edit()
            .remove(KEY_TOKEN_PREFIX + normalized)
            .putStringSet(KEY_ACCOUNTS_SET, accounts)
            .apply();
    }

    public static Set<String> getConnectedEmails(Context context) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null) return new HashSet<>();
        Set<String> stored = prefs.getStringSet(KEY_ACCOUNTS_SET, null);
        if (stored == null) return new HashSet<>();
        return new HashSet<>(stored);
    }

    public static boolean hasConnectedAccounts(Context context) {
        return !getConnectedEmails(context).isEmpty();
    }

    public static void markBackgroundSyncNow(Context context) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null) return;
        prefs.edit().putLong(KEY_LAST_BG_SYNC_MS, System.currentTimeMillis()).apply();
    }

    public static long getLastBackgroundSyncMs(Context context) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null) return 0L;
        return prefs.getLong(KEY_LAST_BG_SYNC_MS, 0L);
    }

    public static void clearAll(Context context) {
        SharedPreferences prefs = getPrefs(context);
        if (prefs == null) return;
        prefs.edit().clear().apply();
    }
}

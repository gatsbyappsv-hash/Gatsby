package sv.personal.nombreapp;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Plugin nativo para actualizaciones remotas de APK firmado:
 * - Descarga únicamente por HTTPS (también rechaza redirecciones a HTTP).
 * - Calcula SHA-256 al descargar; si no coincide, borra el archivo y rechaza con HASH_MISMATCH.
 * - Comprueba firma compatible con la app instalada antes de abrir el instalador de Android.
 * - Usa FileProvider y solicita confirmación normal de Android (nunca instala en silencio).
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final String TAG = "BudgieAppUpdater";
    private static final int MAX_REDIRECTS = 5;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 30000;

    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void getInstalledVersion(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Contexto no disponible", "NO_CONTEXT");
            return;
        }
        try {
            PackageInfo pkgInfo = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pkgInfo.getLongVersionCode()
                : pkgInfo.versionCode;
            String name = pkgInfo.versionName != null ? pkgInfo.versionName : "1.0.0";
            JSObject result = new JSObject();
            result.put("versionCode", code);
            result.put("versionName", name);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("No se pudo leer la versión instalada", "VERSION_ERROR", e);
        }
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject res = new JSObject();
            res.put("allowed", false);
            call.resolve(res);
            return;
        }
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            allowed = context.getPackageManager().canRequestPackageInstalls();
        }
        JSObject res = new JSObject();
        res.put("allowed", allowed);
        call.resolve(res);
    }

    @PluginMethod
    public void openUnknownSourcesSettings(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Contexto no disponible", "NO_CONTEXT");
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo abrir la configuración de permisos", "SETTINGS_ERROR", e);
        }
    }

    @PluginMethod
    public void downloadAndVerifyApk(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Contexto no disponible", "NO_CONTEXT");
            return;
        }

        String apkUrl = call.getString("apkUrl", "");
        String expectedSha256 = call.getString("expectedSha256", "");
        Integer versionCode = call.getInt("versionCode", 0);

        if (apkUrl == null || !apkUrl.trim().toLowerCase(Locale.US).startsWith("https://")) {
            call.reject("Solo se permiten descargas por HTTPS", "INVALID_URL");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.trim().toLowerCase(Locale.US).matches("^[0-9a-f]{64}$")) {
            call.reject("Hash SHA-256 inválido", "INVALID_HASH");
            return;
        }

        final String finalUrl = apkUrl.trim();
        final String finalExpectedSha = expectedSha256.trim().toLowerCase(Locale.US);
        final int finalVersionCode = versionCode != null && versionCode > 0 ? versionCode : 1;
        final Context appContext = context.getApplicationContext();

        downloadExecutor.execute(() -> {
            File updatesDir = new File(appContext.getCacheDir(), "updates");
            if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                call.reject("No se pudo preparar la carpeta de descarga", "STORAGE_ERROR");
                return;
            }

            // Limpiar APKs viejos en cache/updates antes de descargar
            File[] oldFiles = updatesDir.listFiles();
            if (oldFiles != null) {
                for (File f : oldFiles) {
                    if (f.isFile()) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }

            File outFile = new File(updatesDir, "gatsby-update-v" + finalVersionCode + ".apk");
            HttpURLConnection conn = null;
            try {
                conn = openHttpsConnectionFollowingRedirects(finalUrl);
                int status = conn.getResponseCode();
                if (status != HttpURLConnection.HTTP_OK) {
                    call.reject("Error al descargar APK (HTTP " + status + ")", "DOWNLOAD_ERROR");
                    return;
                }

                long totalBytes = conn.getContentLengthLong();
                long downloadedBytes = 0;
                int lastReportedPercent = -1;
                MessageDigest digest = MessageDigest.getInstance("SHA-256");

                try (
                    InputStream is = conn.getInputStream();
                    FileOutputStream fos = new FileOutputStream(outFile)
                ) {
                    byte[] buffer = new byte[16 * 1024];
                    int read;
                    while ((read = is.read(buffer)) != -1) {
                        fos.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                        downloadedBytes += read;

                        int percent = totalBytes > 0
                            ? (int) Math.min(100L, Math.round((downloadedBytes * 100.0) / totalBytes))
                            : 50;
                        if (percent != lastReportedPercent && (percent - lastReportedPercent >= 2 || percent == 100)) {
                            lastReportedPercent = percent;
                            JSObject prog = new JSObject();
                            prog.put("percent", percent);
                            prog.put("downloadedBytes", downloadedBytes);
                            prog.put("totalBytes", totalBytes);
                            notifyListeners("updateDownloadProgress", prog);
                        }
                    }
                    fos.flush();
                }

                String actualSha = bytesToHex(digest.digest());
                if (!constantTimeEquals(finalExpectedSha, actualSha)) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.delete();
                    Log.w(TAG, "SHA-256 no coincide; archivo descargado eliminado.");
                    call.reject("No se pudo verificar la descarga", "HASH_MISMATCH");
                    return;
                }

                // Verificar que la firma del APK descargado sea compatible con la app instalada
                if (!isApkSignatureCompatible(appContext, outFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.delete();
                    Log.w(TAG, "Firma del APK incompatible con la versión instalada.");
                    call.reject(
                        "INSTALL_FAILED_UPDATE_INCOMPATIBLE",
                        "INCOMPATIBLE_SIGNATURE"
                    );
                    return;
                }

                JSObject res = new JSObject();
                res.put("filePath", outFile.getAbsolutePath());
                res.put("sha256", actualSha);
                call.resolve(res);
            } catch (Exception e) {
                if (outFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.delete();
                }
                Log.w(TAG, "Fallo en descarga de actualización: " + e.getClass().getSimpleName());
                call.reject("No se pudo descargar la actualización", "DOWNLOAD_ERROR", e);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Contexto no disponible", "NO_CONTEXT");
            return;
        }
        String filePath = call.getString("filePath", "");
        if (filePath == null || filePath.trim().isEmpty()) {
            call.reject("Falta la ruta del archivo APK", "INVALID_FILE");
            return;
        }

        try {
            File updatesDir = new File(context.getCacheDir(), "updates").getCanonicalFile();
            File apkFile = new File(filePath).getCanonicalFile();
            if (!apkFile.exists() || !apkFile.getPath().startsWith(updatesDir.getPath() + File.separator)) {
                call.reject("Archivo de actualización inválido", "INVALID_FILE");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !context.getPackageManager().canRequestPackageInstalls()) {
                call.reject("Permiso para instalar apps requerido", "PERMISSION_REQUIRED");
                return;
            }

            Uri contentUri = FileProvider.getUriForFile(
                context,
                context.getPackageName() + ".fileprovider",
                apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(installIntent);

            JSObject res = new JSObject();
            res.put("launched", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("No se pudo abrir el instalador de Android", "INSTALL_ERROR", e);
        }
    }

    private HttpURLConnection openHttpsConnectionFollowingRedirects(String startUrl) throws Exception {
        String currentUrl = startUrl;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            URL url = new URL(currentUrl);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new SecurityException("Solo se permite HTTPS");
            }
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestMethod("GET");
            conn.connect();

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IllegalStateException("Redirección sin destino");
                }
                URL next = new URL(url, location.trim());
                if (!"https".equalsIgnoreCase(next.getProtocol())) {
                    throw new SecurityException("Redirección a HTTP rechazada");
                }
                currentUrl = next.toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Demasiadas redirecciones");
    }

    @SuppressWarnings("deprecation")
    private boolean isApkSignatureCompatible(Context context, File apkFile) {
        try {
            PackageManager pm = context.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;

            PackageInfo installedInfo = pm.getPackageInfo(context.getPackageName(), flags);
            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archiveInfo == null) {
                return false;
            }
            if (!context.getPackageName().equals(archiveInfo.packageName)) {
                return false;
            }

            String installedCert = extractPrimaryCertSha256(installedInfo);
            String archiveCert = extractPrimaryCertSha256(archiveInfo);
            if (installedCert == null || archiveCert == null) {
                return true; // Si el dispositivo no expone certificados del archivo, delegar a Android
            }
            return installedCert.equalsIgnoreCase(archiveCert);
        } catch (Exception ignored) {
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    private String extractPrimaryCertSha256(PackageInfo info) {
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && info.signingInfo != null) {
                sigs = info.signingInfo.getApkContentsSigners();
            } else {
                sigs = info.signatures;
            }
            if (sigs == null || sigs.length == 0) return null;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return bytesToHex(md.digest(sigs[0].toByteArray()));
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a.length() != b.length()) return false;
        int diff = 0;
        for (int i = 0; i < a.length(); i++) {
            diff |= a.charAt(i) ^ b.charAt(i);
        }
        return diff == 0;
    }
}

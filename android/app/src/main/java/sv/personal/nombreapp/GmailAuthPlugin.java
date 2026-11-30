package sv.personal.nombreapp;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Plugin nativo multi-cuenta (hasta 3 cuentas) para autorización con Gmail directamente desde Android.
 * - Siempre especifica la cuenta mediante AuthorizationRequest.Builder().setAccount(new Account(email, "com.google")).
 * - Al desconectar revoca vía AuthorizationClient.revokeAccess(RevokeAccessRequest), limpia el caché de Play Services
 *   vía AuthorizationClient.clearToken(ClearTokenRequest), revoca en oauth2.googleapis.com y borra SecureTokenStore.
 * - Expone refreshAccessToken() para limpiar caché de Play Services y pedir token nuevo ante HTTP 401.
 * - Expone logDiagnostic() para unificar en logcat (tag BudgieGmailAuth) las transiciones a needs_reconnect desde TS.
 */
@CapacitorPlugin(name = "GmailAuth")
public class GmailAuthPlugin extends Plugin {

    private static final String TAG = "BudgieGmailAuth";
    private static final String GOOGLE_ACCOUNT_TYPE = "com.google";
    private static final String GMAIL_READONLY_SCOPE =
        "https://www.googleapis.com/auth/gmail.readonly";
    private static final String SYNC_WORK_NAME = "michi_periodic_gmail_sync";

    private static final String ERR_NO_INTERNET = "NO_INTERNET";
    private static final String ERR_PERMISSION_DENIED = "PERMISSION_DENIED";
    private static final String ERR_ACCESS_REVOKED = "ACCESS_REVOKED";
    private static final String ERR_RESOLUTION_REQUIRED = "RESOLUTION_REQUIRED";
    private static final String ERR_CONFIG_ERROR = "CONFIG_ERROR";
    private static final String ERR_ACCESS_TEMP_DISABLED = "ACCESS_TEMP_DISABLED";
    private static final String ERR_AUTH_ERROR = "AUTH_ERROR";

    private final ExecutorService bgExecutor = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<Intent> accountPickerLauncher;
    private ActivityResultLauncher<IntentSenderRequest> authResolutionLauncher;

    @Nullable
    private PluginCall pendingPickerCall;
    @Nullable
    private PluginCall pendingAuthCall;
    @Nullable
    private String pendingAccountEmail;

    @Override
    public void load() {
        AppCompatActivity activity = getActivity();
        if (activity != null) {
            accountPickerLauncher = activity.registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                this::handleAccountPickerResult
            );
            authResolutionLauncher = activity.registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(),
                this::handleAuthorizationActivityResult
            );
        }
    }

    /**
     * Registra un evento de diagnóstico técnico desde TypeScript en logcat bajo BudgieGmailAuth
     * o BudgieMailParse (nunca tokens, correos, montos ni números de tarjeta).
     */
    @PluginMethod
    public void logDiagnostic(PluginCall call) {
        String level = call.getString("level", "warn");
        String message = call.getString("message", "");
        String rawTag = call.getString("tag", TAG);
        String safeTag = "BudgieMailParse".equals(rawTag) ? "BudgieMailParse" : TAG;
        if (message != null && !message.trim().isEmpty()) {
            if ("error".equalsIgnoreCase(level)) {
                Log.e(safeTag, message.trim());
            } else if ("info".equalsIgnoreCase(level)) {
                Log.i(safeTag, message.trim());
            } else {
                Log.w(safeTag, message.trim());
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void connectGmail(PluginCall call) {
        AppCompatActivity activity = getActivity();
        if (activity == null) {
            rejectLogged(call, ERR_AUTH_ERROR, "connectGmail | Actividad no disponible.");
            return;
        }
        if (!hasInternetConnection(activity)) {
            rejectLogged(call, ERR_NO_INTERNET, "connectGmail | Sin conexión a internet.");
            return;
        }
        if (pendingAuthCall != null || pendingPickerCall != null) {
            rejectLogged(call, ERR_AUTH_ERROR, "connectGmail | Ya hay una solicitud de autorización en curso.");
            return;
        }

        String requestedEmail = call.getString("email", "");
        if (requestedEmail != null) {
            requestedEmail = requestedEmail.trim().toLowerCase(Locale.US);
        } else {
            requestedEmail = "";
        }

        Log.i(
            TAG,
            "connectGmail iniciado | pkg=" + activity.getPackageName() +
                " | specificAccount=" + (!requestedEmail.isEmpty()) +
                " | sha1=" + getAppSigningSha1(activity)
        );

        if (!requestedEmail.isEmpty()) {
            requestGmailAuthorization(activity, call, requestedEmail, true);
            return;
        }

        if (accountPickerLauncher == null) {
            requestGmailAuthorization(activity, call, null, true);
            return;
        }

        try {
            Intent pickerIntent = AccountManager.newChooseAccountIntent(
                null,
                null,
                new String[]{GOOGLE_ACCOUNT_TYPE},
                null,
                null,
                null,
                null
            );
            pendingPickerCall = call;
            Log.i(TAG, "Abriendo selector nativo de cuenta Google...");
            accountPickerLauncher.launch(pickerIntent);
        } catch (Exception e) {
            pendingPickerCall = null;
            Log.w(TAG, formatThrowable("accountPicker", e));
            requestGmailAuthorization(activity, call, null, true);
        }
    }

    private void handleAccountPickerResult(ActivityResult result) {
        PluginCall call = pendingPickerCall;
        pendingPickerCall = null;
        if (call == null) {
            return;
        }

        AppCompatActivity activity = getActivity();
        if (activity == null) {
            rejectLogged(call, ERR_AUTH_ERROR, "accountPicker | Actividad no disponible.");
            return;
        }

        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            rejectLogged(call, ERR_PERMISSION_DENIED, "accountPicker | Selección de cuenta cancelada por el usuario.");
            return;
        }

        Intent data = result.getData();
        String chosenEmail = data != null ? data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) : null;
        if (chosenEmail == null || chosenEmail.trim().isEmpty()) {
            rejectLogged(call, ERR_PERMISSION_DENIED, "accountPicker | No se seleccionó ninguna cuenta Google.");
            return;
        }

        String normalized = chosenEmail.trim().toLowerCase(Locale.US);
        requestGmailAuthorization(activity, call, normalized, true);
    }

    @PluginMethod
    public void getAccessTokenSilent(PluginCall call) {
        AppCompatActivity activity = getActivity();
        if (activity == null) {
            rejectLogged(call, ERR_AUTH_ERROR, "getAccessTokenSilent | Actividad no disponible.");
            return;
        }
        if (!hasInternetConnection(activity)) {
            rejectLogged(call, ERR_NO_INTERNET, "getAccessTokenSilent | Sin conexión a internet.");
            return;
        }

        String email = call.getString("email", "");
        if (email != null) {
            email = email.trim().toLowerCase(Locale.US);
        } else {
            email = "";
        }

        if (email.isEmpty()) {
            rejectLogged(call, ERR_AUTH_ERROR, "getAccessTokenSilent | Falta el correo de la cuenta para setAccount().");
            return;
        }

        requestGmailAuthorization(activity, call, email, false);
    }

    /**
     * Limpia un token vencido/rechazado (HTTP 401) tanto en Play Services (clearToken)
     * como en SecureTokenStore, y pide un token nuevo una vez para esa cuenta.
     */
    @PluginMethod
    public void refreshAccessToken(PluginCall call) {
        AppCompatActivity activity = getActivity();
        if (activity == null) {
            rejectLogged(call, ERR_AUTH_ERROR, "refreshAccessToken | Actividad no disponible.");
            return;
        }
        if (!hasInternetConnection(activity)) {
            rejectLogged(call, ERR_NO_INTERNET, "refreshAccessToken | Sin conexión a internet.");
            return;
        }

        String email = call.getString("email", "");
        String staleToken = call.getString("staleToken", "");
        if (email != null) email = email.trim().toLowerCase(Locale.US);
        if (staleToken != null) staleToken = staleToken.trim();

        if (email == null || email.isEmpty()) {
            rejectLogged(call, ERR_AUTH_ERROR, "refreshAccessToken | Falta el correo de la cuenta.");
            return;
        }

        final String finalEmail = email;
        final Context appContext = activity.getApplicationContext();
        String tokenToClear = (staleToken != null && !staleToken.isEmpty())
            ? staleToken
            : SecureTokenStore.getAccountToken(appContext, finalEmail);

        SecureTokenStore.clearAccountTokenOnly(appContext, finalEmail);

        if (tokenToClear != null && !tokenToClear.isEmpty()) {
            Log.i(TAG, "refreshAccessToken | Limpiando token en caché de Play Services (clearToken) tras HTTP 401...");
            ClearTokenRequest clearReq = ClearTokenRequest.builder()
                .setToken(tokenToClear)
                .build();
            Identity.getAuthorizationClient(activity)
                .clearToken(clearReq)
                .addOnCompleteListener(activity, task -> {
                    if (!task.isSuccessful() && task.getException() != null) {
                        Log.w(TAG, formatThrowable("refreshAccessToken.clearToken", task.getException()));
                    } else {
                        Log.i(TAG, "refreshAccessToken | clearToken completado; solicitando token nuevo...");
                    }
                    requestGmailAuthorization(activity, call, finalEmail, false);
                });
            return;
        }

        requestGmailAuthorization(activity, call, finalEmail, false);
    }

    /**
     * Desconecta una cuenta específica (si se pasa `email`) o todas las cuentas (si `email` viene vacío).
     * Limpia el caché de Play Services (clearToken), revoca en Play Services (revokeAccess con RevokeAccessRequest),
     * revoca en oauth2.googleapis.com y borra el token en SecureTokenStore.
     */
    @PluginMethod
    public void disconnectGmail(PluginCall call) {
        AppCompatActivity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }

        final Context appContext = activity.getApplicationContext();
        final AuthorizationClient authClient = Identity.getAuthorizationClient(activity);
        String rawEmail = call.getString("email", "");
        String targetEmail = rawEmail != null ? rawEmail.trim().toLowerCase(Locale.US) : "";

        if (!targetEmail.isEmpty()) {
            String cachedToken = SecureTokenStore.getAccountToken(appContext, targetEmail);
            SecureTokenStore.removeAccount(appContext, targetEmail);

            List<Task<?>> cleanupTasks = new ArrayList<>();
            if (cachedToken != null && !cachedToken.isEmpty()) {
                ClearTokenRequest clearReq = ClearTokenRequest.builder()
                    .setToken(cachedToken)
                    .build();
                cleanupTasks.add(authClient.clearToken(clearReq));
                if (hasInternetConnection(appContext)) {
                    bgExecutor.execute(() -> revokeTokenRemote(cachedToken));
                }
            }

            RevokeAccessRequest revokeReq = RevokeAccessRequest.builder()
                .setAccount(new Account(targetEmail, GOOGLE_ACCOUNT_TYPE))
                .setScopes(Collections.singletonList(new Scope(GMAIL_READONLY_SCOPE)))
                .build();
            cleanupTasks.add(authClient.revokeAccess(revokeReq));

            if (!SecureTokenStore.hasConnectedAccounts(appContext)) {
                WorkManager.getInstance(appContext).cancelUniqueWork(SYNC_WORK_NAME);
            }

            Tasks.whenAllComplete(cleanupTasks).addOnCompleteListener(activity, all -> {
                for (Task<?> t : cleanupTasks) {
                    if (!t.isSuccessful() && t.getException() != null) {
                        Log.w(TAG, formatThrowable("disconnectGmail.cleanup", t.getException()));
                    }
                }
                Log.i(TAG, "disconnectGmail | Cuenta revocada y caché de Play Services + SecureTokenStore limpiados.");
                call.resolve();
            });
            return;
        }

        // Desconexión total (ej. borrar todos los datos)
        Set<String> allEmails = SecureTokenStore.getConnectedEmails(appContext);
        List<Task<?>> cleanupTasks = new ArrayList<>();
        for (String email : allEmails) {
            String tok = SecureTokenStore.getAccountToken(appContext, email);
            if (tok != null && !tok.isEmpty()) {
                cleanupTasks.add(authClient.clearToken(ClearTokenRequest.builder().setToken(tok).build()));
                if (hasInternetConnection(appContext)) {
                    bgExecutor.execute(() -> revokeTokenRemote(tok));
                }
            }
            cleanupTasks.add(
                authClient.revokeAccess(
                    RevokeAccessRequest.builder()
                        .setAccount(new Account(email, GOOGLE_ACCOUNT_TYPE))
                        .setScopes(Collections.singletonList(new Scope(GMAIL_READONLY_SCOPE)))
                        .build()
                )
            );
        }
        WorkManager.getInstance(appContext).cancelUniqueWork(SYNC_WORK_NAME);
        SecureTokenStore.clearAll(appContext);

        Tasks.whenAllComplete(cleanupTasks).addOnCompleteListener(activity, all -> {
            CredentialManager credentialManager = CredentialManager.create(activity);
            Executor executor = ContextCompat.getMainExecutor(activity);
            credentialManager.clearCredentialStateAsync(
                new ClearCredentialStateRequest(),
                null,
                executor,
                new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override
                    public void onResult(Void result) {
                        call.resolve();
                    }

                    @Override
                    public void onError(@NonNull ClearCredentialException e) {
                        call.resolve();
                    }
                }
            );
        });
    }

    @PluginMethod
    public void scheduleBackgroundSync(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.resolve();
            return;
        }
        Integer requested = call.getInt("intervalMinutes", 20);
        long minutes = Math.max(15L, Math.min(30L, requested != null ? requested.longValue() : 20L));

        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        PeriodicWorkRequest workRequest = new PeriodicWorkRequest.Builder(
            GmailSyncWorker.class,
            minutes,
            TimeUnit.MINUTES
        )
            .setConstraints(constraints)
            .build();

        WorkManager.getInstance(context.getApplicationContext()).enqueueUniquePeriodicWork(
            SYNC_WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            workRequest
        );
        call.resolve();
    }

    @PluginMethod
    public void cancelBackgroundSync(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            WorkManager.getInstance(context.getApplicationContext()).cancelUniqueWork(SYNC_WORK_NAME);
        }
        call.resolve();
    }

    @PluginMethod
    public void getBuildInfo(PluginCall call) {
        Context context = getContext();
        JSObject info = new JSObject();
        info.put("isDebug", BuildConfig.DEBUG);
        info.put("appVersion", BuildConfig.VERSION_NAME);
        info.put("androidVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
        String manufacturer = Build.MANUFACTURER != null ? Build.MANUFACTURER.trim() : "";
        String model = Build.MODEL != null ? Build.MODEL.trim() : "";
        String deviceModel = (manufacturer.isEmpty() ? model : manufacturer + " " + model).trim();
        info.put("deviceModel", deviceModel);
        info.put("packageName", context != null ? context.getPackageName() : BuildConfig.APPLICATION_ID);
        info.put("googleClientId", BuildConfig.GOOGLE_CLIENT_ID != null ? BuildConfig.GOOGLE_CLIENT_ID : "");
        info.put("signingSha1", context != null ? getAppSigningSha1(context) : "");
        call.resolve(info);
    }

    private void requestGmailAuthorization(
        AppCompatActivity activity,
        PluginCall call,
        @Nullable String accountEmail,
        boolean allowInteractiveResolution
    ) {
        AuthorizationRequest.Builder reqBuilder = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(GMAIL_READONLY_SCOPE)));

        if (accountEmail != null && !accountEmail.isEmpty()) {
            reqBuilder.setAccount(new Account(accountEmail, GOOGLE_ACCOUNT_TYPE));
        }

        AuthorizationRequest authRequest = reqBuilder.build();

        Identity.getAuthorizationClient(activity)
            .authorize(authRequest)
            .addOnSuccessListener(activity, authorizationResult -> {
                if (authorizationResult.hasResolution()) {
                    if (!allowInteractiveResolution) {
                        rejectLogged(
                            call,
                            ERR_RESOLUTION_REQUIRED,
                            "authorize(silent) | hasResolution=true (no se modifica el estado local)."
                        );
                        return;
                    }
                    PendingIntent pendingIntent = authorizationResult.getPendingIntent();
                    if (pendingIntent == null || authResolutionLauncher == null) {
                        rejectLogged(
                            call,
                            ERR_AUTH_ERROR,
                            "authorize | pendingIntent=" + (pendingIntent != null) +
                                " launcher=" + (authResolutionLauncher != null)
                        );
                        return;
                    }
                    pendingAuthCall = call;
                    pendingAccountEmail = accountEmail;
                    try {
                        Log.i(TAG, "Lanzando PendingIntent de autorización de Google...");
                        IntentSenderRequest senderRequest =
                            new IntentSenderRequest.Builder(pendingIntent.getIntentSender()).build();
                        authResolutionLauncher.launch(senderRequest);
                    } catch (Exception e) {
                        pendingAuthCall = null;
                        pendingAccountEmail = null;
                        rejectLogged(call, ERR_AUTH_ERROR, formatThrowable("launchResolution", e));
                    }
                    return;
                }

                resolveWithAuthorizationResult(activity, call, authorizationResult, accountEmail);
            })
            .addOnFailureListener(activity, e -> {
                String diag = formatThrowable(allowInteractiveResolution ? "authorize" : "authorize(silent)", e);
                if (!hasInternetConnection(activity)) {
                    rejectLogged(call, ERR_NO_INTERNET, diag);
                    return;
                }
                if (e instanceof ApiException) {
                    int statusCode = ((ApiException) e).getStatusCode();
                    String code = mapApiStatusCode(statusCode, allowInteractiveResolution);
                    rejectLogged(call, code, diag);
                    return;
                }
                rejectLogged(call, ERR_AUTH_ERROR, diag);
            });
    }

    private void handleAuthorizationActivityResult(ActivityResult result) {
        PluginCall call = pendingAuthCall;
        String email = pendingAccountEmail;
        pendingAuthCall = null;
        pendingAccountEmail = null;

        if (call == null) {
            return;
        }

        AppCompatActivity activity = getActivity();
        if (activity == null) {
            rejectLogged(call, ERR_AUTH_ERROR, "activityResult | Actividad no disponible.");
            return;
        }

        int resultCode = result.getResultCode();
        Intent data = result.getData();
        String extraKeys = describeExtraKeys(data);

        Log.i(
            TAG,
            "handleAuthorizationActivityResult | resultCode=" + resultCode +
                " | hasData=" + (data != null) +
                " | extraKeys=" + extraKeys
        );

        if (data != null) {
            try {
                AuthorizationResult authResult =
                    Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data);
                if (resultCode == Activity.RESULT_OK) {
                    resolveWithAuthorizationResult(activity, call, authResult, email);
                    return;
                }
                String summary =
                    "activityResult | resultCode=" + resultCode +
                        " | hasToken=" + (authResult.getAccessToken() != null && !authResult.getAccessToken().isEmpty()) +
                        " | scopesCount=" + (authResult.getGrantedScopes() != null ? authResult.getGrantedScopes().size() : 0) +
                        " | extraKeys=" + extraKeys;
                if (resultCode == Activity.RESULT_CANCELED) {
                    rejectLogged(call, ERR_PERMISSION_DENIED, "Cancelado por el usuario | " + summary);
                } else {
                    rejectLogged(call, ERR_AUTH_ERROR, summary);
                }
                return;
            } catch (ApiException e) {
                int statusCode = e.getStatusCode();
                String diag =
                    formatThrowable("getAuthorizationResultFromIntent(resultCode=" + resultCode + ")", e) +
                        " | extraKeys=" + extraKeys;
                String code = mapApiStatusCode(statusCode, true);
                rejectLogged(call, code, diag);
                return;
            } catch (Exception e) {
                String diag =
                    formatThrowable("getAuthorizationResultFromIntent(resultCode=" + resultCode + ")", e) +
                        " | extraKeys=" + extraKeys;
                rejectLogged(call, ERR_AUTH_ERROR, diag);
                return;
            }
        }

        if (resultCode == Activity.RESULT_CANCELED) {
            rejectLogged(call, ERR_PERMISSION_DENIED, "Cancelado por el usuario (RESULT_CANCELED, data=null).");
            return;
        }

        rejectLogged(call, ERR_AUTH_ERROR, "activityResult | resultCode=" + resultCode + " | data=null");
    }

    private void resolveWithAuthorizationResult(
        AppCompatActivity activity,
        PluginCall call,
        AuthorizationResult authorizationResult,
        @Nullable String fallbackEmail
    ) {
        String accessToken = authorizationResult.getAccessToken();
        if (accessToken == null || accessToken.isEmpty()) {
            rejectLogged(
                call,
                ERR_CONFIG_ERROR,
                "resolveResult | accessToken vacío (sin token de Gmail)."
            );
            return;
        }

        List<String> scopes = authorizationResult.getGrantedScopes();
        if (scopes == null || !scopes.contains(GMAIL_READONLY_SCOPE)) {
            int count = scopes != null ? scopes.size() : 0;
            rejectLogged(
                call,
                ERR_PERMISSION_DENIED,
                "resolveResult | El usuario no concedió gmail.readonly (grantedScopesCount=" + count + ")."
            );
            return;
        }

        String resolvedEmail = null;
        try {
            GoogleSignInAccount signInAccount = authorizationResult.toGoogleSignInAccount();
            if (signInAccount != null && signInAccount.getEmail() != null) {
                String trimmed = signInAccount.getEmail().trim().toLowerCase(Locale.US);
                if (!trimmed.isEmpty()) {
                    resolvedEmail = trimmed;
                }
            }
        } catch (Exception ignored) {
            // Continuar con respaldo
        }

        if ((resolvedEmail == null || resolvedEmail.isEmpty()) &&
            fallbackEmail != null && !fallbackEmail.trim().isEmpty()) {
            resolvedEmail = fallbackEmail.trim().toLowerCase(Locale.US);
        }

        if (resolvedEmail != null && !resolvedEmail.isEmpty()) {
            finishResolveWithEmail(activity, call, accessToken, scopes, resolvedEmail);
            return;
        }

        bgExecutor.execute(() -> {
            String profileEmail = fetchGmailProfileEmail(accessToken);
            activity.runOnUiThread(() ->
                finishResolveWithEmail(activity, call, accessToken, scopes, profileEmail)
            );
        });
    }

    private void finishResolveWithEmail(
        AppCompatActivity activity,
        PluginCall call,
        String accessToken,
        List<String> scopes,
        @Nullable String email
    ) {
        if (email != null && !email.isEmpty()) {
            SecureTokenStore.saveAccountToken(activity.getApplicationContext(), email, accessToken);
        }

        Log.i(TAG, "Autorización de Gmail completada correctamente (scope gmail.readonly concedido).");

        JSObject payload = new JSObject();
        payload.put("accessToken", accessToken);
        JSArray scopeArray = new JSArray();
        for (String scope : scopes) {
            scopeArray.put(scope);
        }
        payload.put("grantedScopes", scopeArray);
        if (email != null && !email.isEmpty()) {
            payload.put("email", email);
        }
        call.resolve(payload);
    }

    @Nullable
    private String fetchGmailProfileEmail(String accessToken) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/profile");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            if (conn.getResponseCode() != 200) {
                return null;
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            JSONObject obj = new JSONObject(sb.toString());
            String addr = obj.optString("emailAddress", "").trim().toLowerCase(Locale.US);
            return addr.isEmpty() ? null : addr;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void revokeTokenRemote(String token) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://oauth2.googleapis.com/revoke");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            String body = "token=" + URLEncoder.encode(token, "UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
            conn.getResponseCode();
        } catch (Exception ignored) {
            // No interrumpir desconexión local si falla la revocación remota
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private String mapApiStatusCode(int statusCode, boolean allowInteractiveResolution) {
        if (statusCode == CommonStatusCodes.NETWORK_ERROR || statusCode == CommonStatusCodes.TIMEOUT) {
            return ERR_NO_INTERNET;
        }
        if (statusCode == CommonStatusCodes.CANCELED || statusCode == 12501) {
            return ERR_PERMISSION_DENIED;
        }
        if (statusCode == CommonStatusCodes.API_NOT_CONNECTED || statusCode == 16) {
            return ERR_ACCESS_TEMP_DISABLED;
        }
        if (statusCode == CommonStatusCodes.DEVELOPER_ERROR ||
            statusCode == 12500 ||
            statusCode == CommonStatusCodes.INVALID_ACCOUNT ||
            statusCode == CommonStatusCodes.INTERNAL_ERROR ||
            statusCode == CommonStatusCodes.ERROR) {
            return ERR_CONFIG_ERROR;
        }
        if (statusCode == CommonStatusCodes.SIGN_IN_REQUIRED ||
            statusCode == CommonStatusCodes.RESOLUTION_REQUIRED) {
            return allowInteractiveResolution ? ERR_CONFIG_ERROR : ERR_RESOLUTION_REQUIRED;
        }
        return ERR_AUTH_ERROR;
    }

    private String formatThrowable(String stage, Throwable e) {
        if (e instanceof ApiException) {
            ApiException api = (ApiException) e;
            int code = api.getStatusCode();
            String codeName = getDetailedStatusName(code);
            String msg = api.getMessage() != null ? api.getMessage() : "";
            return stage + " | ApiException code=" + code + " (" + codeName + ") | " + msg;
        }
        return stage + " | " + e.getClass().getSimpleName() + " | " + e.getMessage();
    }

    private String getDetailedStatusName(int statusCode) {
        switch (statusCode) {
            case 12500:
                return "SIGN_IN_FAILED (12500)";
            case 12501:
                return "SIGN_IN_CANCELLED (12501)";
            case 12502:
                return "SIGN_IN_CURRENTLY_IN_PROGRESS (12502)";
            default:
                return CommonStatusCodes.getStatusCodeString(statusCode);
        }
    }

    private String describeExtraKeys(@Nullable Intent data) {
        if (data == null) return "none";
        Bundle extras = data.getExtras();
        if (extras == null || extras.isEmpty()) return "empty";
        Set<String> keys = extras.keySet();
        StringBuilder sb = new StringBuilder();
        for (String k : keys) {
            if (sb.length() > 0) sb.append(",");
            sb.append(k);
        }
        return sb.toString();
    }

    private void rejectLogged(PluginCall call, String errorCode, String diagnosticMessage) {
        Log.e(TAG, "[" + errorCode + "] " + diagnosticMessage);
        call.reject(diagnosticMessage, errorCode);
    }

    private String getAppSigningSha1(Context context) {
        try {
            PackageManager pm = context.getPackageManager();
            Signature[] signatures;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = pm.getPackageInfo(
                    context.getPackageName(),
                    PackageManager.GET_SIGNING_CERTIFICATES
                );
                if (info.signingInfo == null) return "";
                signatures = info.signingInfo.hasMultipleSigners()
                    ? info.signingInfo.getApkContentsSigners()
                    : info.signingInfo.getSigningCertificateHistory();
            } else {
                @SuppressWarnings("deprecation")
                PackageInfo info = pm.getPackageInfo(
                    context.getPackageName(),
                    PackageManager.GET_SIGNATURES
                );
                signatures = info.signatures;
            }
            if (signatures == null || signatures.length == 0) return "";
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(signatures[0].toByteArray());
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < digest.length; i++) {
                if (i > 0) sb.append(':');
                sb.append(String.format(Locale.US, "%02X", digest[i]));
            }
            return sb.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    private boolean hasInternetConnection(Context context) {
        ConnectivityManager cm =
            (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Network active = cm.getActiveNetwork();
            if (active == null) {
                return false;
            }
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        }
        NetworkInfo info = cm.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }
}

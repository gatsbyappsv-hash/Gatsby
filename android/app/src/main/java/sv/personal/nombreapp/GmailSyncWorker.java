package sv.personal.nombreapp;

import android.accounts.Account;
import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * Worker periódico de sincronización en segundo plano (cada 15 a 30 minutos).
 * Recorre cada cuenta conectada por separado usando setAccount(new Account(email, "com.google")).
 * Nunca guarda cuerpos de correo ni registra logs sensibles.
 */
public class GmailSyncWorker extends Worker {

    private static final String GMAIL_READONLY_SCOPE =
        "https://www.googleapis.com/auth/gmail.readonly";

    public GmailSyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        Set<String> emails = SecureTokenStore.getConnectedEmails(context);
        if (emails.isEmpty()) {
            return Result.success();
        }

        boolean anyRefreshed = false;
        for (String email : emails) {
            if (email == null || email.trim().isEmpty()) continue;
            try {
                AuthorizationRequest authRequest = AuthorizationRequest.builder()
                    .setRequestedScopes(Collections.singletonList(new Scope(GMAIL_READONLY_SCOPE)))
                    .setAccount(new Account(email.trim(), "com.google"))
                    .build();

                AuthorizationResult result = Tasks.await(
                    Identity.getAuthorizationClient(context).authorize(authRequest),
                    20,
                    TimeUnit.SECONDS
                );

                if (result != null && !result.hasResolution()) {
                    String token = result.getAccessToken();
                    if (token != null && !token.isEmpty()) {
                        SecureTokenStore.saveAccountToken(context, email, token);
                        anyRefreshed = true;
                    }
                }
            } catch (Exception ignored) {
                // Continuar con las demás cuentas sin afectarlas
            }
        }

        if (anyRefreshed) {
            SecureTokenStore.markBackgroundSyncNow(context);
        }
        return Result.success();
    }
}

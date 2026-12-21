package dev.zzj.pionarcade;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.ProxyInfo;
import android.os.Bundle;
import android.system.ErrnoException;
import android.system.Os;

import dev.invar.MainActivity;

/** Entry Activity setting Pion Arcade asset/save/proxy env vars before Invar boots. */
public final class ArcadeActivity extends MainActivity {
    private void exportProxyEnv() throws ErrnoException {
        String existing = Os.getenv("HTTPS_PROXY");
        if (existing != null && !existing.isEmpty()) {
            return;
        }
        String host = null;
        int port = 0;
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm != null) {
            ProxyInfo pi = cm.getDefaultProxy();
            if (pi != null && pi.getHost() != null && !pi.getHost().isEmpty() && pi.getPort() > 0) {
                host = pi.getHost();
                port = pi.getPort();
            }
        }
        if (host == null || port <= 0) {
            String jh = System.getProperty("http.proxyHost");
            String jp = System.getProperty("http.proxyPort");
            if (jh != null && !jh.isEmpty() && jp != null && !jp.isEmpty()) {
                try {
                    int parsed = Integer.parseInt(jp.trim());
                    if (parsed > 0) {
                        host = jh.trim();
                        port = parsed;
                    }
                } catch (NumberFormatException ignored) {
                }
            }
        }
        if (host != null && port > 0) {
            String url = "http://" + host + ":" + port;
            Os.setenv("HTTP_PROXY", url, true);
            Os.setenv("HTTPS_PROXY", url, true);
        }
    }

    @Override
    protected void onCreate(Bundle saved) {
        try {
            Os.setenv("GP_DATA_DIR", getFilesDir().getAbsolutePath(), true);
            Os.setenv("GP_APK_PATH", getApplicationInfo().sourceDir, true);
            Os.setenv("GP_ASSETS_PREFIX", "assets", true);
            exportProxyEnv();
        } catch (ErrnoException e) {
            android.util.Log.e("PionArcade", "Failed to set env vars", e);
        }
        super.onCreate(saved);
        getWindow().getDecorView().setBackgroundColor(android.graphics.Color.BLACK);
        dev.invar.PionDarkWebViewHook.install();
    }
}

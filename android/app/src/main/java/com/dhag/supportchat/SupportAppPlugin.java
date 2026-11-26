package com.dhag.supportchat;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import android.webkit.CookieManager;

@CapacitorPlugin(name = "SupportApp")
public class SupportAppPlugin extends Plugin {
    private boolean saving = false;

    @PluginMethod
    public void version(PluginCall call) {
        try {
            var info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("versionCode", info.versionCode);
            result.put("versionName", info.versionName);
            call.resolve(result);
        } catch (Exception e) { call.reject("Cannot read app version", e); }
    }

    @PluginMethod
    public void openUpdate(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.matches("https://downloads\\.d-hag\\.com/chatbox/dhag-support-chat-v[0-9.]+\\.apk")) {
            call.reject("Untrusted update URL"); return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            call.resolve();
        } catch (Exception e) { call.reject("Cannot open update download", e); }
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name", "");
        String data = call.getString("data", "");
        String url = call.getString("url", "");
        if (!url.isEmpty() && !url.matches("https://chat\\.d-hag\\.com/api/files/[0-9a-f-]{36}\\?download=1")) {
            call.reject("Untrusted attachment URL"); return;
        }
        if (saving) { call.reject("A save dialog is already open"); return; }
        if (name.isEmpty() || name.length() > 180 || name.matches(".*[\\x00-\\x1f/\\\\].*") || data.length() > 13981016) {
            call.reject("Invalid attachment"); return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        try { saving = true; startActivityForResult(call, intent, "fileCreated"); }
        catch (Exception e) { saving = false; call.reject("Cannot open save dialog", e); }
    }

    @ActivityCallback
    private void fileCreated(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            saving = false; call.resolve(); return;
        }
        Uri uri = result.getData().getData();
        new Thread(() -> {
            try (OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                if (output == null) throw new IllegalStateException("Cannot write file");
                String url = call.getString("url", "");
                if (!url.isEmpty()) {
                    HttpsURLConnection connection = (HttpsURLConnection) new URL(url).openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(30000);
                    connection.setReadTimeout(60000);
                    String cookie = CookieManager.getInstance().getCookie("https://chat.d-hag.com");
                    if (cookie != null) connection.setRequestProperty("Cookie", cookie);
                    try {
                        if (connection.getResponseCode() != 200) throw new IllegalStateException("Download not authorized or unavailable");
                        long expected = connection.getContentLengthLong();
                        long total = 0;
                        try (InputStream input = connection.getInputStream()) {
                            byte[] buffer = new byte[65536];
                            int count;
                            while ((count = input.read(buffer)) != -1) {
                                total += count;
                                if (total > 500L * 1024 * 1024) throw new IllegalArgumentException("File too large");
                                output.write(buffer, 0, count);
                            }
                        }
                        if (expected >= 0 && total != expected) throw new IllegalStateException("Incomplete download");
                    } finally { connection.disconnect(); }
                } else {
                    byte[] bytes = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
                    if (bytes.length > 10 * 1024 * 1024) throw new IllegalArgumentException("Legacy file too large");
                    output.write(bytes);
                }
                call.resolve();
            } catch (Exception e) {
                try { android.provider.DocumentsContract.deleteDocument(getContext().getContentResolver(), uri); } catch (Exception ignored) { }
                call.reject("Could not save attachment. Retry with a stable connection.", e);
            } finally { saving = false; }
        }).start();
    }
}

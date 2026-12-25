package com.lingotrack.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "AudioPermissions",
    permissions = {
        @Permission(
            strings = { Manifest.permission.RECORD_AUDIO },
            alias = AudioPermissionsPlugin.MIC_ALIAS
        )
    }
)
public class AudioPermissionsPlugin extends Plugin {

    static final String MIC_ALIAS = "microphone";
    private static final String PREFS_NAME = "lingotrack_audio_perms";
    private static final String KEY_PROMPTED = "mic_prompted_once";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private String resolveState() {
        if (
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            return "granted";
        }
        boolean prompted = prefs().getBoolean(KEY_PROMPTED, false);
        if (!prompted) {
            return "prompt";
        }
        boolean showRationale =
            getActivity() != null &&
            ActivityCompat.shouldShowRequestPermissionRationale(getActivity(), Manifest.permission.RECORD_AUDIO);
        return showRationale ? "denied" : "permanently-denied";
    }

    @PluginMethod
    public void checkMicrophonePermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("state", resolveState());
        call.resolve(result);
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (getPermissionState(MIC_ALIAS) == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("state", "granted");
            call.resolve(result);
            return;
        }
        prefs().edit().putBoolean(KEY_PROMPTED, true).apply();
        requestPermissionForAlias(MIC_ALIAS, call, "micPermissionCallback");
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("state", resolveState());
        call.resolve(result);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", getContext().getPackageName(), null)
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        JSObject result = new JSObject();
        result.put("opened", true);
        call.resolve(result);
    }
}

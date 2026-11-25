package com.onrender.puriflow_logistics.twa;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * V10.1 A1 (the owner, 23 November 2026: "proper GPS … currently the app only tracks once it's open"): what this phone
 * allows the app, and the ways to change it — the three settings the leading driver apps have their drivers set
 * (Onfleet, Detrack, FleetWatcher): location "Allow all the time", battery not optimised (Unrestricted), notifications
 * on (the on-duty notification of the background location service). Read by the web app's "Set up this phone" card
 * (apps/web/src/state/phoneSetup.ts); an app built before this plugin answers nothing and the card stays away.
 */
@CapacitorPlugin(
    name = "PhoneSetup",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "background", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class PhoneSetupPlugin extends Plugin {

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean locationOn() {
        return granted(Manifest.permission.ACCESS_FINE_LOCATION);
    }

    /** Android 10 and later ask for "all the time" apart; before 10, location given is location in the background too. */
    private boolean locationAlways() {
        return locationOn() && (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || granted(Manifest.permission.ACCESS_BACKGROUND_LOCATION));
    }

    private boolean notificationsOn() {
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    }

    private boolean batteryUnrestricted() {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm == null || pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    private JSObject state() {
        JSObject r = new JSObject();
        r.put("location", locationOn());
        r.put("locationAlways", locationAlways());
        r.put("notifications", notificationsOn());
        r.put("battery", batteryUnrestricted());
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("maker", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER);
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            r.put("versionName", info.versionName);
            long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
            r.put("versionCode", code);
        } catch (PackageManager.NameNotFoundException e) {
            /* the app's own package is always there */
        }
        return r;
    }

    @PluginMethod
    public void check(PluginCall call) {
        call.resolve(state());
    }

    /** Location first ("While using the app"), then "Allow all the time" (Android 11 and later open its settings page for it). */
    @PluginMethod
    public void askLocation(PluginCall call) {
        if (!locationOn()) {
            requestPermissionForAlias("location", call, "afterPermission");
            return;
        }
        if (!locationAlways()) {
            requestPermissionForAlias("background", call, "afterPermission");
            return;
        }
        call.resolve(state());
    }

    @PluginMethod
    public void askNotifications(PluginCall call) {
        if (!notificationsOn() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !granted(Manifest.permission.POST_NOTIFICATIONS)) {
            requestPermissionForAlias("notifications", call, "afterPermission");
            return;
        }
        if (!notificationsOn()) openNotificationSettings();
        call.resolve(state());
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        call.resolve(state());
    }

    /** The phone's own question "Let the app always run in the background?" (the answer is read when the app is back). */
    @PluginMethod
    public void askBattery(PluginCall call) {
        if (!batteryUnrestricted()) {
            try {
                start(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName())));
            } catch (Exception e) {
                openAppSettings();
            }
        }
        call.resolve(state());
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        openAppSettings();
        call.resolve(state());
    }

    private void start(Intent intent) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
    }

    private void openAppSettings() {
        start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())));
    }

    private void openNotificationSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            try {
                start(intent);
                return;
            } catch (Exception e) {
                /* below */
            }
        }
        openAppSettings();
    }
}

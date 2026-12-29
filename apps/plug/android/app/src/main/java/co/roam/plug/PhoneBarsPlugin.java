package co.roam.plug;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;
import android.view.Window;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The clock and the phone's own buttons (Back, Home, Recent) follow the app's light or dark look, not the phone's. */
@CapacitorPlugin(name = "PhoneBars")
public class PhoneBarsPlugin extends Plugin {

    @PluginMethod
    public void setLook(PluginCall call) {
        boolean lightPage = Boolean.TRUE.equals(call.getBoolean("lightPage", false));
        // Before Android 15 they sit on the system's own bars, not on our page: leave them alone.
        if (Build.VERSION.SDK_INT < 35) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setAppearanceLightNavigationBars(lightPage);
            bars.setAppearanceLightStatusBars(lightPage);
            call.resolve();
        });
    }

    /** Off for the whole app in the phone's settings. */
    @PluginMethod
    public void alertsOn(PluginCall call) {
        JSObject answer = new JSObject();
        answer.put("on", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(answer);
    }

    @PluginMethod
    public void openAlertSettings(PluginCall call) {
        Intent page = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        page.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        // Before Android 8.
        page.putExtra("app_package", getContext().getPackageName());
        page.putExtra("app_uid", getContext().getApplicationInfo().uid);
        getActivity().startActivity(page);
        call.resolve();
    }

    /** The page itself is always told "not asked yet", even after location was allowed. It never asks. */
    @PluginMethod
    public void locationAllowed(PluginCall call) {
        boolean on = false;
        for (String p : new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }) {
            on = on || ContextCompat.checkSelfPermission(getContext(), p) == PackageManager.PERMISSION_GRANTED;
        }
        JSObject answer = new JSObject();
        answer.put("on", on);
        call.resolve(answer);
    }
}

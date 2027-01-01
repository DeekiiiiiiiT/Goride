package co.roam.plug.partners;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;
import android.view.Window;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.view.WindowCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The phone's own buttons (Back, Home, Recent) follow the app's light or dark look, not the phone's. */
@CapacitorPlugin(name = "PhoneBars")
public class PhoneBarsPlugin extends Plugin {

    @PluginMethod
    public void setButtons(PluginCall call) {
        boolean lightPage = Boolean.TRUE.equals(call.getBoolean("lightPage", false));
        // Before Android 15 the buttons sit on the system's own bar, not on our page: leave them alone.
        if (Build.VERSION.SDK_INT < 35) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowCompat.getInsetsController(window, window.getDecorView()).setAppearanceLightNavigationBars(lightPage);
            call.resolve();
        });
    }

    /** Off for the whole app, or only for the kind asked about ("reorder", "jobs"), in the phone's settings. An empty kind: only the whole app. */
    @PluginMethod
    public void alertsOn(PluginCall call) {
        boolean on = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        if (on && Build.VERSION.SDK_INT >= 26) {
            NotificationChannel kind = getContext().getSystemService(NotificationManager.class).getNotificationChannel(call.getString("channel", "reorder"));
            on = kind == null || kind.getImportance() != NotificationManager.IMPORTANCE_NONE;
        }
        JSObject answer = new JSObject();
        answer.put("on", on);
        call.resolve(answer);
    }
}

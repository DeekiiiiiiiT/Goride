package co.roamenterprise.driver;

import android.os.Build;
import android.view.Window;
import androidx.core.view.WindowCompat;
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
}

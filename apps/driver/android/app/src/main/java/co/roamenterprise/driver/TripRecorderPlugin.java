package co.roamenterprise.driver;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.location.LocationManager;
import android.os.Build;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;

/** The page's side of the trip recorder: start, read, discard. See src/services/tripRecorder.ts. */
@CapacitorPlugin(
    name = "TripRecorder",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class TripRecorderPlugin extends Plugin {

    /** Also carries on with a trip after the app was closed: its points on file are kept. */
    @PluginMethod
    public void start(PluginCall call) {
        String tripId = call.getString("tripId");
        Long startedAt = call.getLong("startedAt");
        if (!TripPointStore.isSafeId(tripId) || startedAt == null) {
            call.reject("tripId and startedAt are needed", "BAD_CALL");
            return;
        }
        Context c = getContext();
        if (!TripRecorderService.hasLocationPermission(c)) {
            call.reject("Location permission denied", "NO_PERMISSION");
            return;
        }
        if (TripRecorderService.tooLong(startedAt)) {
            call.reject("The trip is too old to record", "TOO_LONG");
            return;
        }
        TripPointStore.deleteOthers(c, tripId);
        TripPointStore.setActive(c, tripId, startedAt);
        try {
            // The app is on screen here, so a plain start is allowed; the service puts up its notification itself.
            c.startService(new Intent(c, TripRecorderService.class));
            call.resolve();
        } catch (IllegalStateException inBackground) {
            call.reject("Open the app to record", "NOT_ON_SCREEN");
        }
    }

    @PluginMethod
    public void getPoints(PluginCall call) {
        String tripId = call.getString("tripId");
        if (!TripPointStore.isSafeId(tripId)) {
            call.reject("tripId is needed", "BAD_CALL");
            return;
        }
        Context c = getContext();
        try {
            JSONObject read = TripPointStore.read(c, tripId, Math.max(0, call.getInt("after", 0)));
            LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
            read.put("recording", tripId.equals(TripRecorderService.recordingTrip));
            read.put("locationOn", LocationManagerCompat.isLocationEnabled(lm));
            read.put("allowed", TripRecorderService.hasLocationPermission(c));
            call.resolve(JSObject.fromJSONObject(read));
        } catch (Exception e) {
            call.reject("Could not read the trip", "READ_FAILED");
        }
    }

    /** Ends the recording and deletes its points: the trip is saved, cancelled, or the driver signed out. */
    @PluginMethod
    public void discard(PluginCall call) {
        Context c = getContext();
        String tripId = call.getString("tripId");
        String active = TripPointStore.activeTrip(c);
        if (tripId == null || tripId.equals(active)) {
            TripPointStore.clearActive(c);
            c.stopService(new Intent(c, TripRecorderService.class));
            TripRecorderService.clearPaused(c);
        }
        if (tripId == null) {
            TripPointStore.deleteOthers(c, null);
        } else if (TripPointStore.isSafeId(tripId)) {
            TripPointStore.delete(c, tripId);
        }
        call.resolve();
    }

    /** Android 13+: without it the trip still records, only the notification is hidden. */
    @PluginMethod
    public void askNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve();
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsAnswered");
    }

    @PermissionCallback
    private void notificationsAnswered(PluginCall call) {
        call.resolve();
    }
}

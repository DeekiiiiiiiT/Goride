package co.roamenterprise.driver;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationListenerCompat;
import androidx.core.location.LocationManagerCompat;
import androidx.core.location.LocationRequestCompat;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Records the running trip's route with the screen locked or another app in front (Maps, Waze, Uber).
 * Android stops giving a page locations once it is off screen; a service with an ongoing notification keeps them.
 * Starts with the trip (from the open app) and stops when the trip is completed or cancelled.
 */
public class TripRecorderService extends Service {
    private static final String CHANNEL = "trip_recording";
    private static final int NOTIFICATION_ID = 4107;
    private static final int PAUSED_NOTIFICATION_ID = 4108;
    private static final long INTERVAL_MS = 3_000;
    private static final long HEARTBEAT_MS = 30_000;
    private static final float MIN_MOVE_M = 10f;
    private static final float MAX_ACCURACY_M = 100f;
    /** A trip nobody ended: stop using the location, the route up to here is kept. */
    static final long MAX_TRIP_MS = 12L * 60 * 60 * 1000;

    static volatile String recordingTrip = null;

    private HandlerThread thread;
    private LocationManager manager;
    private String tripId;
    private long startedAt;
    private Location lastSaved;

    private final LocationListenerCompat listener = new LocationListenerCompat() {
        @Override
        public void onLocationChanged(@NonNull Location location) {
            onFix(location);
        }
        // onProviderEnabled/Disabled: the default does nothing. Fixes come again by themselves when location is turned on.
    };

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // intent is null when Android restarts a killed service: carry on with the trip on file.
        String id = TripPointStore.activeTrip(this);
        startedAt = TripPointStore.activeStartedAt(this);
        if (id == null || tooLong(startedAt)) {
            finish();
            return START_NOT_STICKY;
        }
        if (!hasLocationPermission(this)) {
            pause();
            return START_NOT_STICKY;
        }
        try {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                runningNotification(),
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0
            );
            getSystemService(NotificationManager.class).cancel(PAUSED_NOTIFICATION_ID);
            // From the open app (intent): always ask anew. A restart by Android (null) may have got no locations.
            if (thread == null || intent != null || !id.equals(tripId)) {
                stopUpdates();
                tripId = id;
                lastSaved = null;
                startUpdates();
            }
            recordingTrip = id;
        } catch (RuntimeException refused) {
            // Restarted in the background without "allow all the time": Android refuses. The driver opens the app to go on.
            pause();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopUpdates();
        recordingTrip = null;
        super.onDestroy();
    }

    private void startUpdates() {
        manager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        thread = new HandlerThread("trip-recorder");
        thread.start();
        Handler handler = new Handler(thread.getLooper());
        String provider = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && manager.hasProvider(LocationManager.FUSED_PROVIDER)
            ? LocationManager.FUSED_PROVIDER
            : LocationManager.GPS_PROVIDER;
        LocationRequestCompat request = new LocationRequestCompat.Builder(INTERVAL_MS)
            .setQuality(LocationRequestCompat.QUALITY_HIGH_ACCURACY)
            .setMinUpdateIntervalMillis(1_000)
            .setMaxUpdateDelayMillis(0)
            .build();
        if (hasLocationPermission(this)) {
            LocationManagerCompat.requestLocationUpdates(manager, provider, request, handler::post, listener);
        }
    }

    private void stopUpdates() {
        if (manager != null && hasLocationPermission(this)) {
            LocationManagerCompat.removeUpdates(manager, listener);
        }
        if (thread != null) {
            thread.quitSafely();
            thread = null;
        }
    }

    private void onFix(Location location) {
        String id = tripId;
        // The trip may have ended while this fix was on its way.
        if (id == null || !id.equals(TripPointStore.activeTrip(this))) {
            return;
        }
        if (tooLong(startedAt)) {
            finish();
            return;
        }
        if (location.hasAccuracy() && location.getAccuracy() > MAX_ACCURACY_M) {
            return;
        }
        if (lastSaved != null) {
            long sinceMs = (location.getElapsedRealtimeNanos() - lastSaved.getElapsedRealtimeNanos()) / 1_000_000;
            // Standing still: one point every 30 s proves the recording is alive.
            if (sinceMs <= 0 || (location.distanceTo(lastSaved) < MIN_MOVE_M && sinceMs < HEARTBEAT_MS)) {
                return;
            }
        }
        // The phone's own clock, the same one the trip's start and end use.
        long ageMs = (SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos()) / 1_000_000;
        try {
            JSONObject p = new JSONObject()
                .put("lat", round(location.getLatitude(), 1e6))
                .put("lon", round(location.getLongitude(), 1e6))
                .put("timestamp", System.currentTimeMillis() - Math.max(0, ageMs));
            if (location.hasAccuracy()) {
                p.put("accuracy", round(location.getAccuracy(), 10));
            }
            if (location.hasSpeed()) {
                p.put("speed", round(location.getSpeed(), 10));
            }
            if (location.hasBearing()) {
                p.put("heading", Math.round(location.getBearing()));
            }
            TripPointStore.append(this, id, p);
            lastSaved = location;
        } catch (JSONException | java.io.IOException notSaved) {
            // Phone full: the next fix tries again; the trip end marks the gap.
        }
    }

    private static double round(double v, double by) {
        return Math.round(v * by) / by;
    }

    static boolean tooLong(long startedAt) {
        return System.currentTimeMillis() - startedAt > MAX_TRIP_MS;
    }

    static boolean hasLocationPermission(Context c) {
        return ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void finish() {
        recordingTrip = null;
        stopUpdates();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** Recording had to stop while the trip goes on: say so, one tap opens the app and it goes on. */
    private void pause() {
        finish();
        getSystemService(NotificationManager.class).notify(
            PAUSED_NOTIFICATION_ID,
            base()
                .setContentTitle("Trip recording paused")
                .setContentText("Tap to keep recording your route.")
                .setAutoCancel(true)
                .build()
        );
    }

    static void clearPaused(Context c) {
        c.getSystemService(NotificationManager.class).cancel(PAUSED_NOTIFICATION_ID);
    }

    private Notification runningNotification() {
        return base()
            .setContentTitle("Trip in progress")
            .setContentText("Recording your route until you end the trip.")
            .setOngoing(true)
            .setWhen(startedAt)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    private NotificationCompat.Builder base() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Trip recording", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Shows while a trip is being recorded.");
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_trip_recording)
            .setColor(0xFF006D43)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setSilent(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }
}

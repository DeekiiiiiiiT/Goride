package co.roamenterprise.driver;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The running trip's route, one point a line, in the app's private folder. A point is on the phone as soon as
 * it is made, so a killed app loses nothing. Never logged, never backed up (allowBackup is off).
 */
final class TripPointStore {
    private static final String PREFS = "trip_recorder";
    private static final Pattern SAFE_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final Object LOCK = new Object();

    private TripPointStore() {}

    static boolean isSafeId(String tripId) {
        return tripId != null && SAFE_ID.matcher(tripId).matches();
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void setActive(Context c, String tripId, long startedAt) {
        prefs(c).edit().putString("tripId", tripId).putLong("startedAt", startedAt).commit();
    }

    static void clearActive(Context c) {
        prefs(c).edit().clear().commit();
    }

    /** The trip being recorded, or null. Survives the app being killed. */
    static String activeTrip(Context c) {
        return prefs(c).getString("tripId", null);
    }

    static long activeStartedAt(Context c) {
        return prefs(c).getLong("startedAt", 0);
    }

    private static File dir(Context c) {
        return new File(c.getFilesDir(), "trip-recorder");
    }

    private static File file(Context c, String tripId) {
        return new File(dir(c), tripId + ".jsonl");
    }

    static void append(Context c, String tripId, JSONObject point) throws IOException {
        synchronized (LOCK) {
            File folder = dir(c);
            if (!folder.isDirectory() && !folder.mkdirs()) {
                throw new IOException("No room for the trip file");
            }
            File f = file(c, tripId);
            // Killed half-way through a line: start a new line, so only that one point is lost.
            boolean torn = false;
            if (f.length() > 0) {
                try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
                    r.seek(f.length() - 1);
                    torn = r.read() != '\n';
                }
            }
            try (FileOutputStream out = new FileOutputStream(f, true)) {
                out.write(((torn ? "\n" : "") + point + "\n").getBytes(StandardCharsets.UTF_8));
            }
        }
    }

    /** Points after line `after`, and the line to ask from next time. */
    static JSONObject read(Context c, String tripId, int after) throws IOException, JSONException {
        JSONArray points = new JSONArray();
        int line = 0;
        synchronized (LOCK) {
            File f = file(c, tripId);
            if (f.exists()) {
                try (BufferedReader in = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
                    String text;
                    while ((text = in.readLine()) != null) {
                        line++;
                        if (line <= after) {
                            continue;
                        }
                        try {
                            points.put(new JSONObject(text));
                        } catch (JSONException torn) {
                            // A half-written line from a killed app.
                        }
                    }
                }
            }
        }
        return new JSONObject().put("points", points).put("next", line);
    }

    static void delete(Context c, String tripId) {
        synchronized (LOCK) {
            file(c, tripId).delete();
        }
    }

    /** Every trip file but this one (null = all). */
    static void deleteOthers(Context c, String keepTripId) {
        synchronized (LOCK) {
            File[] files = dir(c).listFiles();
            if (files == null) {
                return;
            }
            for (File f : files) {
                if (keepTripId == null || !f.getName().equals(keepTripId + ".jsonl")) {
                    f.delete();
                }
            }
        }
    }
}

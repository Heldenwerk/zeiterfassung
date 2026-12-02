package de.gymstar.hallenwecker;

import android.Manifest;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingClient;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

// Meldet die gespeicherten Stempelorte als System-Geofences an (nach setPlaces, Neustart, App-Update)
final class Geo {
    private static final String TAG = "Hallenwecker";
    private static final int MAX = 100;   // Android-Grenze pro App
    static final int DWELL_MS = 3 * 60_000;

    private Geo() {}

    static PendingIntent intent(Context ctx) {
        Intent i = new Intent(ctx, GeofenceReceiver.class);
        // Geofencing schreibt das Ereignis in den Intent, darum MUTABLE
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
    }

    static void register(Context ctx) { register(ctx, null); }

    // done läuft, wenn alles angemeldet ist (oder es nichts anzumelden gab); BootReceiver hält so lange den Prozess wach
    static void register(Context ctx, Runnable done) {
        Runnable fin = () -> { if (done != null) done.run(); };
        GeofencingClient client = LocationServices.getGeofencingClient(ctx);
        client.removeGeofences(intent(ctx)).addOnCompleteListener(t -> add(ctx, client, fin));
    }

    static void clear(Context ctx) {
        LocationServices.getGeofencingClient(ctx).removeGeofences(intent(ctx));
    }

    private static void add(Context ctx, GeofencingClient client, Runnable fin) {
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) { fin.run(); return; }
        JSONArray places = new Store(ctx).places();
        List<Geofence> list = new ArrayList<>();
        for (int i = 0; i < places.length() && list.size() < MAX; i++) {
            JSONObject p = places.optJSONObject(i);
            if (p == null) continue;
            list.add(new Geofence.Builder()
                .setRequestId(p.optString("id"))
                .setCircularRegion(p.optDouble("lat"), p.optDouble("lng"), (float) Math.max(p.optDouble("r", 100), 100))
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                // Ankunft erst nach 3 Minuten vor Ort (nicht schon im Auto), Abfahrt sofort
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_DWELL | Geofence.GEOFENCE_TRANSITION_EXIT)
                .setLoiteringDelay(DWELL_MS)
                .build());
        }
        if (list.isEmpty()) { fin.run(); return; }
        // kein Auslösen beim Anmelden selbst: wer schon in der Halle steht, bekommt nicht bei jedem Sync eine Meldung
        GeofencingRequest req = new GeofencingRequest.Builder().setInitialTrigger(0).addGeofences(list).build();
        try {
            client.addGeofences(req, intent(ctx)).addOnCompleteListener(t -> {
                if (!t.isSuccessful()) Log.w(TAG, "Geofences nicht angemeldet", t.getException());
                fin.run();
            });
        } catch (SecurityException e) {
            Log.w(TAG, "Keine Standort-Berechtigung", e);
            fin.run();
        }
    }
}

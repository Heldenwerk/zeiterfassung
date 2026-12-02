package de.gymstar.hallenwecker;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;
import org.json.JSONObject;

// Ankunft ohne Einstempeln oder Abfahrt mit Einstempeln: lokale Erinnerung. Es geht nichts an einen Server.
public class GeofenceReceiver extends BroadcastReceiver {
    static final String CHANNEL = "hallenwecker";
    static final String EXTRA_FIRM = "hallenwecker.firmId";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        GeofencingEvent ev = GeofencingEvent.fromIntent(intent);
        if (ev == null || ev.hasError() || ev.getTriggeringGeofences() == null) return;
        int tr = ev.getGeofenceTransition();
        String kind = tr == Geofence.GEOFENCE_TRANSITION_DWELL ? "arrive" : tr == Geofence.GEOFENCE_TRANSITION_EXIT ? "leave" : null;
        if (kind == null || !Throttle.inWindow(kind, Throttle.minuteNow())) return;
        Store store = new Store(ctx);
        for (Geofence g : ev.getTriggeringGeofences()) {
            JSONObject p = store.place(g.getRequestId());
            if (p == null) continue;
            boolean in = store.clockedIn(p.optString("firmId"));
            if (kind.equals("arrive") == in) continue;   // Ankunft, aber schon eingestempelt, oder Abfahrt ohne Einstempeln
            String key = p.optString("id") + ":" + kind;
            long now = System.currentTimeMillis();
            if (!Throttle.shouldNotify(store.lastNotified(key), now)) continue;
            store.setLastNotified(key, now);
            show(ctx, store.texts(), p, kind);
        }
    }

    private static void show(Context ctx, JSONObject texts, JSONObject p, String kind) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, texts.optString("channel", "Erinnerungen"), NotificationManager.IMPORTANCE_HIGH));
        }
        String fallback = kind.equals("arrive") ? "{p}: Einstempeln?" : "{p}: Feierabend stempeln?";
        String text = texts.optString(kind, fallback).replace("{p}", p.optString("name"));
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (open == null) return;
        open.putExtra(EXTRA_FIRM, p.optString("firmId"));
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int id = (p.optString("id") + kind).hashCode();
        PendingIntent tap = PendingIntent.getActivity(ctx, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder n = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_hallenwecker)
            .setContentTitle(p.optString("firmName"))
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(tap);
        try {
            NotificationManagerCompat.from(ctx).notify(id, n.build());
        } catch (SecurityException ignored) {
            // Benachrichtigungen nicht erlaubt: dann eben keine Erinnerung
        }
    }
}

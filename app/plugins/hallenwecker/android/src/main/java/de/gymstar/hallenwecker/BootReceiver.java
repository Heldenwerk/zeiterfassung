package de.gymstar.hallenwecker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// Android vergisst Geofences bei Neustart und App-Update: aus dem Speicher neu anmelden
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Geo.register(ctx);
    }
}

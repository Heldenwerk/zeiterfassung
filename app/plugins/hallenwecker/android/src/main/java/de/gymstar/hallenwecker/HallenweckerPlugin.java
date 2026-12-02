package de.gymstar.hallenwecker;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

// Schnittstelle für die Web-App (native.js): setPlaces, setState, disable, Berechtigungen, Ereignis reminderTap
@CapacitorPlugin(
    name = "Hallenwecker",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "background", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class HallenweckerPlugin extends Plugin {

    @Override
    public void load() {
        tapped(getActivity().getIntent());   // App wurde über die Erinnerung gestartet
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        tapped(intent);
    }

    private void tapped(Intent intent) {
        if (intent == null || !intent.hasExtra(GeofenceReceiver.EXTRA_FIRM)) return;
        JSObject data = new JSObject();
        data.put("firmId", intent.getStringExtra(GeofenceReceiver.EXTRA_FIRM));
        intent.removeExtra(GeofenceReceiver.EXTRA_FIRM);
        notifyListeners("reminderTap", data, true);   // bleibt liegen, bis die Seite zuhört
    }

    @PluginMethod
    public void setPlaces(PluginCall call) {
        new Store(getContext()).setPlaces(call.getArray("places", new JSArray()));
        Geo.register(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setState(PluginCall call) {
        new Store(getContext()).setState(call.getObject("clockedIn", new JSObject()), call.getObject("texts", new JSObject()));
        call.resolve();
    }

    @PluginMethod
    public void disable(PluginCall call) {
        Geo.clear(getContext());
        new Store(getContext()).clear();
        call.resolve();
    }

    @Override
    @PluginMethod
    public void checkPermissions(PluginCall call) {
        call.resolve(state());
    }

    // erst „beim Verwenden“, dann „immer“ (eigener Schritt ab Android 10), dann Benachrichtigungen (ab Android 13)
    @Override
    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) requestPermissionForAlias("location", call, "afterLocation");
        else afterLocation(call);
    }

    @PermissionCallback
    private void afterLocation(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED && Build.VERSION.SDK_INT >= 29 && getPermissionState("background") != PermissionState.GRANTED) {
            requestPermissionForAlias("background", call, "afterBackground");
        } else afterBackground(call);
    }

    @PermissionCallback
    private void afterBackground(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "afterNotifications");
        } else afterNotifications(call);
    }

    @PermissionCallback
    private void afterNotifications(PluginCall call) {
        Geo.register(getContext());   // jetzt mit Berechtigung anmelden
        call.resolve(state());
    }

    private JSObject state() {
        boolean fg = getPermissionState("location") == PermissionState.GRANTED;
        boolean bg = Build.VERSION.SDK_INT < 29 ? fg : getPermissionState("background") == PermissionState.GRANTED;
        boolean notif = Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED;
        JSObject r = new JSObject();
        r.put("location", fg ? (bg ? "always" : "whenInUse") : "denied");
        r.put("notifications", notif ? "granted" : "denied");
        return r;
    }
}

package de.gymstar.hallenwecker;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// Alles bleibt auf dem Gerät: Stempelorte, ob man eingestempelt ist, Texte und wann zuletzt erinnert wurde
final class Store {
    private final SharedPreferences prefs;

    Store(Context ctx) {
        prefs = ctx.getSharedPreferences("hallenwecker", Context.MODE_PRIVATE);
    }

    JSONArray places() { return array("places"); }
    void setPlaces(JSONArray places) { prefs.edit().putString("places", places.toString()).apply(); }

    JSONObject place(String id) {
        JSONArray all = places();
        for (int i = 0; i < all.length(); i++) {
            JSONObject p = all.optJSONObject(i);
            if (p != null && id.equals(p.optString("id"))) return p;
        }
        return null;
    }

    void setState(JSONObject clockedIn, JSONObject texts) {
        prefs.edit().putString("clockedIn", clockedIn.toString()).putString("texts", texts.toString()).apply();
    }
    boolean clockedIn(String firmId) { return object("clockedIn").optBoolean(firmId, false); }
    JSONObject texts() { return object("texts"); }

    Long lastNotified(String key) { long v = prefs.getLong("last:" + key, -1); return v < 0 ? null : v; }
    void setLastNotified(String key, long at) { prefs.edit().putLong("last:" + key, at).apply(); }

    void clear() { prefs.edit().clear().apply(); }

    private JSONArray array(String key) {
        try { return new JSONArray(prefs.getString(key, "[]")); } catch (JSONException e) { return new JSONArray(); }
    }
    private JSONObject object(String key) {
        try { return new JSONObject(prefs.getString(key, "{}")); } catch (JSONException e) { return new JSONObject(); }
    }
}

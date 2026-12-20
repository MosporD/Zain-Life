package com.personal.lifeplanner;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;

/** JavaScript bridge: window.Capacitor.Plugins.LifeNative (backup files, widget, Health Connect, calendar, focus guard, playlist links). */
@CapacitorPlugin(
    name = "LifeNative",
    permissions = {
        @Permission(alias = "health", strings = { HealthBridge.READ_STEPS, HealthBridge.READ_SLEEP }),
        @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR })
    }
)
public class LifeNativePlugin extends Plugin {

    /** {name, data}: writes a backup file to Downloads/<brand folder> (kept after uninstalling the app). */
    @PluginMethod
    public void saveBackup(PluginCall call) {
        String name = call.getString("name", "backup.json");
        String data = call.getString("data", "");
        if (Build.VERSION.SDK_INT < 29) { call.reject("Backup files need Android 10 or newer"); return; }
        try {
            ContentResolver r = getContext().getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + getContext().getString(R.string.brand_folder));
            Uri uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) { call.reject("Could not create the file"); return; }
            try (OutputStream out = r.openOutputStream(uri)) {
                if (out == null) { call.reject("Could not open the file"); return; }
                out.write(data.getBytes(StandardCharsets.UTF_8));
            }
            JSObject res = new JSObject();
            res.put("uri", uri.toString());
            call.resolve(res);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Could not save" : e.getMessage());
        }
    }

    /** Deletes the unlocked backup files (from before backups had a password) in Downloads/<brand folder>.
     *  Android only lists the files this install made, so older ones stay; resolves {deleted}. */
    @PluginMethod
    public void cleanBackups(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29) { call.reject("Backup files need Android 10 or newer"); return; }
        int deleted = 0;
        ContentResolver r = getContext().getContentResolver();
        Uri base = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        String folder = Environment.DIRECTORY_DOWNLOADS + "/" + getContext().getString(R.string.brand_folder);
        String[] cols = { MediaStore.MediaColumns._ID };
        String sel = MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?";
        String[] args = { folder + "%", "%-backup-%.json" };
        try (Cursor c = r.query(base, cols, sel, args, null)) {
            while (c != null && c.moveToNext()) {
                Uri uri = Uri.withAppendedPath(base, String.valueOf(c.getLong(0)));
                byte[] head = new byte[24];
                int n = 0;
                try (InputStream in = r.openInputStream(uri)) {
                    if (in == null) continue;
                    while (n < head.length) { int k = in.read(head, n, head.length - n); if (k < 0) break; n += k; }
                } catch (Exception e) { continue; }
                // Locked backups start with {"lock":"AES-GCM" (backup.js writes that field first).
                if (new String(head, 0, n, StandardCharsets.UTF_8).replace(" ", "").startsWith("{\"lock\"")) continue;
                try { if (r.delete(uri, null, null) > 0) deleted++; } catch (Exception e) { /* not ours */ }
            }
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Could not remove" : e.getMessage());
            return;
        }
        JSObject res = new JSObject();
        res.put("deleted", deleted);
        call.resolve(res);
    }

    /** {data}: today's and tomorrow's blocks for the home-screen widget. */
    @PluginMethod
    public void setWidget(PluginCall call) {
        Context c = getContext();
        PlannerWidget.prefs(c).edit().putString("data", call.getString("data", "{}")).apply();
        PlannerWidget.updateAll(c);
        call.resolve();
    }

    /** Tasks ticked on the widget since the app last looked: [{date, id}]. Clears the list. */
    @PluginMethod
    public void takeWidgetDone(PluginCall call) {
        SharedPreferences p = PlannerWidget.prefs(getContext());
        JSArray items;
        synchronized (PlannerWidget.LOCK) {
            try { items = new JSArray(p.getString("pending", "[]")); } catch (Exception e) { items = new JSArray(); }
            p.edit().putString("pending", "[]").apply();
        }
        JSObject res = new JSObject();
        res.put("items", items);
        call.resolve(res);
    }

    @PluginMethod
    public void healthStatus(PluginCall call) { call.resolve(HealthBridge.status(getContext())); }

    /** Shows Android's Health Connect permission screen for steps and sleep. */
    @PluginMethod
    public void healthRequest(PluginCall call) {
        if (!HealthBridge.available(getContext())) { call.resolve(HealthBridge.status(getContext())); return; }
        requestPermissionForAlias("health", call, "healthPermsCallback");
    }

    @PermissionCallback
    private void healthPermsCallback(PluginCall call) { call.resolve(HealthBridge.status(getContext())); }

    /** {days}: [{date, steps, sleepMin}] for the last `days` days, newest first. */
    @PluginMethod
    public void healthDaily(PluginCall call) {
        final Context c = getContext();
        final int days = Math.max(1, Math.min(14, call.getInt("days", 7)));
        if (!HealthBridge.available(c)) { call.reject("Health Connect is not available"); return; }
        new Thread(() -> {
            JSONArray arr = HealthBridge.daily(c, days);
            JSObject res = new JSObject();
            try { res.put("days", new JSArray(arr.toString())); } catch (Exception e) { res.put("days", new JSArray()); }
            call.resolve(res);
        }).start();
    }

    /** {granted}: whether the person has allowed reading the phone's calendar. */
    @PluginMethod
    public void calendarStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState("calendar") == PermissionState.GRANTED);
        call.resolve(res);
    }

    /** Shows Android's calendar permission prompt (read-only access). */
    @PluginMethod
    public void calendarRequest(PluginCall call) {
        if (getPermissionState("calendar") == PermissionState.GRANTED) { calendarStatus(call); return; }
        requestPermissionForAlias("calendar", call, "calendarPermsCallback");
    }

    @PermissionCallback
    private void calendarPermsCallback(PluginCall call) { calendarStatus(call); }

    /** {days}: [{title, begin, end, allDay, location, calendar}] from the start of today. */
    @PluginMethod
    public void calendarEvents(PluginCall call) {
        if (getPermissionState("calendar") != PermissionState.GRANTED) { call.reject("Calendar access is off"); return; }
        final Context c = getContext();
        final int days = Math.max(1, Math.min(14, call.getInt("days", 2)));
        new Thread(() -> {
            JSONArray arr = CalendarBridge.events(c, days);
            JSObject res = new JSObject();
            try { res.put("events", new JSArray(arr.toString())); } catch (Exception e) { res.put("events", new JSArray()); }
            call.resolve(res);
        }).start();
    }

    /* ---------------- focus session guard (FocusGuard.java) ---------------- */

    /** {dndAccess, dndOn, pinned}: whether DND access is granted, DND is on because of us, the screen is pinned. */
    @PluginMethod
    public void focusStatus(PluginCall call) {
        FocusGuard.stopIfExpired(getContext());
        JSObject r = new JSObject();
        r.put("dndAccess", FocusGuard.dndAccess(getContext()));
        r.put("dndOn", FocusGuard.dndOurs(getContext()));
        r.put("pinned", FocusGuard.pinned(getActivity()));
        call.resolve(r);
    }

    /** {url}: opens a playlist link in the app that owns it (YouTube Music, Spotify, Anghami…), else the browser. */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        String low = url == null ? "" : url.toLowerCase(java.util.Locale.ROOT);
        if (!(low.startsWith("https://") || low.startsWith("http://") || low.startsWith("spotify:"))) { call.reject("Not a link"); return; }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("No app can open this link");
        } catch (Exception e) {
            call.reject("Could not open the link");
        }
    }

    /** Opens Android's "Do Not Disturb access" list, where the person switches this app on (once). */
    @PluginMethod
    public void focusDndSettings(PluginCall call) {
        try {
            getContext().startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) {
            getContext().startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        call.resolve();
    }

    /** {endAt (ms), dnd, pin}: silences notifications until endAt and/or pins the app to the screen. */
    @PluginMethod
    public void focusStart(PluginCall call) {
        long endAt = call.getLong("endAt", 0L);
        boolean dnd = Boolean.TRUE.equals(call.getBoolean("dnd", false));
        boolean pin = Boolean.TRUE.equals(call.getBoolean("pin", false));
        JSObject r = new JSObject();
        r.put("dnd", dnd && endAt > System.currentTimeMillis() && FocusGuard.startDnd(getContext(), endAt));
        if (pin && getActivity() != null) {
            getActivity().runOnUiThread(() -> { FocusGuard.pin(getActivity()); r.put("pinned", FocusGuard.pinned(getActivity())); call.resolve(r); });
            return;
        }
        call.resolve(r);
    }

    /** Ends the guard: DND back to how it was, screen unpinned. Safe to call when nothing is on. */
    @PluginMethod
    public void focusStop(PluginCall call) {
        FocusGuard.stopDnd(getContext());
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> { FocusGuard.unpin(getActivity()); call.resolve(); });
            return;
        }
        call.resolve();
    }
}

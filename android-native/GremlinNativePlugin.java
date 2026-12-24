package fr.neurocore.app;

import android.Manifest;
import android.content.Context;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PermissionState;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Plugin Capacitor natif zéro-dépendance pour NeuroCore v1.5 :
 *  1. Synthèse vocale Android native (android.speech.tts.TextToSpeech)
 *  2. Sauvegarde atomique de snapshots JSON dans context.getFilesDir()/neurocore_backups/
 *  3. Notification JS "appPause" dans handleOnPause() pour flush immédiat de la sauvegarde
 */
@CapacitorPlugin(
    name = "GremlinNative",
    permissions = {
        @Permission(
            alias = "camera",
            strings = { Manifest.permission.CAMERA }
        )
    }
)
public class GremlinNativePlugin extends Plugin implements TextToSpeech.OnInitListener {

    private static final Pattern SAFE_KEY = Pattern.compile("^[a-zA-Z0-9_-]{1,32}$");
    private static final String BACKUP_DIR_NAME = "neurocore_backups";

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;

    @Override
    public void load() {
        super.load();
        try {
            Context ctx = getContext();
            if (ctx != null) {
                tts = new TextToSpeech(ctx.getApplicationContext(), this);
            }
        } catch (Exception e) {
            ttsReady = false;
        }
    }

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS && tts != null) {
            ttsReady = true;
            try {
                tts.setLanguage(Locale.FRANCE);
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        JSObject ev = new JSObject();
                        ev.put("state", "start");
                        ev.put("id", utteranceId);
                        notifyListeners("ttsState", ev);
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        JSObject ev = new JSObject();
                        ev.put("state", "done");
                        ev.put("id", utteranceId);
                        notifyListeners("ttsState", ev);
                    }

                    @Override
                    public void onError(String utteranceId) {
                        JSObject ev = new JSObject();
                        ev.put("state", "error");
                        ev.put("id", utteranceId);
                        notifyListeners("ttsState", ev);
                    }
                });
            } catch (Exception e) {
                // Conserve ttsReady=true si le moteur TTS est joignable
            }
        } else {
            ttsReady = false;
        }
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        try {
            JSObject ev = new JSObject();
            ev.put("ts", System.currentTimeMillis());
            notifyListeners("appPause", ev);
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
            ttsReady = false;
        }
        super.handleOnDestroy();
    }

    /**
     * Mode immersif plein écran (v1.7) : masque temporairement les barres système,
     * puis les restaure. API 30+ WindowInsetsController, repli API 23–29.
     */
    @PluginMethod
    public void setImmersiveMode(final PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        final android.app.Activity activity = getActivity();
        if (activity == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("reason", "activity_unavailable");
            call.resolve(res);
            return;
        }
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                boolean ok = true;
                try {
                    android.view.Window window = activity.getWindow();
                    if (android.os.Build.VERSION.SDK_INT >= 30) {
                        android.view.WindowInsetsController c = window.getInsetsController();
                        if (c != null) {
                            if (enabled) {
                                c.hide(android.view.WindowInsets.Type.systemBars());
                                c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                            } else {
                                c.show(android.view.WindowInsets.Type.systemBars());
                            }
                        }
                    } else {
                        android.view.View decor = window.getDecorView();
                        if (enabled) {
                            decor.setSystemUiVisibility(
                                android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                                | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
                        } else {
                            decor.setSystemUiVisibility(android.view.View.SYSTEM_UI_FLAG_VISIBLE);
                        }
                    }
                } catch (Throwable t) {
                    ok = false;
                }
                JSObject res = new JSObject();
                res.put("ok", ok);
                res.put("enabled", enabled);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject res = new JSObject();
        res.put("available", ttsReady && tts != null);
        res.put("engine", "android-tts");
        call.resolve(res);
    }

    @PluginMethod
    public void getVoices(PluginCall call) {
        JSArray arr = new JSArray();
        if (ttsReady && tts != null) {
            try {
                Set<Voice> rawVoices = tts.getVoices();
                if (rawVoices != null) {
                    List<Voice> list = new ArrayList<>(rawVoices);
                    Collections.sort(list, new Comparator<Voice>() {
                        @Override
                        public int compare(Voice a, Voice b) {
                            boolean af = a.getLocale() != null && "fr".equalsIgnoreCase(a.getLocale().getLanguage());
                            boolean bf = b.getLocale() != null && "fr".equalsIgnoreCase(b.getLocale().getLanguage());
                            if (af != bf) return af ? -1 : 1;
                            return a.getName().compareToIgnoreCase(b.getName());
                        }
                    });
                    int max = Math.min(list.size(), 40);
                    for (int i = 0; i < max; i++) {
                        Voice v = list.get(i);
                        JSObject item = new JSObject();
                        Locale loc = v.getLocale();
                        String langTag = loc != null ? loc.toLanguageTag() : "fr-FR";
                        item.put("name", v.getName());
                        item.put("lang", langTag);
                        item.put("voiceURI", v.getName());
                        arr.put(item);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        JSObject res = new JSObject();
        res.put("voices", arr);
        call.resolve(res);
    }

    @PluginMethod
    public void speak(PluginCall call) {
        if (!ttsReady || tts == null) {
            call.reject("TTS Android indisponible");
            return;
        }
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Texte vide");
            return;
        }
        String lang = call.getString("lang", "fr-FR");
        float rate = call.getFloat("rate", 1.0f);
        float pitch = call.getFloat("pitch", 1.15f);
        String voiceName = call.getString("voice", "");

        rate = Math.max(0.5f, Math.min(2.0f, rate));
        pitch = Math.max(0.5f, Math.min(2.0f, pitch));

        try {
            tts.setSpeechRate(rate);
            tts.setPitch(pitch);
            boolean voiceSet = false;
            if (voiceName != null && !voiceName.isEmpty()) {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) {
                    for (Voice v : voices) {
                        if (voiceName.equals(v.getName())) {
                            tts.setVoice(v);
                            voiceSet = true;
                            break;
                        }
                    }
                }
            }
            if (!voiceSet) {
                Locale loc = (lang != null && !lang.isEmpty()) ? Locale.forLanguageTag(lang) : Locale.FRANCE;
                tts.setLanguage(loc);
            }
            String uttId = "nc-" + UUID.randomUUID().toString();
            Bundle params = new Bundle();
            params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, uttId);
            int code = tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, params, uttId);
            JSObject res = new JSObject();
            res.put("ok", code == TextToSpeech.SUCCESS);
            res.put("id", uttId);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Erreur TTS : " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {
            }
        }
        JSObject ev = new JSObject();
        ev.put("state", "stop");
        notifyListeners("ttsState", ev);
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    /* ---------------- Sauvegarde interne atomique ---------------- */

    private File getBackupDir() throws IOException {
        Context ctx = getContext();
        if (ctx == null) throw new IOException("Context indisponible");
        File dir = new File(ctx.getFilesDir(), BACKUP_DIR_NAME);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("Impossible de créer le dossier de sauvegarde");
        }
        return dir;
    }

    private String validateKey(String key) {
        if (key == null || !SAFE_KEY.matcher(key).matches()) return null;
        return key;
    }

    @PluginMethod
    public void saveBackup(PluginCall call) {
        String key = validateKey(call.getString("key", ""));
        String json = call.getString("json", null);
        if (key == null || json == null) {
            call.reject("Paramètres key/json invalides");
            return;
        }
        try {
            File dir = getBackupDir();
            File tmp = new File(dir, key + ".json.tmp");
            File target = new File(dir, key + ".json");
            byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp, false)) {
                fos.write(bytes);
                fos.flush();
                try {
                    fos.getFD().sync();
                } catch (Exception ignored) {
                }
            }
            if (!tmp.renameTo(target)) {
                // Repli si renameTo échoue
                if (target.exists()) target.delete();
                if (!tmp.renameTo(target)) {
                    throw new IOException("Échec renommage atomique");
                }
            }
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("bytes", bytes.length);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Erreur sauvegarde native : " + e.getMessage());
        }
    }

    @PluginMethod
    public void loadBackup(PluginCall call) {
        String key = validateKey(call.getString("key", ""));
        if (key == null) {
            call.reject("Clé invalide");
            return;
        }
        try {
            File dir = getBackupDir();
            File target = new File(dir, key + ".json");
            if (!target.exists() || !target.isFile()) {
                JSObject res = new JSObject();
                res.put("found", false);
                call.resolve(res);
                return;
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            try (FileInputStream fis = new FileInputStream(target)) {
                int n;
                while ((n = fis.read(buf)) != -1) {
                    baos.write(buf, 0, n);
                }
            }
            JSObject res = new JSObject();
            res.put("found", true);
            res.put("json", new String(baos.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Erreur lecture native : " + e.getMessage());
        }
    }

    @PluginMethod
    public void listBackups(PluginCall call) {
        JSArray arr = new JSArray();
        try {
            File dir = getBackupDir();
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (f.isFile() && f.getName().endsWith(".json")) {
                        JSObject item = new JSObject();
                        String k = f.getName().substring(0, f.getName().length() - 5);
                        item.put("key", k);
                        item.put("size", f.length());
                        item.put("modifiedAt", f.lastModified());
                        arr.put(item);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        JSObject res = new JSObject();
        res.put("backups", arr);
        call.resolve(res);
    }

    private String permissionStateToString(PermissionState state) {
        if (state == PermissionState.GRANTED) {
            return "granted";
        }
        if (state == PermissionState.DENIED) {
            return "denied";
        }
        return "prompt";
    }

    @PluginMethod
    public void checkCameraPermission(PluginCall call) {
        try {
            PermissionState state = getPermissionState("camera");
            JSObject res = new JSObject();
            res.put("status", permissionStateToString(state));
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("status", "prompt");
            call.resolve(res);
        }
    }

    @PluginMethod
    public void requestCameraPermission(PluginCall call) {
        try {
            PermissionState state = getPermissionState("camera");
            if (state == PermissionState.GRANTED) {
                JSObject res = new JSObject();
                res.put("status", "granted");
                call.resolve(res);
                return;
            }
            requestPermissionForAlias("camera", call, "cameraPermissionCallback");
        } catch (Exception e) {
            call.reject("Erreur permission caméra : " + e.getMessage());
        }
    }

    @PermissionCallback
    private void cameraPermissionCallback(PluginCall call) {
        PermissionState state = getPermissionState("camera");
        JSObject res = new JSObject();
        res.put("status", permissionStateToString(state));
        call.resolve(res);
    }
}

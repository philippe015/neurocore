package fr.neurocore.app;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.Voice;
import androidx.core.content.ContextCompat;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.ByteBuffer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Plugin Capacitor natif zéro-dépendance pour NeuroCore v1.14 :
 *  1. Synthèse vocale Android native (android.speech.tts.TextToSpeech)
 *  2. Sauvegarde atomique interne dans context.getFilesDir()/neurocore_backups/
 *  3. Sauvegarde externe persistante dans Documents/NeuroCore/ (MediaStore API 29+)
 *     + dossier SAF (ACTION_OPEN_DOCUMENT_TREE) + récupération 1 clic (ACTION_OPEN_DOCUMENT)
 *  4. Porte Web sécurisée (fetchPublicPage) : HTTP/HTTPS public uniquement, anti-SSRF DNS sur
 *     chaque redirection (max 4), timeout strict, taille max 300 Ko, zéro cookie/auth/JS
 *  5. Mode immersif, permission caméra et notification appPause
 */
@CapacitorPlugin(
    name = "GremlinNative",
    permissions = {
        @Permission(
            alias = "camera",
            strings = { Manifest.permission.CAMERA }
        ),
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        )
    }
)
public class GremlinNativePlugin extends Plugin implements TextToSpeech.OnInitListener {

    private static final Pattern SAFE_KEY = Pattern.compile("^[a-zA-Z0-9_-]{1,32}$");
    private static final Pattern SAFE_FILENAME = Pattern.compile("^[a-zA-Z0-9._-]{1,64}$");
    private static final String BACKUP_DIR_NAME = "neurocore_backups";
    private static final String DEFAULT_EXTERNAL_FILENAME = "neurocore-cerveau.json";
    private static final String PREFS_NAME = "neurocore_ext_backup_prefs";
    private static final String PREF_EXT_URI = "ext_mediastore_uri";
    private static final String PREF_SAF_TREE_URI = "saf_tree_uri";
    private static final String PREF_SAF_LABEL = "saf_folder_label";
    private static final String PREF_LAST_EXT_SAVE = "last_ext_save_at";
    private static final String PREF_LAST_EXT_BYTES = "last_ext_save_bytes";
    private static final String PREF_LAST_EXT_TARGET = "last_ext_save_target";
    private static final String PREF_LAST_EXT_ERR = "last_ext_save_error";

    private static final int WEB_MAX_REDIRECTS = 4;
    private static final int WEB_CONNECT_TIMEOUT_MS = 6000;
    private static final int WEB_READ_TIMEOUT_MS = 8000;
    private static final int WEB_MAX_BYTES = 300 * 1024;
    private static final int RESTORE_MAX_BYTES = 16 * 1024 * 1024;

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private final ExecutorService ioPool = Executors.newFixedThreadPool(2);
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer speechRecognizer;
    private volatile boolean micListening = false;
    private volatile boolean micContinuous = false;
    private volatile boolean micEnergyOnly = false;
    private volatile String micLang = "fr-FR";
    private volatile String micMode = "idle";
    private volatile boolean micUsingOnDevice = false;
    private volatile boolean micSpeechFallback = false;
    private volatile boolean micRmsSeen = false;
    private volatile String lastPartialText = "";
    private volatile String lastMicNativeEvent = "idle";
    private volatile int micConsecutiveErrors = 0;
    private volatile int micDisconnectRetries = 0;
    private volatile long lastMicLevelEmitMs = 0L;
    private static final int MIC_MAX_CONSECUTIVE_ERRORS = 4;
    private static final int MIC_MAX_DISCONNECT_RETRIES = 8;
    private final Object micLock = new Object();
    private final AtomicLong micSessionGen = new AtomicLong(0L);
    private Runnable pendingRestartRunnable;
    private final AtomicBoolean audioRecordRunning = new AtomicBoolean(false);
    private volatile AudioRecord audioRecord;
    private volatile Thread audioRecordThread;
    private volatile long lastSoundEventMs = 0L;
    private volatile double ambientBaseline = 0.04;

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

                    @Override
                    public void onStop(String utteranceId, boolean interrupted) {
                        JSObject ev = new JSObject();
                        ev.put("state", "stop");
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
        try {
            stopListeningInternal(true);
        } catch (Exception ignored) {
        }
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
        try {
            stopListeningInternal(false);
        } catch (Exception ignored) {
        }
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
            ttsReady = false;
        }
        try {
            ioPool.shutdownNow();
        } catch (Exception ignored) {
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
        final Activity activity = getActivity();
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
                    if (Build.VERSION.SDK_INT >= 30) {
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
                        item.put("id", v.getName());
                        item.put("name", v.getName());
                        item.put("lang", loc != null ? loc.toLanguageTag() : "fr-FR");
                        item.put("local", !v.isNetworkConnectionRequired());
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
        String text = call.getString("text", "");
        if (text == null) text = "";
        text = text.trim();
        if (text.isEmpty()) {
            JSObject res = new JSObject();
            res.put("spoken", false);
            res.put("reason", "empty");
            call.resolve(res);
            return;
        }
        if (!ttsReady || tts == null) {
            JSObject res = new JSObject();
            res.put("spoken", false);
            res.put("reason", "tts_unavailable");
            call.resolve(res);
            return;
        }

        String lang = call.getString("lang", "fr-FR");
        String voiceId = call.getString("voiceId", "");
        if (voiceId == null || voiceId.isEmpty()) voiceId = call.getString("voice", "");
        Double pitchD = call.getDouble("pitch", 1.15);
        Double rateD = call.getDouble("rate", 1.0);
        float pitch = pitchD != null ? Math.max(0.5f, Math.min(2.0f, pitchD.floatValue())) : 1.15f;
        float rate = rateD != null ? Math.max(0.5f, Math.min(2.0f, rateD.floatValue())) : 1.0f;

        try {
            if (lang != null && !lang.isEmpty()) {
                tts.setLanguage(Locale.forLanguageTag(lang));
            }
            if (voiceId != null && !voiceId.isEmpty()) {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) {
                    for (Voice v : voices) {
                        if (voiceId.equals(v.getName())) {
                            tts.setVoice(v);
                            break;
                        }
                    }
                }
            }
            tts.setPitch(pitch);
            tts.setSpeechRate(rate);
            String utteranceId = "gremlin-" + UUID.randomUUID().toString();
            Bundle params = new Bundle();
            params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);
            int code = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
            JSObject res = new JSObject();
            res.put("spoken", code == TextToSpeech.SUCCESS);
            res.put("id", utteranceId);
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("spoken", false);
            res.put("reason", e.getMessage());
            call.resolve(res);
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
        JSObject res = new JSObject();
        res.put("stopped", true);
        call.resolve(res);
    }

    private File getBackupDir() throws IOException {
        Context ctx = getContext();
        if (ctx == null) throw new IOException("Contexte Android indisponible");
        File dir = new File(ctx.getFilesDir(), BACKUP_DIR_NAME);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("Impossible de créer le dossier de sauvegarde");
        }
        return dir;
    }

    private String sanitizeKey(String key) {
        if (key == null || !SAFE_KEY.matcher(key).matches()) {
            return null;
        }
        return key;
    }

    private String sanitizeFilename(String filename) {
        if (filename == null || filename.trim().isEmpty()) return DEFAULT_EXTERNAL_FILENAME;
        String clean = filename.trim();
        if (!SAFE_FILENAME.matcher(clean).matches() || clean.contains("..")) {
            return DEFAULT_EXTERNAL_FILENAME;
        }
        return clean;
    }

    private SharedPreferences getExtPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void saveBackup(PluginCall call) {
        String key = sanitizeKey(call.getString("key", "current"));
        String content = call.getString("content", null);
        if (content == null) content = call.getString("json", null);
        if (key == null || content == null) {
            call.reject("Paramètres key/content invalides");
            return;
        }
        try {
            File dir = getBackupDir();
            File target = new File(dir, key + ".json");
            File tmp = new File(dir, key + ".json.tmp");
            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
                fos.flush();
                try {
                    fos.getFD().sync();
                } catch (Exception ignored) {
                }
            }
            if (target.exists() && !target.delete()) {
                // On tente quand même renameTo
            }
            if (!tmp.renameTo(target)) {
                try (FileOutputStream fos = new FileOutputStream(target)) {
                    fos.write(bytes);
                    fos.flush();
                }
                tmp.delete();
            }
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("key", key);
            res.put("bytes", bytes.length);
            res.put("modifiedAt", target.lastModified());
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Erreur écriture sauvegarde : " + e.getMessage());
        }
    }

    @PluginMethod
    public void loadBackup(PluginCall call) {
        String key = sanitizeKey(call.getString("key", "current"));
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
                res.put("key", key);
                call.resolve(res);
                return;
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            try (FileInputStream fis = new FileInputStream(target)) {
                int n;
                while ((n = fis.read(buf)) > 0) {
                    baos.write(buf, 0, n);
                }
            }
            JSObject res = new JSObject();
            res.put("found", true);
            res.put("key", key);
            String loadedStr = new String(baos.toByteArray(), StandardCharsets.UTF_8);
            res.put("content", loadedStr);
            res.put("json", loadedStr);
            res.put("bytes", baos.size());
            res.put("modifiedAt", target.lastModified());
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Erreur lecture sauvegarde : " + e.getMessage());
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
                        item.put("key", f.getName().substring(0, f.getName().length() - 5));
                        item.put("bytes", f.length());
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

    // =========================================================================
    // Sauvegarde externe persistante : Documents/NeuroCore/ (MediaStore API 29+)
    // + Dossier SAF (ACTION_OPEN_DOCUMENT_TREE) + Récupération 1 clic (ACTION_OPEN_DOCUMENT)
    // =========================================================================

    private byte[] readAllBounded(InputStream is, int maxBytes) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = is.read(buf)) > 0) {
            int toWrite = Math.min(n, maxBytes - total);
            if (toWrite > 0) {
                baos.write(buf, 0, toWrite);
                total += toWrite;
            }
            if (total >= maxBytes) break;
        }
        return baos.toByteArray();
    }

    private Uri findMediaStoreBackupUri(ContentResolver cr, String filename) {
        if (Build.VERSION.SDK_INT < 29) return null;
        Uri collection = MediaStore.Files.getContentUri("external");
        String[] projection = new String[] { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DATE_MODIFIED };
        String selection = MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?";
        String[] selectionArgs = new String[] { filename, Environment.DIRECTORY_DOCUMENTS + "/NeuroCore%" };
        try (Cursor c = cr.query(collection, projection, selection, selectionArgs, MediaStore.MediaColumns.DATE_MODIFIED + " DESC")) {
            if (c != null && c.moveToFirst()) {
                long id = c.getLong(0);
                return Uri.withAppendedPath(collection, String.valueOf(id));
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private String writeMediaStoreBackup(Context ctx, String filename, byte[] bytes) {
        if (Build.VERSION.SDK_INT < 29) return null;
        ContentResolver cr = ctx.getContentResolver();
        SharedPreferences prefs = getExtPrefs();
        String cached = prefs.getString(PREF_EXT_URI, null);

        // 1. Tenter de réécrire l'URI déjà connue (évite les doublons (1), (2)...)
        if (cached != null && !cached.isEmpty()) {
            try {
                Uri uri = Uri.parse(cached);
                try (OutputStream os = cr.openOutputStream(uri, "wt")) {
                    if (os != null) {
                        os.write(bytes);
                        os.flush();
                        return uri.toString();
                    }
                }
            } catch (Exception ignored) {
                // L'URI a pu être supprimée manuellement par l'utilisateur
            }
        }

        // 2. Chercher un fichier déjà créé par cette instance dans Documents/NeuroCore/
        Uri existing = findMediaStoreBackupUri(cr, filename);
        if (existing != null) {
            try (OutputStream os = cr.openOutputStream(existing, "wt")) {
                if (os != null) {
                    os.write(bytes);
                    os.flush();
                    prefs.edit().putString(PREF_EXT_URI, existing.toString()).apply();
                    return existing.toString();
                }
            } catch (Exception ignored) {
            }
        }

        // 3. Créer une entrée propre dans Documents/NeuroCore/
        try {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
            cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOCUMENTS + "/NeuroCore");
            cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri collection = MediaStore.Files.getContentUri("external");
            Uri inserted = cr.insert(collection, cv);
            if (inserted != null) {
                try (OutputStream os = cr.openOutputStream(inserted, "wt")) {
                    if (os != null) {
                        os.write(bytes);
                        os.flush();
                    }
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(inserted, done, null, null);
                prefs.edit().putString(PREF_EXT_URI, inserted.toString()).apply();
                return inserted.toString();
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private Uri findChildInSafTree(ContentResolver cr, Uri treeUri, String filename) {
        try {
            String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, treeDocId);
            String[] proj = new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME
            };
            try (Cursor c = cr.query(childrenUri, proj, null, null, null)) {
                if (c != null) {
                    while (c.moveToNext()) {
                        String docId = c.getString(0);
                        String name = c.getString(1);
                        if (filename.equals(name)) {
                            return DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private boolean writeSafTreeBackup(Context ctx, Uri treeUri, String filename, byte[] bytes) {
        try {
            ContentResolver cr = ctx.getContentResolver();
            Uri target = findChildInSafTree(cr, treeUri, filename);
            if (target == null) {
                String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
                Uri parentDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);
                target = DocumentsContract.createDocument(cr, parentDocUri, "application/json", filename);
            }
            if (target != null) {
                try (OutputStream os = cr.openOutputStream(target, "wt")) {
                    if (os != null) {
                        os.write(bytes);
                        os.flush();
                        return true;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private String readUriText(ContentResolver cr, Uri uri, int maxBytes) throws IOException {
        try (InputStream is = cr.openInputStream(uri)) {
            if (is == null) return null;
            byte[] data = readAllBounded(is, maxBytes);
            return new String(data, StandardCharsets.UTF_8);
        }
    }

    @PluginMethod
    public void saveExternalBackup(final PluginCall call) {
        final String filename = sanitizeFilename(call.getString("filename", DEFAULT_EXTERNAL_FILENAME));
        final String content = call.getString("content", null);
        if (content == null || content.isEmpty()) {
            call.reject("Contenu vide");
            return;
        }
        final Context ctx = getContext();
        if (ctx == null) {
            call.reject("Contexte indisponible");
            return;
        }
        ioPool.execute(new Runnable() {
            @Override
            public void run() {
                byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
                String msUri = writeMediaStoreBackup(ctx, filename, bytes);
                boolean msOk = msUri != null;

                SharedPreferences prefs = getExtPrefs();
                String safTreeStr = prefs.getString(PREF_SAF_TREE_URI, null);
                boolean safOk = false;
                if (safTreeStr != null && !safTreeStr.isEmpty()) {
                    safOk = writeSafTreeBackup(ctx, Uri.parse(safTreeStr), filename, bytes);
                }

                long now = System.currentTimeMillis();
                String target = (msOk && safOk) ? "both" : (msOk ? "MediaStore" : (safOk ? "SAF" : "none"));
                String errMsg = (msOk || safOk) ? "" : "Écriture MediaStore/SAF indisponible ou refusée";
                if (msOk || safOk) {
                    prefs.edit()
                        .putLong(PREF_LAST_EXT_SAVE, now)
                        .putInt(PREF_LAST_EXT_BYTES, bytes.length)
                        .putString(PREF_LAST_EXT_TARGET, target)
                        .putString(PREF_LAST_EXT_ERR, "")
                        .apply();
                } else {
                    prefs.edit().putString(PREF_LAST_EXT_ERR, errMsg).apply();
                }

                JSObject res = new JSObject();
                res.put("ok", msOk || safOk);
                res.put("mediastoreOk", msOk);
                res.put("safOk", safOk);
                res.put("target", target);
                res.put("fileName", filename);
                res.put("error", errMsg);
                res.put("uri", msUri != null ? msUri : "");
                res.put("safLabel", prefs.getString(PREF_SAF_LABEL, ""));
                res.put("savedAt", now);
                res.put("bytes", bytes.length);
                res.put("apiLevel", Build.VERSION.SDK_INT);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void loadExternalBackup(final PluginCall call) {
        final String filename = sanitizeFilename(call.getString("filename", DEFAULT_EXTERNAL_FILENAME));
        final Context ctx = getContext();
        if (ctx == null) {
            JSObject res = new JSObject();
            res.put("found", false);
            call.resolve(res);
            return;
        }
        ioPool.execute(new Runnable() {
            @Override
            public void run() {
                ContentResolver cr = ctx.getContentResolver();
                SharedPreferences prefs = getExtPrefs();

                // 1. Dossier SAF persisté
                String safTreeStr = prefs.getString(PREF_SAF_TREE_URI, null);
                if (safTreeStr != null && !safTreeStr.isEmpty()) {
                    try {
                        Uri fileUri = findChildInSafTree(cr, Uri.parse(safTreeStr), filename);
                        if (fileUri != null) {
                            String txt = readUriText(cr, fileUri, RESTORE_MAX_BYTES);
                            if (txt != null && !txt.isEmpty()) {
                                JSObject res = new JSObject();
                                res.put("found", true);
                                res.put("source", "saf");
                                res.put("uri", fileUri.toString());
                                res.put("content", txt);
                                call.resolve(res);
                                return;
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }

                // 2. MediaStore Documents/NeuroCore/ (API 29+)
                if (Build.VERSION.SDK_INT >= 29) {
                    String cached = prefs.getString(PREF_EXT_URI, null);
                    Uri candidate = null;
                    if (cached != null && !cached.isEmpty()) {
                        candidate = Uri.parse(cached);
                    }
                    if (candidate != null) {
                        try {
                            String txt = readUriText(cr, candidate, RESTORE_MAX_BYTES);
                            if (txt != null && !txt.isEmpty()) {
                                JSObject res = new JSObject();
                                res.put("found", true);
                                res.put("source", "mediastore");
                                res.put("uri", candidate.toString());
                                res.put("content", txt);
                                call.resolve(res);
                                return;
                            }
                        } catch (Exception ignored) {
                        }
                    }
                    Uri queried = findMediaStoreBackupUri(cr, filename);
                    if (queried != null) {
                        try {
                            String txt = readUriText(cr, queried, RESTORE_MAX_BYTES);
                            if (txt != null && !txt.isEmpty()) {
                                prefs.edit().putString(PREF_EXT_URI, queried.toString()).apply();
                                JSObject res = new JSObject();
                                res.put("found", true);
                                res.put("source", "mediastore");
                                res.put("uri", queried.toString());
                                res.put("content", txt);
                                call.resolve(res);
                                return;
                            }
                        } catch (Exception ignored) {
                        }
                    }
                }

                JSObject res = new JSObject();
                res.put("found", false);
                res.put("apiLevel", Build.VERSION.SDK_INT);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void pickBackupFolder(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            );
            startActivityForResult(call, intent, "onBackupFolderPicked");
        } catch (Exception e) {
            call.reject("Impossible d'ouvrir le sélecteur de dossier : " + e.getMessage());
        }
    }

    @ActivityCallback
    private void onBackupFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            call.resolve(res);
            return;
        }
        try {
            int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
        } catch (Exception ignored) {
        }
        String label = treeUri.getLastPathSegment();
        if (label == null || label.isEmpty()) label = "Dossier sélectionné";
        getExtPrefs().edit()
            .putString(PREF_SAF_TREE_URI, treeUri.toString())
            .putString(PREF_SAF_LABEL, label)
            .apply();

        final String initialContent = call.getString("content", null);
        final String filename = sanitizeFilename(call.getString("filename", DEFAULT_EXTERNAL_FILENAME));
        boolean wrote = false;
        if (initialContent != null && !initialContent.isEmpty()) {
            wrote = writeSafTreeBackup(getContext(), treeUri, filename, initialContent.getBytes(StandardCharsets.UTF_8));
            if (wrote) {
                getExtPrefs().edit().putLong(PREF_LAST_EXT_SAVE, System.currentTimeMillis()).putInt(PREF_LAST_EXT_BYTES, initialContent.getBytes(StandardCharsets.UTF_8).length).putString(PREF_LAST_EXT_TARGET, "SAF").putString(PREF_LAST_EXT_ERR, "").apply();
            }
        }
        JSObject res = new JSObject();
        res.put("ok", true);
        res.put("uri", treeUri.toString());
        res.put("label", label);
        res.put("wroteInitial", wrote);
        call.resolve(res);
    }

    @PluginMethod
    public void loadFromBackupFolder(final PluginCall call) {
        final String filename = sanitizeFilename(call.getString("filename", DEFAULT_EXTERNAL_FILENAME));
        final Context ctx = getContext();
        if (ctx == null) {
            JSObject res = new JSObject();
            res.put("found", false);
            call.resolve(res);
            return;
        }
        final String safTreeStr = getExtPrefs().getString(PREF_SAF_TREE_URI, null);
        if (safTreeStr == null || safTreeStr.isEmpty()) {
            JSObject res = new JSObject();
            res.put("found", false);
            res.put("reason", "no_saf_folder");
            call.resolve(res);
            return;
        }
        ioPool.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    ContentResolver cr = ctx.getContentResolver();
                    Uri fileUri = findChildInSafTree(cr, Uri.parse(safTreeStr), filename);
                    if (fileUri != null) {
                        String txt = readUriText(cr, fileUri, RESTORE_MAX_BYTES);
                        if (txt != null && !txt.isEmpty()) {
                            JSObject res = new JSObject();
                            res.put("found", true);
                            res.put("source", "saf");
                            res.put("uri", fileUri.toString());
                            res.put("content", txt);
                            call.resolve(res);
                            return;
                        }
                    }
                } catch (Exception ignored) {
                }
                JSObject res = new JSObject();
                res.put("found", false);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void pickRestoreFile(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
                "application/json",
                "text/plain",
                "application/octet-stream"
            });
            startActivityForResult(call, intent, "onRestoreFilePicked");
        } catch (Exception e) {
            call.reject("Impossible d'ouvrir le sélecteur de fichier : " + e.getMessage());
        }
    }

    @ActivityCallback
    private void onRestoreFilePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }
        Uri fileUri = result.getData().getData();
        if (fileUri == null) {
            JSObject res = new JSObject();
            res.put("ok", false);
            call.resolve(res);
            return;
        }
        try {
            ContentResolver cr = getContext().getContentResolver();
            String name = "neurocore-cerveau.json";
            try (Cursor c = cr.query(fileUri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    String n = c.getString(0);
                    if (n != null && !n.isEmpty()) name = n;
                }
            } catch (Exception ignored) {
            }
            String txt = readUriText(cr, fileUri, RESTORE_MAX_BYTES);
            JSObject res = new JSObject();
            res.put("ok", txt != null && !txt.isEmpty());
            res.put("name", name);
            res.put("uri", fileUri.toString());
            res.put("content", txt != null ? txt : "");
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Erreur lecture fichier : " + e.getMessage());
        }
    }

    @PluginMethod
    public void getBackupStatus(PluginCall call) {
        SharedPreferences prefs = getExtPrefs();
        JSObject res = new JSObject();
        res.put("externalUri", prefs.getString(PREF_EXT_URI, ""));
        res.put("safTreeUri", prefs.getString(PREF_SAF_TREE_URI, ""));
        res.put("safFolderLabel", prefs.getString(PREF_SAF_LABEL, ""));
        res.put("lastExternalSaveAt", prefs.getLong(PREF_LAST_EXT_SAVE, 0L));
        res.put("lastExternalBytes", prefs.getInt(PREF_LAST_EXT_BYTES, 0));
        res.put("lastExternalTarget", prefs.getString(PREF_LAST_EXT_TARGET, ""));
        res.put("lastExternalError", prefs.getString(PREF_LAST_EXT_ERR, ""));
        res.put("apiLevel", Build.VERSION.SDK_INT);
        res.put("mediastoreSupported", Build.VERSION.SDK_INT >= 29);
        call.resolve(res);
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String raw = call.getString("url", "");
        if (raw == null) raw = "";
        raw = raw.trim();
        if (!(raw.startsWith("https://") || raw.startsWith("http://"))) {
            call.reject("URL non autorisée (http/https uniquement)");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(raw));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Impossible d'ouvrir le lien : " + e.getMessage());
        }
    }

    // =========================================================================
    // Porte Web sécurisée : fetchPublicPage (HTTP/HTTPS public + anti-SSRF DNS)
    // =========================================================================

    private static boolean isBlockedIPv4Bytes(byte[] b) {
        if (b == null || b.length != 4) return true;
        int b0 = b[0] & 0xFF;
        int b1 = b[1] & 0xFF;
        if (b0 == 0) return true;                              // 0.0.0.0/8
        if (b0 == 10) return true;                             // 10.0.0.0/8
        if (b0 == 127) return true;                            // 127.0.0.0/8 loopback
        if (b0 == 169 && b1 == 254) return true;               // 169.254.0.0/16 link-local
        if (b0 == 172 && (b1 >= 16 && b1 <= 31)) return true;  // 172.16.0.0/12
        if (b0 == 192 && b1 == 168) return true;               // 192.168.0.0/16
        if (b0 == 100 && (b1 >= 64 && b1 <= 127)) return true; // 100.64.0.0/10 CGNAT
        if (b0 == 198 && (b1 == 18 || b1 == 19)) return true;  // 198.18.0.0/15 benchmark
        if (b0 >= 224) return true;                            // 224.0.0.0/4 multicast + reserved
        return false;
    }

    private static boolean isBlockedAddress(InetAddress addr) {
        if (addr == null) return true;
        if (addr.isAnyLocalAddress() || addr.isLoopbackAddress() || addr.isLinkLocalAddress()
                || addr.isSiteLocalAddress() || addr.isMulticastAddress()) {
            return true;
        }
        byte[] raw = addr.getAddress();
        if (addr instanceof Inet4Address) {
            return isBlockedIPv4Bytes(raw);
        }
        if (addr instanceof Inet6Address && raw != null && raw.length == 16) {
            // ULA fc00::/7
            if ((raw[0] & 0xFE) == 0xFC) return true;
            // IPv4-mapped ::ffff:a.b.c.d
            boolean v4Mapped = true;
            for (int i = 0; i < 10; i++) {
                if (raw[i] != 0) { v4Mapped = false; break; }
            }
            if (v4Mapped && (raw[10] & 0xFF) == 0xFF && (raw[11] & 0xFF) == 0xFF) {
                byte[] v4 = new byte[] { raw[12], raw[13], raw[14], raw[15] };
                return isBlockedIPv4Bytes(v4);
            }
        }
        return false;
    }

    private static URL validateAndResolvePublicUrl(String rawUrl) throws IOException {
        if (rawUrl == null) throw new IOException("URL manquante");
        String trimmed = rawUrl.trim();
        URL url = new URL(trimmed);
        String proto = url.getProtocol() != null ? url.getProtocol().toLowerCase(Locale.ROOT) : "";
        if (!"https".equals(proto) && !"http".equals(proto)) {
            throw new IOException("Protocole interdit : " + proto);
        }
        String host = url.getHost();
        if (host == null || host.isEmpty()) {
            throw new IOException("Hôte manquant");
        }
        String lowHost = host.toLowerCase(Locale.ROOT);
        if ("localhost".equals(lowHost) || lowHost.endsWith(".localhost") || lowHost.endsWith(".local")) {
            throw new IOException("Hôte local interdit");
        }
        InetAddress[] addrs = InetAddress.getAllByName(host);
        if (addrs == null || addrs.length == 0) {
            throw new IOException("Résolution DNS impossible");
        }
        for (InetAddress a : addrs) {
            if (isBlockedAddress(a)) {
                throw new IOException("Adresse IP privée ou locale bloquée (anti-SSRF)");
            }
        }
        return url;
    }

    private static boolean isAllowedContentType(String ct) {
        if (ct == null || ct.isEmpty()) return true;
        String low = ct.toLowerCase(Locale.ROOT);
        int semi = low.indexOf(';');
        if (semi >= 0) low = low.substring(0, semi);
        low = low.trim();
        return "text/html".equals(low)
            || "text/plain".equals(low)
            || "application/json".equals(low)
            || "application/xhtml+xml".equals(low)
            || "application/xml".equals(low)
            || "text/xml".equals(low);
    }


    private static final Pattern CHARSET_HEADER_RE = Pattern.compile("(?i)charset\\s*=\\s*[\"' ]?([A-Za-z0-9._-]+)");
    private static final Pattern CHARSET_META_RE = Pattern.compile("(?i)<meta[^>]+charset\\s*=\\s*[\"' ]?([A-Za-z0-9._-]+)");

    private String decodeResponseBody(byte[] rawBytes, String contentType) {
        if (rawBytes == null || rawBytes.length == 0) return "";
        String charsetName = null;
        if (contentType != null) {
            Matcher m = CHARSET_HEADER_RE.matcher(contentType);
            if (m.find()) charsetName = m.group(1).trim();
        }
        if (charsetName == null) {
            int probeLen = Math.min(rawBytes.length, 2048);
            String head = new String(rawBytes, 0, probeLen, StandardCharsets.ISO_8859_1);
            Matcher m = CHARSET_META_RE.matcher(head);
            if (m.find()) charsetName = m.group(1).trim();
        }
        if (charsetName != null && !charsetName.isEmpty()) {
            try {
                Charset cs = Charset.forName(charsetName);
                return new String(rawBytes, cs);
            } catch (Exception ignored) {}
        }
        // Strict UTF-8 first; fall back to ISO-8859-1 for legacy French pages
        try {
            CharsetDecoder dec = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT);
            return dec.decode(ByteBuffer.wrap(rawBytes)).toString();
        } catch (Exception e) {
            return new String(rawBytes, StandardCharsets.ISO_8859_1);
        }
    }

    @PluginMethod
    public void fetchPublicPage(final PluginCall call) {
        final String startUrl = call.getString("url", "");
        ioPool.execute(new Runnable() {
            @Override
            public void run() {
                String currentUrlStr = startUrl;
                HttpURLConnection conn = null;
                try {
                    URL currentUrl = validateAndResolvePublicUrl(currentUrlStr);
                    int hops = 0;
                    int status = 0;
                    while (true) {
                        conn = (HttpURLConnection) currentUrl.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(WEB_CONNECT_TIMEOUT_MS);
                        conn.setReadTimeout(WEB_READ_TIMEOUT_MS);
                        conn.setRequestMethod("GET");
                        conn.setUseCaches(false);
                        conn.setDoInput(true);
                        conn.setRequestProperty("User-Agent", "NeuroCoreBot/1.15 (Android; Educational SNN Companion)");
                        conn.setRequestProperty("Accept", "text/html, text/plain, application/json;q=0.9, */*;q=0.1");
                        conn.setRequestProperty("Accept-Language", "fr-FR,fr;q=0.9,en;q=0.6");

                        status = conn.getResponseCode();
                        if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            conn = null;
                            if (loc == null || loc.isEmpty() || hops >= WEB_MAX_REDIRECTS) {
                                throw new IOException("Trop de redirections (max " + WEB_MAX_REDIRECTS + ")");
                            }
                            URL nextUrl = new URL(currentUrl, loc);
                            currentUrl = validateAndResolvePublicUrl(nextUrl.toString());
                            hops++;
                            continue;
                        }
                        break;
                    }

                    if (status < 200 || status >= 300) {
                        JSObject res = new JSObject();
                        res.put("ok", false);
                        res.put("status", status);
                        res.put("finalUrl", currentUrl.toString());
                        res.put("reason", "HTTP " + status);
                        call.resolve(res);
                        return;
                    }

                    String contentType = conn.getContentType();
                    if (!isAllowedContentType(contentType)) {
                        JSObject res = new JSObject();
                        res.put("ok", false);
                        res.put("status", status);
                        res.put("finalUrl", currentUrl.toString());
                        res.put("reason", "Type de contenu non autorisé : " + contentType);
                        call.resolve(res);
                        return;
                    }

                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int total = 0;
                    boolean truncated = false;
                    try (InputStream is = conn.getInputStream()) {
                        int n;
                        while ((n = is.read(buf)) > 0) {
                            int remain = WEB_MAX_BYTES - total;
                            if (remain <= 0) {
                                truncated = true;
                                break;
                            }
                            int toWrite = Math.min(n, remain);
                            baos.write(buf, 0, toWrite);
                            total += toWrite;
                            if (n > remain) {
                                truncated = true;
                                break;
                            }
                        }
                    }

                    JSObject res = new JSObject();
                    res.put("ok", true);
                    res.put("status", status);
                    res.put("finalUrl", currentUrl.toString());
                    res.put("contentType", contentType != null ? contentType : "text/html");
                    res.put("body", decodeResponseBody(baos.toByteArray(), contentType));
                    res.put("byteLength", total);
                    res.put("truncated", truncated);
                    call.resolve(res);
                } catch (Exception e) {
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("reason", e.getMessage() != null ? e.getMessage() : "Erreur réseau");
                    call.resolve(res);
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                }
            }
        });
    }

    // =========================================================================
    // Permissions Caméra (v1.12)
    // =========================================================================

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

    // =========================================================================
    // Microphone & Reconnaissance vocale (v1.17)
    // =========================================================================

    private boolean hasRecordAudioPermission() {
        try {
            Context ctx = getContext();
            if (ctx == null) return false;
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isSpeechRecognitionAvailableSafe() {
        try {
            Context ctx = getContext();
            return ctx != null && SpeechRecognizer.isRecognitionAvailable(ctx);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isOnDeviceRecognitionAvailableSafe() {
        if (Build.VERSION.SDK_INT < 31) return false;
        try {
            Context ctx = getContext();
            return ctx != null && SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isSpeechIntentAvailableSafe() {
        try {
            Context ctx = getContext();
            if (ctx == null) return false;
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            return ctx.getPackageManager().resolveActivity(intent, 0) != null;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isAudioRecordAvailableSafe() {
        try {
            int min16 = AudioRecord.getMinBufferSize(
                16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            if (min16 > 0) return true;
            int min8 = AudioRecord.getMinBufferSize(
                8000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            return min8 > 0;
        } catch (Exception e) {
            return false;
        }
    }

    private JSObject buildMicStatus() {
        boolean recAvail = isSpeechRecognitionAvailableSafe();
        boolean onDevAvail = isOnDeviceRecognitionAvailableSafe();
        boolean intentAvail = isSpeechIntentAvailableSafe();
        boolean arAvail = isAudioRecordAvailableSafe();
        boolean granted = hasRecordAudioPermission();
        PermissionState pState = getPermissionState("microphone");
        JSObject res = new JSObject();
        res.put("available", recAvail || onDevAvail || arAvail || intentAvail);
        res.put("hasPermission", granted);
        res.put("permissionState", granted ? "granted" : permissionStateToString(pState));
        res.put("recognitionAvailable", recAvail);
        res.put("onDeviceAvailable", onDevAvail);
        res.put("intentAvailable", intentAvail);
        res.put("audioRecordAvailable", arAvail);
        res.put("speechFallback", micSpeechFallback);
        res.put("lastNativeEvent", lastMicNativeEvent);
        res.put("rmsSeen", micRmsSeen);
        res.put("mode", micMode);
        res.put("listening", micListening);
        return res;
    }

    private void emitMicState(String state, String code, String message) {
        try {
            JSObject ev = new JSObject();
            ev.put("state", state);
            ev.put("mode", micMode);
            ev.put("speechFallback", micSpeechFallback);
            ev.put("lastNativeEvent", lastMicNativeEvent);
            ev.put("rmsSeen", micRmsSeen);
            if (code != null) ev.put("code", code);
            if (message != null) {
                ev.put("message", message);
                if ("error".equals(state)) ev.put("error", message);
            }
            notifyListeners("micState", ev);
        } catch (Exception ignored) {
        }
    }

    private String speechErrorToFrench(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "Erreur audio du microphone";
            case SpeechRecognizer.ERROR_CLIENT:
                return "Erreur du service vocal Android — essayez « Dictée système »";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Permission microphone insuffisante";
            case SpeechRecognizer.ERROR_NETWORK:
                return "Réseau indisponible pour la dictée vocale — essayez « Dictée système »";
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Délai réseau dépassé pour la dictée — essayez « Dictée système »";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "Aucune parole reconnue";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "Service vocal occupé, réessayez";
            case SpeechRecognizer.ERROR_SERVER:
                return "Erreur du service vocal — essayez « Dictée système »";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "Silence détecté — aucune parole entendue";
            case 12: // ERROR_LANGUAGE_UNAVAILABLE (API 31+)
                return "Pack français non installé pour la dictée — essayez « Dictée système »";
            case 13: // ERROR_LANGUAGE_NOT_SUPPORTED (API 31+)
                return "Langue française non prise en charge — essayez « Dictée système »";
            case 10: // ERROR_TOO_MANY_REQUESTS (API 31+)
                return "Trop de requêtes vocales, pause automatique…";
            case 11: // ERROR_SERVER_DISCONNECTED (API 31+)
                return "Service vocal déconnecté, reconnexion…";
            case 14: // ERROR_CANNOT_CHECK_SUPPORT (API 33+)
                return "Vérification du moteur vocal impossible";
            case 15: // ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS (API 33+)
                return "Suivi du téléchargement vocal indisponible";
            default:
                return "Erreur micro (" + error + ")";
        }
    }

    @PluginMethod
    public void micStatus(PluginCall call) {
        call.resolve(buildMicStatus());
    }

    @PluginMethod
    public void requestMicPermission(PluginCall call) {
        try {
            if (hasRecordAudioPermission()) {
                call.resolve(buildMicStatus());
                return;
            }
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
        } catch (Exception e) {
            call.reject("Erreur permission microphone : " + e.getMessage());
        }
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        call.resolve(buildMicStatus());
    }

    @PluginMethod
    public void recognizeOnceIntent(PluginCall call) {
        try {
            final String lang = call.getString("lang", "fr-FR");
            final String effectiveLang = (lang != null && !lang.trim().isEmpty()) ? lang.trim() : "fr-FR";
            stopListeningInternal(false);

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, effectiveLang);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, effectiveLang);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Parle au Gremlin…");

            Context ctx = getContext();
            if (ctx == null || ctx.getPackageManager().resolveActivity(intent, 0) == null) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", "Aucune application de dictée vocale système détectée");
                call.resolve(res);
                return;
            }
            lastMicNativeEvent = "intent_launch";
            startActivityForResult(call, intent, "onSpeechIntentResult");
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", "Impossible d'ouvrir la dictée système : " + e.getMessage());
            call.resolve(res);
        }
    }

    @ActivityCallback
    private void onSpeechIntentResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        try {
            if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                lastMicNativeEvent = "intent_cancel";
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("cancelled", true);
                call.resolve(res);
                return;
            }
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (matches == null || matches.isEmpty() || matches.get(0) == null || matches.get(0).trim().isEmpty()) {
                lastMicNativeEvent = "intent_empty";
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", "Aucune parole reconnue");
                call.resolve(res);
                return;
            }
            String best = matches.get(0).trim();
            JSArray alts = new JSArray();
            int lim = Math.min(3, matches.size());
            for (int i = 0; i < lim; i++) {
                String s = matches.get(i);
                if (s != null && !s.trim().isEmpty()) alts.put(s.trim());
            }
            lastMicNativeEvent = "intent_final";
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("text", best);
            res.put("alternatives", alts);
            res.put("source", "intent");
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("error", "Erreur résultat dictée système : " + e.getMessage());
            call.resolve(res);
        }
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        try {
            final String lang = call.getString("lang", "fr-FR");
            final boolean continuous = Boolean.TRUE.equals(call.getBoolean("continuous", false));
            final boolean energyOnly = Boolean.TRUE.equals(call.getBoolean("energyOnly", false));

            if (!hasRecordAudioPermission()) {
                lastMicNativeEvent = "permission_denied";
                emitMicState("error", "permission_denied", "Permission microphone refusée");
                JSObject res = buildMicStatus();
                res.put("ok", false);
                res.put("error", "Permission microphone refusée");
                call.resolve(res);
                return;
            }

            stopListeningInternal(false);

            micLang = (lang != null && !lang.trim().isEmpty()) ? lang.trim() : "fr-FR";
            micContinuous = continuous;
            micEnergyOnly = energyOnly;
            micConsecutiveErrors = 0;
            micDisconnectRetries = 0;
            lastPartialText = "";
            micRmsSeen = false;
            micSpeechFallback = false;
            micUsingOnDevice = false;

            final long sessionId = micSessionGen.incrementAndGet();
            boolean recAvail = !energyOnly && isSpeechRecognitionAvailableSafe();
            boolean onDevAvail = !energyOnly && !recAvail && isOnDeviceRecognitionAvailableSafe();

            if (recAvail) {
                micMode = "speech";
                micUsingOnDevice = false;
                micListening = true;
                lastMicNativeEvent = "starting";
                startSpeechRecognizerOnMain(sessionId);
                JSObject res = buildMicStatus();
                res.put("ok", true);
                call.resolve(res);
            } else if (onDevAvail) {
                micMode = "speech_ondevice";
                micUsingOnDevice = true;
                micListening = true;
                lastMicNativeEvent = "starting_ondevice";
                startSpeechRecognizerOnMain(sessionId);
                JSObject res = buildMicStatus();
                res.put("ok", true);
                call.resolve(res);
            } else if (isAudioRecordAvailableSafe()) {
                micSpeechFallback = !energyOnly;
                micMode = energyOnly ? "ambient" : "ambient_fallback";
                micListening = true;
                lastMicNativeEvent = energyOnly ? "ambient" : "ambient_fallback";
                startAudioRecordAmbient(sessionId);
                if (!energyOnly) {
                    emitMicState("listening", "ambient_fallback",
                        "Dictée directe indisponible — bascule en écoute sonore (utilisez « Dictée système »)");
                }
                JSObject res = buildMicStatus();
                res.put("ok", true);
                call.resolve(res);
            } else {
                micMode = "idle";
                micListening = false;
                lastMicNativeEvent = "unavailable";
                emitMicState("error", "unavailable", "Microphone indisponible sur cet appareil");
                JSObject res = buildMicStatus();
                res.put("ok", false);
                res.put("error", "Microphone indisponible sur cet appareil");
                call.resolve(res);
            }
        } catch (Exception e) {
            stopListeningInternal(false);
            lastMicNativeEvent = "start_failed";
            emitMicState("error", "start_failed", "Impossible de démarrer le micro : " + e.getMessage());
            JSObject res = buildMicStatus();
            res.put("ok", false);
            res.put("error", "Impossible de démarrer le micro : " + e.getMessage());
            call.resolve(res);
        }
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        stopListeningInternal(true);
        JSObject res = buildMicStatus();
        res.put("ok", true);
        call.resolve(res);
    }

    private void cancelPendingMicRestart() {
        synchronized (micLock) {
            if (pendingRestartRunnable != null) {
                try {
                    mainHandler.removeCallbacks(pendingRestartRunnable);
                } catch (Exception ignored) {
                }
                pendingRestartRunnable = null;
            }
        }
    }

    private void destroySpeechRecognizerOnMain() {
        final Runnable task = new Runnable() {
            @Override
            public void run() {
                if (speechRecognizer != null) {
                    try { speechRecognizer.cancel(); } catch (Exception ignored) {}
                    try { speechRecognizer.destroy(); } catch (Exception ignored) {}
                    speechRecognizer = null;
                }
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            task.run();
        } else {
            mainHandler.post(task);
        }
    }

    private void stopAudioRecordAmbient() {
        audioRecordRunning.set(false);
        AudioRecord ar = audioRecord;
        audioRecord = null;
        if (ar != null) {
            try { ar.stop(); } catch (Exception ignored) {}
        }
        Thread th = audioRecordThread;
        audioRecordThread = null;
        boolean onMain = (Looper.myLooper() == Looper.getMainLooper());
        if (th != null && th != Thread.currentThread()) {
            try { th.interrupt(); } catch (Exception ignored) {}
            if (!onMain) {
                try { th.join(150L); } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            }
        }
        if (ar != null && (th == null || !th.isAlive())) {
            try { ar.release(); } catch (Exception ignored) {}
        }
    }

    private void stopListeningInternal(boolean emitIdle) {
        boolean wasActive = micListening || audioRecordRunning.get() || speechRecognizer != null;
        micSessionGen.incrementAndGet();
        micListening = false;
        micContinuous = false;
        micSpeechFallback = false;
        lastPartialText = "";
        micMode = "idle";
        lastMicNativeEvent = "idle";
        cancelPendingMicRestart();
        destroySpeechRecognizerOnMain();
        stopAudioRecordAmbient();
        if (emitIdle && wasActive) {
            emitMicState("idle", null, null);
        }
    }

    private void scheduleSpeechRestart(final long sessionId, long delayMs, final boolean forceOnce) {
        synchronized (micLock) {
            cancelPendingMicRestart();
            if (!micListening || micEnergyOnly || micSessionGen.get() != sessionId) return;
            if (!forceOnce && !micContinuous) return;
            pendingRestartRunnable = new Runnable() {
                @Override
                public void run() {
                    synchronized (micLock) {
                        pendingRestartRunnable = null;
                    }
                    if (!micListening || micEnergyOnly || micSessionGen.get() != sessionId) return;
                    if (!forceOnce && !micContinuous) return;
                    startSpeechRecognizerOnMain(sessionId);
                }
            };
            mainHandler.postDelayed(pendingRestartRunnable, Math.max(150L, delayMs));
        }
    }

    private void promoteLastPartialIfPresent() {
        String partial = lastPartialText;
        if (partial == null || partial.trim().isEmpty()) return;
        String clean = partial.trim();
        lastPartialText = "";
        lastMicNativeEvent = "final_partial";
        JSArray alts = new JSArray();
        alts.put(clean);
        JSObject ev = new JSObject();
        ev.put("text", clean);
        ev.put("isFinal", true);
        ev.put("promotedFromPartial", true);
        ev.put("alternatives", alts);
        ev.put("confidence", 0.65);
        notifyListeners("micResult", ev);
    }

    private void startSpeechRecognizerOnMain(final long sessionId) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (!micListening || micEnergyOnly || micSessionGen.get() != sessionId) return;
                Context ctx = getContext();
                if (ctx == null) {
                    micListening = false;
                    micMode = "idle";
                    lastMicNativeEvent = "no_context";
                    emitMicState("error", "no_context", "Contexte Android indisponible");
                    return;
                }
                lastPartialText = "";
                micRmsSeen = false;
                if (speechRecognizer != null) {
                    try { speechRecognizer.cancel(); } catch (Exception ignored) {}
                    try { speechRecognizer.destroy(); } catch (Exception ignored) {}
                    speechRecognizer = null;
                }
                try {
                    if (micUsingOnDevice && Build.VERSION.SDK_INT >= 31) {
                        speechRecognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx);
                        micMode = "speech_ondevice";
                    } else {
                        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(ctx);
                        micMode = "speech";
                    }
                    speechRecognizer.setRecognitionListener(new RecognitionListener() {
                        @Override
                        public void onReadyForSpeech(Bundle params) {
                            if (!micListening || micSessionGen.get() != sessionId) return;
                            micDisconnectRetries = 0;
                            lastMicNativeEvent = "ready";
                            emitMicState("listening", null, null);
                        }

                        @Override
                        public void onBeginningOfSpeech() {
                            if (!micListening || micSessionGen.get() != sessionId) return;
                            micDisconnectRetries = 0;
                            lastMicNativeEvent = "speech_start";
                            emitMicState("listening", null, null);
                        }

                        @Override
                        public void onRmsChanged(float rmsdB) {
                            if (!micListening || micSessionGen.get() != sessionId) return;
                            if (!Float.isFinite(rmsdB)) return;
                            if (!micRmsSeen) {
                                micRmsSeen = true;
                                if ("starting".equals(lastMicNativeEvent) || "ready".equals(lastMicNativeEvent)) {
                                    lastMicNativeEvent = "rms";
                                }
                            }
                            long now = System.currentTimeMillis();
                            if (now - lastMicLevelEmitMs < 80L) return;
                            lastMicLevelEmitMs = now;
                            double norm = Math.max(0.0, Math.min(1.0, (rmsdB + 2.0) / 12.0));
                            JSObject ev = new JSObject();
                            ev.put("rms", (double) rmsdB);
                            ev.put("db", (double) rmsdB);
                            ev.put("norm", norm);
                            ev.put("hasRms", true);
                            notifyListeners("micLevel", ev);
                        }

                        @Override
                        public void onBufferReceived(byte[] buffer) {
                        }

                        @Override
                        public void onEndOfSpeech() {
                            if (!micListening || micSessionGen.get() != sessionId) return;
                            lastMicNativeEvent = "end_speech";
                            emitMicState("processing", null, null);
                        }

                        @Override
                        public void onError(int error) {
                            if (!micListening || micSessionGen.get() != sessionId) return;
                            lastMicNativeEvent = "error:" + error;
                            boolean isNoMatchOrTimeout = (error == SpeechRecognizer.ERROR_NO_MATCH
                                || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT);
                            if (isNoMatchOrTimeout && lastPartialText != null && !lastPartialText.trim().isEmpty()) {
                                promoteLastPartialIfPresent();
                                if (micContinuous && micListening && micSessionGen.get() == sessionId) {
                                    micConsecutiveErrors = 0;
                                    scheduleSpeechRestart(sessionId, 650L, false);
                                } else if (micSessionGen.get() == sessionId) {
                                    stopListeningInternal(true);
                                }
                                return;
                            }

                            boolean canFallbackOnDevice = !micUsingOnDevice && isOnDeviceRecognitionAvailableSafe()
                                && (error == SpeechRecognizer.ERROR_NETWORK
                                    || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT
                                    || error == SpeechRecognizer.ERROR_SERVER
                                    || error == SpeechRecognizer.ERROR_CLIENT
                                    || error == 12
                                    || error == 13);
                            if (canFallbackOnDevice) {
                                micUsingOnDevice = true;
                                micMode = "speech_ondevice";
                                lastMicNativeEvent = "fallback_ondevice";
                                emitMicState("listening", "fallback_ondevice", "Bascule sur la dictée hors-ligne Android…");
                                scheduleSpeechRestart(sessionId, 250L, true);
                                return;
                            }

                            boolean isDisconnect = (error == 11); // ERROR_SERVER_DISCONNECTED
                            boolean isTooMany = (error == 10); // ERROR_TOO_MANY_REQUESTS
                            if (isDisconnect || isTooMany) {
                                if (lastPartialText != null && !lastPartialText.trim().isEmpty()) {
                                    promoteLastPartialIfPresent();
                                }
                                // Recrée un binder frais : détruire l'instance déconnectée sur le thread principal
                                if (speechRecognizer != null) {
                                    try { speechRecognizer.cancel(); } catch (Exception ignored) {}
                                    try { speechRecognizer.destroy(); } catch (Exception ignored) {}
                                    speechRecognizer = null;
                                }
                                micDisconnectRetries++;
                                micConsecutiveErrors++;

                                if (isDisconnect && micDisconnectRetries >= 3 && !micUsingOnDevice && isOnDeviceRecognitionAvailableSafe()) {
                                    micUsingOnDevice = true;
                                    micMode = "speech_ondevice";
                                    lastMicNativeEvent = "fallback_ondevice";
                                    emitMicState("listening", "reconnecting_11", "Reconnexion vocale hors-ligne…");
                                    scheduleSpeechRestart(sessionId, 850L, true);
                                    return;
                                }

                                if (micContinuous) {
                                    int limit = isDisconnect ? MIC_MAX_DISCONNECT_RETRIES : MIC_MAX_CONSECUTIVE_ERRORS;
                                    int count = isDisconnect ? micDisconnectRetries : micConsecutiveErrors;
                                    if (count <= limit) {
                                        lastMicNativeEvent = isDisconnect ? "reconnecting_11" : "reconnecting_10";
                                        emitMicState(
                                            "listening",
                                            isDisconnect ? "reconnecting_11" : "reconnecting_10",
                                            isDisconnect ? "Reconnexion vocale…" : "Pause courte du service vocal…"
                                        );
                                        long delay = isDisconnect
                                            ? 850L + (long) micDisconnectRetries * 450L
                                            : 1600L + (long) micConsecutiveErrors * 600L;
                                        scheduleSpeechRestart(sessionId, delay, false);
                                        return;
                                    }
                                    stopListeningInternal(false);
                                    emitMicState("error", "speech_" + error, speechErrorToFrench(error));
                                    return;
                                }

                                if (isDisconnect && micDisconnectRetries <= 1) {
                                    lastMicNativeEvent = "reconnecting_11";
                                    emitMicState("listening", "reconnecting_11", "Reconnexion vocale…");
                                    scheduleSpeechRestart(sessionId, 800L, true);
                                    return;
                                }
                                stopListeningInternal(false);
                                emitMicState("error", "speech_" + error, speechErrorToFrench(error));
                                return;
                            }

                            String msg = speechErrorToFrench(error);
                            boolean isTransient = isNoMatchOrTimeout
                                || error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY;
                            if (micContinuous && isTransient) {
                                micConsecutiveErrors++;
                                if (micConsecutiveErrors <= MIC_MAX_CONSECUTIVE_ERRORS) {
                                    long baseDelay = (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) ? 750L : 450L;
                                    scheduleSpeechRestart(sessionId, baseDelay + (long) micConsecutiveErrors * 250L, false);
                                    return;
                                }
                                stopListeningInternal(false);
                                emitMicState("idle", "speech_timeout", "Aucune parole détectée — écoute mise en veille");
                                return;
                            }
                            stopListeningInternal(false);
                            emitMicState("error", "speech_" + error, msg);
                        }

                        @Override
                        public void onResults(Bundle results) {
                            if (!micListening || micSessionGen.get() != sessionId) return;
                            micConsecutiveErrors = 0;
                            micDisconnectRetries = 0;
                            boolean emitted = emitSpeechBundle(results, true);
                            if (emitted) {
                                lastPartialText = "";
                                lastMicNativeEvent = "final";
                            } else if (lastPartialText != null && !lastPartialText.trim().isEmpty()) {
                                promoteLastPartialIfPresent();
                            }
                            if (micContinuous && micListening && micSessionGen.get() == sessionId) {
                                scheduleSpeechRestart(sessionId, 650L, false);
                            } else if (micSessionGen.get() == sessionId) {
                                stopListeningInternal(true);
                            }
                        }

                        @Override
                        public void onPartialResults(Bundle partialResults) {
                            if (!micListening || micSessionGen.get() != sessionId) return;
                            if (emitSpeechBundle(partialResults, false)) {
                                lastMicNativeEvent = "partial";
                            }
                        }

                        @Override
                        public void onEvent(int eventType, Bundle params) {
                        }
                    });

                    Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, micLang);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, micLang);
                    intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                    intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                    intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);

                    emitMicState("listening", null, null);
                    speechRecognizer.startListening(intent);
                } catch (Exception e) {
                    stopListeningInternal(false);
                    lastMicNativeEvent = "speech_init";
                    emitMicState("error", "speech_init", "Erreur reconnaissance vocale : " + e.getMessage());
                }
            }
        });
    }

    private boolean emitSpeechBundle(Bundle bundle, boolean isFinal) {
        if (bundle == null) return false;
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return false;
        String best = matches.get(0);
        if (best == null || best.trim().isEmpty()) return false;
        String cleanBest = best.trim();
        if (!isFinal) {
            lastPartialText = cleanBest;
        }
        float[] scores = bundle.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
        double conf = (scores != null && scores.length > 0 && scores[0] >= 0f)
            ? (double) scores[0]
            : (isFinal ? 0.8 : 0.5);
        JSArray alts = new JSArray();
        int lim = Math.min(3, matches.size());
        for (int i = 0; i < lim; i++) {
            String s = matches.get(i);
            if (s != null && !s.trim().isEmpty()) alts.put(s.trim());
        }
        JSObject ev = new JSObject();
        ev.put("text", cleanBest);
        ev.put("isFinal", isFinal);
        ev.put("alternatives", alts);
        ev.put("confidence", conf);
        notifyListeners("micResult", ev);
        return true;
    }

    private void startAudioRecordAmbient(final long sessionId) {
        stopAudioRecordAmbient();
        if (!hasRecordAudioPermission()) {
            stopListeningInternal(false);
            emitMicState("error", "permission_denied", "Permission microphone refusée");
            return;
        }
        int rate = 16000;
        int minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (minBuf <= 0) {
            rate = 8000;
            minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        }
        if (minBuf <= 0) {
            stopListeningInternal(false);
            emitMicState("error", "audiorecord_unavailable", "AudioRecord indisponible");
            return;
        }
        final int sampleRate = rate;
        final int frameSamples = Math.max(minBuf / 2, sampleRate / 10);
        final int bufBytes = Math.max(minBuf, frameSamples * 2);

        final AudioRecord rec;
        try {
            rec = new AudioRecord(
                MediaRecorder.AudioSource.MIC,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufBytes
            );
            if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
                try { rec.release(); } catch (Exception ignored) {}
                stopListeningInternal(false);
                emitMicState("error", "audiorecord_init", "Initialisation micro impossible");
                return;
            }
        } catch (SecurityException se) {
            stopListeningInternal(false);
            emitMicState("error", "permission_denied", "Permission microphone refusée");
            return;
        } catch (Exception e) {
            stopListeningInternal(false);
            emitMicState("error", "audiorecord_init", "Erreur micro : " + e.getMessage());
            return;
        }

        audioRecord = rec;
        audioRecordRunning.set(true);
        ambientBaseline = 0.04;
        emitMicState("listening", null, null);

        Thread th = new Thread(new Runnable() {
            @Override
            public void run() {
                short[] buf = new short[frameSamples];
                try {
                    rec.startRecording();
                    while (audioRecordRunning.get() && micListening && micSessionGen.get() == sessionId) {
                        int read = rec.read(buf, 0, buf.length);
                        if (read <= 0) {
                            if (read < 0) break;
                            continue;
                        }
                        double sumSq = 0.0;
                        int peakAbs = 0;
                        int zeroCross = 0;
                        short prev = buf[0];
                        for (int i = 0; i < read; i++) {
                            short s = buf[i];
                            int a = Math.abs((int) s);
                            if (a > peakAbs) peakAbs = a;
                            double nf = s / 32768.0;
                            sumSq += nf * nf;
                            if (i > 0 && ((prev >= 0 && s < 0) || (prev < 0 && s >= 0))) {
                                zeroCross++;
                            }
                            prev = s;
                        }
                        double rms = Math.sqrt(sumSq / read);
                        double peak = peakAbs / 32768.0;
                        double db = 20.0 * Math.log10(Math.max(rms, 1e-5));
                        double norm = Math.max(0.0, Math.min(1.0, (db + 55.0) / 50.0));
                        double zcr = (double) zeroCross / read;
                        String activity = norm < 0.12 ? "silence"
                            : (norm < 0.32 ? "murmur" : (norm < 0.65 ? "speech" : "loud"));

                        JSObject lev = new JSObject();
                        lev.put("rms", rms);
                        lev.put("peak", peak);
                        lev.put("db", db);
                        lev.put("norm", norm);
                        lev.put("zcr", zcr);
                        lev.put("activity", activity);
                        notifyListeners("micLevel", lev);

                        long now = System.currentTimeMillis();
                        double threshold = Math.max(0.42, ambientBaseline + 0.24);
                        if (norm > threshold && (now - lastSoundEventMs) > 1200L) {
                            lastSoundEventMs = now;
                            String kind = peak > 0.72 ? "clap" : (zcr > 0.18 ? "sharp" : "voice");
                            JSObject sev = new JSObject();
                            sev.put("norm", norm);
                            sev.put("peak", peak);
                            sev.put("db", db);
                            sev.put("zcr", zcr);
                            sev.put("kind", kind);
                            sev.put("ts", now);
                            notifyListeners("micSoundEvent", sev);
                        }
                        ambientBaseline = ambientBaseline * 0.94 + norm * 0.06;
                    }
                } catch (Exception e) {
                    if (audioRecordRunning.get() && micSessionGen.get() == sessionId) {
                        micListening = false;
                        micMode = "idle";
                        emitMicState("error", "audiorecord_read", "Lecture micro interrompue : " + e.getMessage());
                    }
                } finally {
                    if (micSessionGen.get() == sessionId) {
                        audioRecordRunning.set(false);
                    }
                    try { rec.stop(); } catch (Exception ignored) {}
                    try { rec.release(); } catch (Exception ignored) {}
                    if (audioRecord == rec) audioRecord = null;
                }
            }
        }, "NeuroCore-AudioRecord");
        th.setDaemon(true);
        audioRecordThread = th;
        th.start();
    }
}

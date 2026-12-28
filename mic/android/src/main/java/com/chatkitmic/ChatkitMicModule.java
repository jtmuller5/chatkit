package com.chatkitmic;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.util.Base64;
import android.util.Log;
import android.view.View;

import androidx.core.content.ContextCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.lang.ref.WeakReference;

/**
 * The microphone, recording 16-bit mono PCM at 16 kHz for as long as it is asked to, and
 * handing it to JavaScript as base64 in 100 ms chunks (`chatkitMicAudio` {gen, data}).
 * `chatkitMicEnded` {gen, error} says the recording stopped by itself (the microphone
 * failed). Each start has a number, so chunks of an earlier recording can be told apart.
 * The screen stays on while it records: a screen that times out puts the app in the
 * background, which ends the listen.
 */
public class ChatkitMicModule extends ReactContextBaseJavaModule {
    private static final String TAG = "ChatkitMic";
    private static final int RATE = 16000;

    private volatile boolean recording = false;
    private volatile int gen = 0;
    /** The view holding the screen on, while one does. Touched on the UI thread only. */
    private WeakReference<View> awake = new WeakReference<>(null);

    public ChatkitMicModule(ReactApplicationContext context) {
        super(context);
    }

    @Override
    public String getName() {
        return "ChatkitMic";
    }

    @ReactMethod
    public void start(Promise promise) {
        ReactApplicationContext ctx = getReactApplicationContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            promise.reject("permission", "Dictation needs the microphone. Allow it in the app's settings.");
            return;
        }
        stop();
        final int mine = ++gen;
        final AudioRecord rec;
        try {
            int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, Math.max(min, RATE * 2));
        } catch (Throwable e) {
            promise.reject("mic", "Could not open the microphone: " + e.getMessage());
            return;
        }
        if (rec.getState() != AudioRecord.STATE_INITIALIZED) {
            rec.release();
            promise.reject("mic", "Could not open the microphone. Is another app using it?");
            return;
        }
        recording = true;
        syncAwake();
        Thread reader = new Thread(() -> {
            String error = null;
            try {
                byte[] buf = new byte[3200]; // 100 ms
                rec.startRecording();
                while (recording && mine == gen) {
                    int n = rec.read(buf, 0, buf.length);
                    if (n > 0) {
                        WritableMap chunk = Arguments.createMap();
                        chunk.putInt("gen", mine);
                        chunk.putString("data", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP));
                        emit("chatkitMicAudio", chunk);
                    } else if (n < 0) {
                        // A dead microphone answers with an error code at once, for ever.
                        error = "The microphone stopped (" + n + ")";
                        break;
                    }
                }
            } catch (Throwable e) {
                Log.e(TAG, "recording", e);
                error = "The microphone failed: " + e.getMessage();
            } finally {
                try { rec.stop(); } catch (Throwable ignored) { }
                rec.release();
            }
            if (error != null && mine == gen) {
                recording = false;
                syncAwake();
                WritableMap ended = Arguments.createMap();
                ended.putInt("gen", mine);
                ended.putString("error", error);
                emit("chatkitMicEnded", ended);
            }
        }, "chatkit-mic");
        reader.start();
        promise.resolve(mine);
    }

    @ReactMethod
    public void stop() {
        recording = false;
        gen++;
        syncAwake();
    }

    /** Keeps the screen on if it is recording now, and lets it sleep if not. A view's
     *  keepScreenOn, not the window's FLAG_KEEP_SCREEN_ON: the app may hold that flag for
     *  something of its own (Gus's voice chat does), and clearing it here would end that. */
    private void syncAwake() {
        UiThreadUtil.runOnUiThread(() -> {
            View held = awake.get();
            Activity activity = recording ? getReactApplicationContext().getCurrentActivity() : null;
            View view = activity == null ? null : activity.getWindow().getDecorView();
            if (held == view) return;
            if (held != null) held.setKeepScreenOn(false);
            if (view != null) view.setKeepScreenOn(true);
            awake = new WeakReference<>(view);
        });
    }

    /** Stops recording [which] only if it is still the current one: a late stop from an
     *  older start must not end a newer recording. */
    @ReactMethod
    public void stopGen(int which) {
        if (which == gen) stop();
    }

    // NativeEventEmitter asks for these.
    @ReactMethod
    public void addListener(String name) { }

    @ReactMethod
    public void removeListeners(double count) { }

    @Override
    public void invalidate() {
        stop();
        super.invalidate();
    }

    private void emit(String name, WritableMap body) {
        ReactApplicationContext ctx = getReactApplicationContext();
        try {
            if (!ctx.hasActiveReactInstance()) return;
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit(name, body);
        } catch (Throwable e) {
            Log.w(TAG, "emit " + name, e);
        }
    }
}

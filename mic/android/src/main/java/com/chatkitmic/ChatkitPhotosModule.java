package com.chatkitmic;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
import android.util.Size;

import androidx.annotation.RequiresApi;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.BaseActivityEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * Android's photo picker, answering as soon as the pictures are chosen: where they are
 * and a small thumbnail of each, with no photo read or copied, so they show at once. Making a picture smaller is
 * the slow part (a decode and an encode each), so it is a call of its own, `shrink`,
 * done while the message is being written.
 */
public class ChatkitPhotosModule extends ReactContextBaseJavaModule {
    private static final String TAG = "ChatkitPhotos";
    private static final int REQUEST = 47311;
    private static final int THUMB = 256; // the tile is 64 dp
    private static final long DAY = 24L * 60 * 60 * 1000;

    private final ExecutorService names = Executors.newSingleThreadExecutor();
    private final ExecutorService thumbnails = Executors.newFixedThreadPool(4);
    // Two at a time: a full-size photo takes tens of megabytes while it is decoded.
    private final ExecutorService shrinking = Executors.newFixedThreadPool(2);
    private Promise waiting;

    private final ActivityEventListener listener = new BaseActivityEventListener() {
        @Override
        public void onActivityResult(Activity activity, int request, int result, Intent data) {
            if (request != REQUEST) return;
            Promise promise = take(null);
            if (promise == null) return;
            List<Uri> uris = result == Activity.RESULT_OK ? chosen(data) : new ArrayList<>();
            names.execute(() -> {
                try {
                    promise.resolve(described(uris));
                } catch (Throwable e) {
                    promise.reject("photos", "Could not read the photos: " + e.getMessage());
                }
            });
        }
    };

    public ChatkitPhotosModule(ReactApplicationContext context) {
        super(context);
        context.addActivityEventListener(listener);
    }

    @Override
    public String getName() {
        return "ChatkitPhotos";
    }

    /** The promise waiting for the picker, with [next] put in its place. */
    private synchronized Promise take(Promise next) {
        Promise was = waiting;
        waiting = next;
        return was;
    }

    /** Pick pictures, any number: [{uri, thumb, name, mime, size}], empty when backed out of. */
    @ReactMethod
    public void pick(Promise promise) {
        Activity activity = getReactApplicationContext().getCurrentActivity();
        if (activity == null) {
            promise.reject("photos", "The app is not on the screen");
            return;
        }
        Promise before = take(promise);
        if (before != null) before.resolve(Arguments.createArray());
        try {
            activity.startActivityForResult(picker(), REQUEST);
        } catch (Throwable e) {
            Promise mine = take(null);
            if (mine != null) mine.reject("photos", "Could not open the photos: " + e.getMessage());
        }
    }

    private static Intent picker() {
        if (Build.VERSION.SDK_INT >= 33) {
            return new Intent(MediaStore.ACTION_PICK_IMAGES)
                    .setType("image/*")
                    .putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit());
        }
        return new Intent(Intent.ACTION_GET_CONTENT)
                .setType("image/*")
                .addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    }

    private static List<Uri> chosen(Intent data) {
        Set<Uri> uris = new LinkedHashSet<>();
        if (data != null) {
            ClipData clip = data.getClipData();
            for (int i = 0; clip != null && i < clip.getItemCount(); i++) {
                if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
            }
            if (data.getData() != null) uris.add(data.getData());
        }
        return new ArrayList<>(uris);
    }

    private WritableArray described(List<Uri> uris) {
        ContentResolver resolver = getReactApplicationContext().getContentResolver();
        File dir = folder();
        List<Future<String>> thumbs = new ArrayList<>();
        for (Uri uri : uris) thumbs.add(thumbnails.submit(() -> thumbnail(resolver, uri, dir)));
        WritableArray all = Arguments.createArray();
        for (int i = 0; i < uris.size(); i++) {
            Uri uri = uris.get(i);
            WritableMap one = Arguments.createMap();
            one.putString("uri", uri.toString());
            try {
                String mime = resolver.getType(uri);
                if (mime != null) one.putString("mime", mime);
            } catch (Throwable e) {
                Log.w(TAG, "type", e);
            }
            try (Cursor c = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    if (!c.isNull(0)) one.putString("name", c.getString(0));
                    if (!c.isNull(1)) one.putDouble("size", c.getLong(1));
                }
            } catch (Throwable e) {
                Log.w(TAG, "name", e);
            }
            try {
                String thumb = thumbs.get(i).get();
                if (thumb != null) one.putString("thumb", thumb);
            } catch (Throwable e) {
                Log.w(TAG, "thumb", e);
            }
            all.pushMap(one);
        }
        return all;
    }

    /**
     * The small picture Android already keeps of [uri], as a file. Drawing the tile from the
     * photo itself reads all of it: seconds for a few 12-megapixel ones. Null where there is none.
     */
    private static String thumbnail(ContentResolver resolver, Uri uri, File dir) {
        if (Build.VERSION.SDK_INT < 29) return null;
        try {
            Bitmap small = resolver.loadThumbnail(uri, new Size(THUMB, THUMB), null);
            File out = new File(dir, UUID.randomUUID() + ".thumb");
            boolean clear = small.hasAlpha();
            try (OutputStream os = new FileOutputStream(out)) {
                small.compress(clear ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 85, os);
            } finally {
                small.recycle();
            }
            return Uri.fromFile(out).toString();
        } catch (Throwable e) {
            Log.w(TAG, "thumbnail", e);
            return null;
        }
    }

    /**
     * A copy of [uri] at most [max] px a side, turned the way its EXIF says: {uri, mime,
     * size}. Null when the picture is fine as it is, or cannot be made smaller: the
     * original is then the one to send.
     */
    @ReactMethod
    public void shrink(String uri, double max, double quality, Promise promise) {
        shrinking.execute(() -> {
            try {
                promise.resolve(Build.VERSION.SDK_INT >= 28 ? smaller(Uri.parse(uri), (int) max, (int) quality) : null);
            } catch (Throwable e) { // OutOfMemoryError too
                Log.w(TAG, "shrink", e);
                promise.resolve(null);
            }
        });
    }

    @RequiresApi(28)
    private WritableMap smaller(Uri uri, int max, int quality) throws IOException {
        ContentResolver resolver = getReactApplicationContext().getContentResolver();
        final boolean[] needed = {false};
        final String[] type = {""};
        Bitmap bitmap;
        try {
            bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri), (decoder, info, source) -> {
                int w = info.getSize().getWidth();
                int h = info.getSize().getHeight();
                type[0] = info.getMimeType();
                boolean common = "image/jpeg".equals(type[0]) || "image/png".equals(type[0]) || "image/webp".equals(type[0]);
                boolean large = Math.max(w, h) > max;
                // A moving picture would become a still. A HEIC is made a JPEG at any size.
                needed[0] = !info.isAnimated() && !"image/gif".equals(type[0]) && (large || !common);
                if (!needed[0]) throw new FineAsItIs();
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                if (large) {
                    float scale = (float) max / Math.max(w, h);
                    decoder.setTargetSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
                }
            });
        } catch (FineAsItIs e) {
            return null;
        }
        boolean png = "image/png".equals(type[0]);
        File out = new File(folder(), UUID.randomUUID() + (png ? ".png" : ".jpg"));
        try (OutputStream os = new FileOutputStream(out)) {
            bitmap.compress(png ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, quality, os);
        } finally {
            bitmap.recycle();
        }
        WritableMap made = Arguments.createMap();
        made.putString("uri", Uri.fromFile(out).toString());
        made.putString("mime", png ? "image/png" : "image/jpeg");
        made.putDouble("size", out.length());
        return made;
    }

    /** Stops a decode once its header shows there is nothing to do. */
    private static class FineAsItIs extends RuntimeException { }

    /** Where the smaller copies go; those of more than a day ago are removed. */
    private File folder() {
        File dir = new File(getReactApplicationContext().getCacheDir(), "chatkit-photos");
        dir.mkdirs();
        File[] old = dir.listFiles();
        long before = System.currentTimeMillis() - DAY;
        if (old != null) for (File f : old) if (f.lastModified() < before) f.delete();
        return dir;
    }

    @Override
    public void invalidate() {
        getReactApplicationContext().removeActivityEventListener(listener);
        names.shutdown();
        thumbnails.shutdown();
        shrinking.shutdown();
        super.invalidate();
    }
}

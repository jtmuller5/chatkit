package com.chatkitmic;

import android.app.Activity;
import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.view.WindowInsetsAnimation;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;

import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;

import java.util.ArrayList;
import java.util.List;

/**
 * THE CHAT COMES DOWN WITH THE KEYBOARD. When the keyboard starts to close, Android gives
 * the window its full height at once, so the conversation and the composer were at the
 * bottom in one frame while the keyboard was still sliding away over them.
 *
 * Here the chat is drawn higher for as long as the slide lasts: on every frame the
 * composer keeps the distance to the keyboard it had when the slide began, until it
 * reaches its own place. The place is read from the layout on each frame, so a layout that
 * arrives in the middle (React Native lays out the safe area a few frames late) does not
 * make it hop. The views are found by nativeID, set by chatkit's ChatView.
 */
public class ChatkitKeyboardModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
    private static final String CHAT = "chatkit-chat";
    private static final String COMPOSER = "chatkit-composer";

    private volatile boolean wanted = false;
    private View watched;

    public ChatkitKeyboardModule(ReactApplicationContext context) {
        super(context);
        context.addLifecycleEventListener(this);
    }

    @NonNull
    @Override
    public String getName() {
        return "ChatkitKeyboard";
    }

    /** Called by each chat as it opens. The activity is watched once. */
    @ReactMethod
    public void watch() {
        wanted = true;
        UiThreadUtil.runOnUiThread(this::attach);
    }

    @Override
    public void onHostResume() {
        if (wanted) attach();
    }

    @Override
    public void onHostPause() {}

    @Override
    public void onHostDestroy() {
        watched = null;
    }

    private void attach() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        Activity activity = getReactApplicationContext().getCurrentActivity();
        if (activity == null) return;
        View decor = activity.getWindow().getDecorView();
        if (decor == watched) return;
        watched = decor;
        decor.setWindowInsetsAnimationCallback(new Ride(decor));
    }

    /** One chat on screen: what is moved, and the composer whose place decides by how much. */
    private static class Chat {
        final View chat;
        final View composer;
        /** From the composer's lower edge to the keyboard's top, as the slide began. */
        final int gap;

        Chat(View chat, View composer, int gap) {
            this.chat = chat;
            this.composer = composer;
            this.gap = gap;
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private static class Ride extends WindowInsetsAnimation.Callback implements ViewTreeObserver.OnPreDrawListener {
        private final View decor;
        private final List<Chat> chats = new ArrayList<>();
        private WindowInsetsAnimation slide;
        private int keyboard;

        Ride(View decor) {
            super(DISPATCH_MODE_CONTINUE_ON_SUBTREE);
            this.decor = decor;
        }

        @Override
        public void onPrepare(@NonNull WindowInsetsAnimation animation) {
            if ((animation.getTypeMask() & WindowInsets.Type.ime()) == 0) return;
            finish();
            // Still the insets from before the slide: no keyboard means it is opening.
            WindowInsets now = decor.getRootWindowInsets();
            keyboard = now == null ? 0 : now.getInsets(WindowInsets.Type.ime()).bottom;
            if (keyboard <= 0) return;
            find(decor);
            if (chats.isEmpty()) return;
            slide = animation;
            decor.getViewTreeObserver().addOnPreDrawListener(this);
        }

        @NonNull
        @Override
        public WindowInsets onProgress(@NonNull WindowInsets insets, @NonNull List<WindowInsetsAnimation> running) {
            if (slide != null) {
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                keyboard = ime.bottom;
                // The slide does not redraw this window by itself.
                decor.postInvalidateOnAnimation();
                place();
            }
            return insets;
        }

        @Override
        public void onEnd(@NonNull WindowInsetsAnimation animation) {
            if (animation == slide) finish();
        }

        @Override
        public boolean onPreDraw() {
            place();
            return true;
        }

        private void place() {
            for (Chat c : chats) {
                float up = decor.getHeight() - keyboard - c.gap - bottomOf(c);
                c.chat.setTranslationY(Math.min(0f, up));
            }
        }

        private void finish() {
            slide = null;
            for (Chat c : chats) c.chat.setTranslationY(0f);
            chats.clear();
            decor.getViewTreeObserver().removeOnPreDrawListener(this);
        }

        /** The composer's lower edge in the window, where the layout puts it. */
        private static float bottomOf(Chat c) {
            return bottomOf(c.chat, c.composer);
        }

        private static float bottomOf(View chat, View composer) {
            int[] at = new int[2];
            composer.getLocationInWindow(at);
            return at[1] + composer.getHeight() - chat.getTranslationY();
        }

        private void find(View v) {
            if (v.getVisibility() != View.VISIBLE) return;
            if (CHAT.equals(v.getTag(com.facebook.react.R.id.view_tag_native_id))) {
                View composer = named(v, COMPOSER);
                if (composer == null) return;
                int gap = Math.round(decor.getHeight() - keyboard - bottomOf(v, composer));
                // Not sitting on the keyboard (a chat under a sheet that has it): left alone.
                if (gap >= 0) chats.add(new Chat(v, composer, gap));
                return;
            }
            if (v instanceof ViewGroup) {
                ViewGroup g = (ViewGroup) v;
                for (int i = 0; i < g.getChildCount(); i++) find(g.getChildAt(i));
            }
        }

        private static View named(View v, String id) {
            if (id.equals(v.getTag(com.facebook.react.R.id.view_tag_native_id))) return v;
            if (v instanceof ViewGroup) {
                ViewGroup g = (ViewGroup) v;
                // The composer is the last of the chat's parts.
                for (int i = g.getChildCount() - 1; i >= 0; i--) {
                    View found = named(g.getChildAt(i), id);
                    if (found != null) return found;
                }
            }
            return null;
        }
    }
}

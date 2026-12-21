package dev.invar;

import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

/**
 * Forces every Invar NativeView host container and WebView (including Site views)
 * to pure black before first visibility/draw, preventing white flashes on load,
 * reload, and save reset without modifying the vendored deps/invar tree.
 */
public final class PionDarkWebViewHook {
    private PionDarkWebViewHook() {}

    private static final ViewGroup.OnHierarchyChangeListener LISTENER =
            new ViewGroup.OnHierarchyChangeListener() {
                @Override
                public void onChildViewAdded(View parent, View child) {
                    darkenTree(child);
                }

                @Override
                public void onChildViewRemoved(View parent, View child) {}
            };

    public static void install() {
        FrameLayout layer = NativeViews.layer;
        if (layer == null) return;
        layer.setBackgroundColor(Color.BLACK);
        int count = layer.getChildCount();
        for (int i = 0; i < count; i++) {
            darkenTree(layer.getChildAt(i));
        }
        layer.setOnHierarchyChangeListener(LISTENER);
    }

    private static void darkenTree(View v) {
        if (v == null) return;
        if (v instanceof WebView || v instanceof NativeViews.TouchFrame) {
            v.setBackgroundColor(Color.BLACK);
        }
        if (v instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) v;
            int count = vg.getChildCount();
            for (int i = 0; i < count; i++) {
                darkenTree(vg.getChildAt(i));
            }
            vg.setOnHierarchyChangeListener(LISTENER);
        }
    }
}

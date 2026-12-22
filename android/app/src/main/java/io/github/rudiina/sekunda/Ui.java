package io.github.rudiina.sekunda;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The few building blocks both screens share. */
final class Ui {
  static int dp(Context c, float v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }
  static TextView text(Context c, String s, float size, int color, boolean strong) { TextView t = new TextView(c); t.setText(s); t.setTextSize(size); t.setTextColor(c.getColor(color)); t.setTypeface(Typeface.create(strong ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL)); if (strong) t.setLetterSpacing(-.02f); t.setLineSpacing(0, strong ? 1f : 1.2f); return t; }
  static Button button(Context c, int s, boolean main) {
    Button b = new Button(c); b.setText(s); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight(dp(c, 54)); b.setStateListAnimator(null); b.setTextColor(c.getColor(main ? R.color.bg : R.color.ink));
    GradientDrawable g = box(c, main ? c.getColor(R.color.ink) : 0, main ? 0 : c.getColor(R.color.line)); b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x40808080), g, null)); return b;
  }
  static GradientDrawable box(Context c, int fill, int line) { GradientDrawable g = new GradientDrawable(); g.setCornerRadius(dp(c, 5)); g.setColor(fill); if (line != 0) g.setStroke(dp(c, 1), line); return g; }
  static LinearLayout.LayoutParams gap(Context c, float top) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = dp(c, top); return p; }
  static void insets(View v, int side) { v.setPadding(side, side, side, side); v.setOnApplyWindowInsetsListener((w, i) -> { @SuppressWarnings("deprecation") int t = i.getSystemWindowInsetTop(), b = i.getSystemWindowInsetBottom(); w.setPadding(side, t + side, side, b + side); return i; }); }
}

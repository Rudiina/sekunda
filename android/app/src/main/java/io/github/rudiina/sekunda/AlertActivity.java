package io.github.rudiina.sekunda;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Locale;

/** The warning itself. Opens over the lock screen. */
public class AlertActivity extends Activity {
  private TextView head, count, sub, info, drill; private LinearLayout root;
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); setShowWhenLocked(true); setTurnScreenOn(true); getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setGravity(Gravity.CENTER); Ui.insets(root, Ui.dp(this, 24));
    drill = Ui.text(this, getString(R.string.drill), 19, R.color.ink, true); drill.setBackgroundColor(getColor(R.color.bg)); int p = Ui.dp(this, 14); drill.setPadding(p, p, p, p); head = Ui.text(this, "", 38, R.color.ink, true); count = Ui.text(this, "", 170, R.color.ink, true); count.setIncludeFontPadding(false); sub = Ui.text(this, "", 21, R.color.ink, false); info = Ui.text(this, "", 17, R.color.ink, false);
    Button ok = Ui.button(this, R.string.close, true); ok.setOnClickListener(v -> finish()); for (TextView t : new TextView[]{drill, head, count, sub, info}) { t.setGravity(Gravity.CENTER); root.addView(t, Ui.gap(this, 14)); } root.addView(ok, Ui.gap(this, 36)); setContentView(root); tick();
  }
  private void tick() {
    if (isFinishing() || isDestroyed()) return; ListenService.Quake q = ListenService.quake; if (q == null) { finish(); return; }
    double s = (q.arrives - SystemClock.elapsedRealtime()) / 1000.0; boolean soon = q.alert && s > 0; int back = getColor(q.alert ? R.color.signal : R.color.bg); getWindow().getDecorView().setBackgroundColor(back); getWindow().setStatusBarColor(back); getWindow().setNavigationBarColor(back); root.setBackgroundColor(back); drill.setVisibility(q.drill ? TextView.VISIBLE : TextView.GONE); head.setText(q.alert ? R.string.drop : R.string.weak);
    count.setVisibility(soon ? TextView.VISIBLE : TextView.GONE); count.setText(String.valueOf((int) Math.ceil(s))); sub.setText(!q.alert ? R.string.weak_t : soon ? R.string.secs : R.string.now); info.setText(getString(R.string.info, String.format(Locale.US, "%.1f", q.magnitude), q.km)); root.postDelayed(this::tick, 100);
  }
}

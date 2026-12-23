package io.github.rudiina.sekunda;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.AutoCompleteTextView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextClock;
import android.widget.TextView;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {
  private SharedPreferences pref; private LinearLayout setup, live; private EditText server; private AutoCompleteTextView city; private TextView error, state, online, hint; private Button fix; private final Map<String, String[]> cities = new HashMap<>(); private boolean visible;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); pref = ListenService.prefs(this); int side = Ui.dp(this, 26); ScrollView scroll = new ScrollView(this); scroll.setFillViewport(true); LinearLayout root = column(); Ui.insets(root, side); scroll.addView(root); root.addView(Ui.text(this, "Sekunda", 21, R.color.ink, true));
    setup = column(); setup.addView(Ui.text(this, getString(R.string.intro), 38, R.color.ink, true), Ui.gap(this, 36)); setup.addView(Ui.text(this, getString(R.string.lead), 17, R.color.mute, false), Ui.gap(this, 14));
    server = new EditText(this); server.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); field(server, R.string.server); server.setText(pref.getString("server", "https://sekunda.onrender.com")); city = new AutoCompleteTextView(this); city.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS); city.setThreshold(2); field(city, R.string.city); city.setText(pref.getString("city", ""));
    error = Ui.text(this, "", 16, R.color.signal, true); setup.addView(error, Ui.gap(this, 12)); Button go = Ui.button(this, R.string.start, true); go.setOnClickListener(v -> begin(server.getText().toString(), city.getText().toString())); setup.addView(go, Ui.gap(this, 12)); setup.addView(Ui.text(this, getString(R.string.privacy), 14, R.color.mute, false), Ui.gap(this, 22));
    live = column(); live.setGravity(Gravity.CENTER); TextClock clock = new TextClock(this); clock.setFormat12Hour("HH:mm"); clock.setFormat24Hour("HH:mm"); clock.setTextSize(96); clock.setTextColor(getColor(R.color.ink)); clock.setLetterSpacing(-.05f); clock.setGravity(Gravity.CENTER); live.addView(clock, Ui.gap(this, 0));
    state = Ui.text(this, "", 20, R.color.ink, true); online = Ui.text(this, "", 16, R.color.mute, false); hint = Ui.text(this, "", 15, R.color.mute, false); for (TextView t : new TextView[]{state, online, hint}) { t.setGravity(Gravity.CENTER); live.addView(t, Ui.gap(this, 10)); }
    fix = Ui.button(this, R.string.fix_full, true); live.addView(fix, Ui.gap(this, 28)); Button off = Ui.button(this, R.string.stop, false); off.setOnClickListener(v -> { pref.edit().putBoolean("on", false).apply(); startService(new Intent(this, ListenService.class).setAction(ListenService.STOP)); show(); }); live.addView(off, Ui.gap(this, 12));
    root.addView(setup); root.addView(live, new LinearLayout.LayoutParams(-1, 0, 1)); setContentView(scroll); load();
    if (BuildConfig.DEBUG && getIntent().hasExtra("server")) begin(getIntent().getStringExtra("server"), getIntent().getStringExtra("city"));                     // used by the automatic test only
    else if (pref.getBoolean("on", false) && !ListenService.running) ListenService.start(this); show();
  }
  private LinearLayout column() { LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); return l; }
  private void field(EditText e, int label) { TextView t = Ui.text(this, getString(label), 14, R.color.mute, false); e.setId(View.generateViewId()); t.setLabelFor(e.getId()); setup.addView(t, Ui.gap(this, 22)); e.setTextSize(17); e.setSingleLine(true); e.setTextColor(getColor(R.color.ink)); int p = Ui.dp(this, 14); e.setPadding(p, p, p, p); e.setBackground(Ui.box(this, 0xFF131518, getColor(R.color.line))); setup.addView(e, Ui.gap(this, 6)); }
  private void load() {
    ArrayList<String> names = new ArrayList<>(); try (java.io.InputStream s = getAssets().open("cities.tsv")) { for (String l : Detector.read(s).split("\n")) { String[] c = l.split("\t"); if (c.length >= 3 && !cities.containsKey(c[0].toLowerCase(Locale.ROOT))) { cities.put(c[0].toLowerCase(Locale.ROOT), c); names.add(c[0]); } } } catch (IOException e) { throw new IllegalStateException(e); }
    city.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_dropdown_item_1line, names));
  }
  private void begin(String s, String c) {
    String url = Net.clean(s); String[] at = cities.get(c.trim().toLowerCase(Locale.ROOT)); if (url == null) { error.setText(R.string.bad_server); return; } if (at == null) { error.setText(R.string.bad_city); return; } error.setText("");
    pref.edit().putString("server", url).putString("city", at[0]).putString("lat", at[1]).putString("lon", at[2]).putBoolean("school", at.length > 3).putBoolean("on", true).remove("id").remove("token").apply();
    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1); ListenService.start(this); show();
  }
  @Override protected void onResume() { super.onResume(); visible = true; tick(); }
  @Override protected void onPause() { visible = false; super.onPause(); }
  private void tick() { if (!visible) return; show(); live.postDelayed(this::tick, 500); }
  private void show() {
    boolean on = pref.getBoolean("on", false); setup.setVisibility(on ? View.GONE : View.VISIBLE); live.setVisibility(on ? View.VISIBLE : View.GONE); if (!on) return;
    state.setText(ListenService.status); online.setText(ListenService.online > 0 ? getString(R.string.online, ListenService.online) : ""); hint.setText(ListenService.status == R.string.s_plug ? getString(R.string.unplugged) : ListenService.trial > 0 ? getString(R.string.trial, 8 - ListenService.trial) : "");
    NotificationManager m = getSystemService(NotificationManager.class); boolean notes = m.areNotificationsEnabled(), full = Build.VERSION.SDK_INT < 34 || m.canUseFullScreenIntent(); fix.setVisibility(notes && full ? View.GONE : View.VISIBLE); fix.setText(notes ? R.string.fix_full : R.string.fix_note);
    fix.setOnClickListener(v -> startActivity(notes && Build.VERSION.SDK_INT >= 34 ? new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getPackageName())) : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())));
  }
}

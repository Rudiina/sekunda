package io.github.rudiina.sekunda;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;
import java.util.Locale;

/** Measures shaking while the phone charges, and waits for warnings all the time. Works with the screen off. */
public class ListenService extends Service implements SensorEventListener {
  static final String TAG = "Sekunda", RUN = "run", ALERT = "alert", WEAK = "weak", STOP = "stop";
  static final class Quake { double id, magnitude; int km; boolean alert, drill; long arrives; }      // arrives: on this phone's own clock

  static volatile int status = R.string.s_settling, online = 0; /* days a school phone still has to learn */ static volatile int trial; static volatile boolean running = false; static volatile Quake quake;

  private SharedPreferences pref; private SensorManager sensors; private Sensor accel; private HandlerThread measure, talk; private Handler measuring, talking; private Thread poll;
  private PowerManager.WakeLock wake; private WifiManager.WifiLock wifi; private Detector det; private volatile boolean stop = false, charging = false, offline = false; private int shown = 0; private double told = 0;
  private double next, lt, lx, ly, lz; private final boolean[] moved = new boolean[700]; private double sx, sy, sz; private int count, base, still, dirt; private long reportedAt = -100000;

  static void start(Context c) { c.startForegroundService(new Intent(c, ListenService.class)); }
  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("sekunda", MODE_PRIVATE); }

  @Override public void onCreate() {
    pref = prefs(this); NotificationManager m = getSystemService(NotificationManager.class);
    NotificationChannel run = new NotificationChannel(RUN, getString(R.string.ch_run), NotificationManager.IMPORTANCE_LOW), al = new NotificationChannel(ALERT, getString(R.string.ch_alert), NotificationManager.IMPORTANCE_HIGH), we = new NotificationChannel(WEAK, getString(R.string.ch_weak), NotificationManager.IMPORTANCE_LOW);
    al.setSound(null, null); al.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); al.setBypassDnd(true); m.createNotificationChannel(run); m.createNotificationChannel(al); m.createNotificationChannel(we);   // the service plays the sound itself, on the alarm volume
    if (Build.VERSION.SDK_INT >= 34) startForeground(1, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(1, note());
    wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sekunda:listen"); wake.setReferenceCounted(false);
    wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "sekunda:listen"); wifi.setReferenceCounted(false);
    sensors = getSystemService(SensorManager.class); accel = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
    measure = new HandlerThread("measure", android.os.Process.THREAD_PRIORITY_MORE_FAVORABLE); measure.start(); measuring = new Handler(measure.getLooper()); talk = new HandlerThread("talk"); talk.start(); talking = new Handler(talk.getLooper());
    IntentFilter f = new IntentFilter(Intent.ACTION_POWER_CONNECTED); f.addAction(Intent.ACTION_POWER_DISCONNECTED); registerReceiver(power, f);
    Intent b = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED)); setCharging(b != null && b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
    running = true; poll = new Thread(this::pollLoop, "poll"); poll.start();
  }

  @Override public int onStartCommand(Intent i, int flags, int id) { if (i != null && STOP.equals(i.getAction())) { leave(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); return START_NOT_STICKY; } return START_STICKY; }
  @Override public IBinder onBind(Intent i) { return null; }
  @Override public void onDestroy() { stop = true; running = false; quake = null; online = 0; unregisterReceiver(power); sensors.unregisterListener(this); poll.interrupt(); measure.quitSafely(); talk.quitSafely(); wake.release(); wifi.release(); }

  // ---- power: measuring all day would empty the battery, so it measures only on the charger ----
  private final BroadcastReceiver power = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { setCharging(Intent.ACTION_POWER_CONNECTED.equals(i.getAction())); } };
  private void setCharging(boolean on) {
    charging = on; sensors.unregisterListener(this);
    if (on) { wake.acquire(); wifi.acquire(); if (accel != null) measuring.post(() -> { det = fresh(); count = base = still = dirt = 0; lt = 0; java.util.Arrays.fill(moved, true); sensors.registerListener(this, accel, 20000, 0, measuring); }); } else { wake.release(); wifi.release(); }
    refresh();
  }
  private String readAsset(String n) { try (java.io.InputStream s = getAssets().open(n)) { return Detector.read(s); } catch (IOException e) { throw new IllegalStateException(e); } }

  private Detector fresh() { return new Detector(readAsset("model.txt")); }

  // ---- measuring ----
  @Override public void onAccuracyChanged(Sensor s, int a) { }
  @Override public void onSensorChanged(SensorEvent e) {                         // resampled to exactly 50 Hz, as in training
    double t = e.timestamp / 1e9, x = e.values[0] / 9.80665, y = e.values[1] / 9.80665, z = e.values[2] / 9.80665;
    if (lt == 0 || t - lt > 1 || t < lt) { next = t; } else while (next <= t) { double f = t > lt ? (next - lt) / (t - lt) : 1; sample(lx + (x - lx) * f, ly + (y - ly) * f, lz + (z - lz) * f, e.timestamp); next += .02; }
    lt = t; lx = x; ly = y; lz = z;
  }
  private void sample(double x, double y, double z, long stamp) {
    double d = Math.abs(x - sx) + Math.abs(y - sy) + Math.abs(z - sz); sx += (x - sx) * .1; sy += (y - sy) * .1; sz += (z - sz) * .1;
    if (count++ == 0) { sx = x; sy = y; sz = z; d = 0; }
    moved[count % 700] = d > .05;
    if (d > .05) { still = 0; dirt++; } else if (++still == 500) { if (dirt >= 25) { det = fresh(); base = count - 1; } dirt = 0; }      // after big movement the detector would stay deaf for up to a minute; ten still seconds later it starts again
    Detector.Pick p = det.push(x, y, z); double g = det.grow(); if (det.n == 150 || det.n % 500 == 0) refresh();
    if (p != null) {
      int busy = 0, s = p.sample + base; for (int k = s - 550; k < s - 25; k++) if (k < 1 || moved[k % 700]) busy++;                 // a phone in a hand or pocket has no business reporting quakes
      boolean rested = busy < 15; Log.i(TAG, String.format(Locale.US, "shake peak=%.4f quake=%b p=%.2f rested=%b", p.peak, p.quake, 1 / (1 + Math.exp(-p.logit)), rested));
      if (p.quake && rested) { reportedAt = SystemClock.elapsedRealtime(); refresh(); long late = SystemClock.elapsedRealtimeNanos() - stamp; final long at = SystemClock.elapsedRealtime() - (det.n - p.sample) * 20L - (late > 0 && late < 2_000_000_000L ? late / 1_000_000 : 0); post("pick", "peak", p.peak, at); }
    }
    if (g > 0 && SystemClock.elapsedRealtime() - reportedAt < 60000) post("grow", "max", g, 0);
  }
  private void post(String path, String key, double v, long at) {
    talking.post(() -> { for (int i = 0; i < 4 && !stop; i++) try { JSONObject o = me(); if (o == null) return; o.put(key, Math.min(3.9, v)); if (at > 0) { double ago = (SystemClock.elapsedRealtime() - at) / 1000.0; if (ago > 14) return; o.put("ago", ago); }
      Net.call(server(), path, o, 5000); Log.i(TAG, "sent " + path); return; } catch (Net.Refused e) { Log.w(TAG, path + " " + e.getMessage()); return; } catch (IOException | JSONException e) { SystemClock.sleep(400); } });
  }

  // ---- network ----
  private String server() { return pref.getString("server", ""); }
  private JSONObject me() throws JSONException { String id = pref.getString("id", null); return id == null ? null : new JSONObject().put("id", id).put("token", pref.getString("token", "")); }
  private void pollLoop() {
    long v = 0, wait = 1500, noted = 0;
    while (!stop) try {
      JSONObject o = me();
      if (o == null) { JSONObject r = Net.call(server(), "register", new JSONObject().put("kind", pref.getBoolean("school", false) ? "school" : "phone").put("name", pref.getBoolean("school", false) ? pref.getString("city", "") : "").put("lat", Double.parseDouble(pref.getString("lat", "0"))).put("lon", Double.parseDouble(pref.getString("lon", "0"))).put("memo", pref.getString("memo", "")), 8000); pref.edit().putString("id", r.getString("id")).putString("token", r.getString("token")).apply(); Log.i(TAG, "registered"); v = 0; noted = 0; continue; }
      JSONObject s = Net.call(server(), "poll?id=" + o.getString("id") + "&token=" + o.getString("token") + "&v=" + v, null, 30000);
      if (stop) return; v = s.getLong("v"); online = s.optInt("online"); trial = s.optInt("trial"); wait = 1500; if (offline) offline = false; if (!s.isNull("event")) onQuake(s.getJSONObject("event")); refresh();
      // a school phone keeps a signed copy of what it learned, so a server that forgets everything gets it back
      if (pref.getBoolean("school", false) && (noted == 0 || SystemClock.elapsedRealtime() - noted > 1800000)) { noted = SystemClock.elapsedRealtime(); JSONObject n = Net.call(server(), "memo", o, 8000); if (!n.isNull("memo")) { pref.edit().putString("memo", n.getString("memo")).apply(); Log.i(TAG, "memory saved"); } }
    } catch (Net.Refused e) { if (e.code == 401 && !stop) pref.edit().remove("id").remove("token").apply(); pause(e.code == 401 ? 500 : 10000); }
      catch (IOException | JSONException | RuntimeException e) { if (stop) return; offline = true; Log.w(TAG, "offline: " + e); refresh(); pause(wait); wait = Math.min(20000, wait * 2); v = 0; }
  }
  private static void pause(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
  private void leave() { stop = true; String s = server(); try { JSONObject o = me(); pref.edit().remove("id").remove("token").remove("memo").putBoolean("on", false).apply(); if (o != null) new Thread(() -> { try { Net.call(s, "leave", o, 5000); } catch (IOException ignored) { } }).start(); } catch (JSONException ignored) { } }

  // ---- warnings ----
  private void onQuake(JSONObject o) throws JSONException {
    Quake q = new Quake(); q.id = o.getDouble("id"); q.magnitude = o.getDouble("magnitude"); q.km = o.getInt("km"); q.alert = o.getBoolean("alert"); q.drill = o.getBoolean("drill"); double s = o.getDouble("seconds"); q.arrives = SystemClock.elapsedRealtime() + (long) (s * 1000);
    if (s < -30) return; boolean first = quake == null || quake.id != q.id, stronger = !first && q.alert && !quake.alert; quake = q; if (!first && !stronger) return; if (told == q.id && !stronger) return; told = q.id;
    Log.i(TAG, String.format(Locale.US, "warning alert=%b drill=%b seconds=%.1f", q.alert, q.drill, s));
    PendingIntent open = PendingIntent.getActivity(this, 2, new Intent(this, AlertActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    String title = getString(q.alert ? R.string.drop : R.string.weak), info = getString(R.string.info, String.format(Locale.US, "%.1f", q.magnitude), q.km), body = q.drill ? getString(R.string.drill) : q.alert ? info : getString(R.string.weak_t) + ". " + info;
    Notification.Builder b = new Notification.Builder(this, q.alert ? ALERT : WEAK).setSmallIcon(R.drawable.ic_note).setColor(getColor(R.color.signal)).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body + (q.drill ? "\n" + info : ""))).setContentIntent(open).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PUBLIC).setTimeoutAfter(600000);
    if (q.alert) b.setCategory(Notification.CATEGORY_ALARM).setFullScreenIntent(open, true); getSystemService(NotificationManager.class).notify(2, b.build());
    if (q.alert) { if (!wake.isHeld()) wake.acquire(120000); new Thread(this::sound).start(); getSystemService(Vibrator.class).vibrate(VibrationEffect.createWaveform(new long[]{0, 400, 150, 400, 150, 900}, -1), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()); }
  }
  private void sound() {                                                       // two alternating tones on the alarm volume, about 4 seconds
    int r = 22050, n = r * 4; short[] a = new short[n]; for (int i = 0; i < n; i++) { double t = i / (double) r, k = t % .22; a[i] = (short) (26000 * Math.sin(2 * Math.PI * ((int) (t / .22) % 2 == 0 ? 880 : 660) * t) * Math.min(1, Math.min(k, .22 - k) * 90)); }
    try { AudioTrack t = new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(r).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(n * 2).build(); t.write(a, 0, n); t.play(); SystemClock.sleep(4300); t.release(); } catch (RuntimeException e) { Log.w(TAG, "sound: " + e); }
  }

  // ---- status line ----
  private void refresh() {
    boolean r = SystemClock.elapsedRealtime() - reportedAt < 6000; Detector d = det;
    status = offline ? R.string.s_offline : accel == null ? R.string.s_sensor : !charging ? R.string.s_plug : r ? R.string.s_reported : d == null || d.n < 150 || dirt >= 25 ? R.string.s_settling : R.string.s_listening;
    if (status != shown && running) { shown = status; getSystemService(NotificationManager.class).notify(1, note()); }
  }
  private Notification note() { return new Notification.Builder(this, RUN).setSmallIcon(R.drawable.ic_note).setContentTitle("Sekunda").setContentText(getString(status)).setOngoing(true).setContentIntent(PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE)).build(); }
}

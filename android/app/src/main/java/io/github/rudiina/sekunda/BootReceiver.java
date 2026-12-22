package io.github.rudiina.sekunda;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Starts listening again after the phone restarts, if it was listening before. */
public class BootReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent i) { String a = i.getAction(); if ((Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) && ListenService.prefs(c).getBoolean("on", false)) ListenService.start(c); }
}

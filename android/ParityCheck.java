package io.github.rudiina.sekunda;
import java.nio.*; import java.nio.file.*; import java.util.*;
/** Runs the app's detector on the real recordings and prints what it finds. test/android-parity.mjs compares this with the JavaScript one. */
class ParityCheck { public static void main(String[] a) throws Exception { String m = new String(Files.readAllBytes(Paths.get(a[0])));
  for (int f = 1; f < a.length; f++) { FloatBuffer b = ByteBuffer.wrap(Files.readAllBytes(Paths.get(a[f]))).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer(); Detector d = new Detector(m);
    while (b.remaining() >= 3) { Detector.Pick p = d.push(b.get(), b.get(), b.get()); if (p != null) System.out.printf(Locale.US, "%d pick %d %.6f %.5f %b%n", f, p.sample, p.peak, p.logit, p.quake); double g = d.grow(); if (g > 0) System.out.printf(Locale.US, "%d grow %d %.6f%n", f, d.n, g); } } } }

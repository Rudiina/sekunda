package io.github.rudiina.sekunda;

import java.util.Scanner;

/** Same maths as engine/detector.js, checked sample by sample in CI (android/ParityCheck.java). Plain Java, no Android. */
final class Detector {
  static final class Pick { int sample; double peak, logit; boolean quake; }

  private static final double B0, B1, B2, A1, A2;
  static { double w = Math.tan(Math.PI * .5 / 50), n = 1 / (1 + Math.sqrt(2) * w + w * w); B0 = n; B1 = -2 * n; B2 = n; A1 = 2 * (w * w - 1) * n; A2 = (1 - Math.sqrt(2) * w + w * w) * n; }

  private static final class Layer { double[][][] w; double[] b; int stride, pad; }
  private final Layer[] layers; private final double[] outW; private final double outB, threshold;
  private final double[][] z = new double[3][2], buf = new double[3][128];
  private double sta = 0, lta = 1e-6; private double[] first; private int on = -1, quiet = 0;
  private boolean tracking; private int from, at; private double max, sent;
  int n = 0;

  Detector(String model) {
    String[] t = model.trim().split("\\s+"); int[] p = {0};
    threshold = num(t, p); layers = new Layer[(int) num(t, p)];
    for (int l = 0; l < layers.length; l++) {
      Layer y = layers[l] = new Layer(); int o = (int) num(t, p), c = (int) num(t, p), k = (int) num(t, p); y.stride = (int) num(t, p); y.pad = (int) num(t, p);
      y.w = new double[o][c][k]; for (double[][] a : y.w) for (double[] b : a) for (int i = 0; i < k; i++) b[i] = num(t, p);
      y.b = new double[o]; for (int i = 0; i < o; i++) y.b[i] = num(t, p);
    }
    outW = new double[(int) num(t, p)]; for (int i = 0; i < outW.length; i++) outW[i] = num(t, p); outB = num(t, p);
  }
  private static double num(String[] t, int[] p) { return Double.parseDouble(t[p[0]++]); }

  double infer(double[][] h) {
    for (Layer y : layers) {
      int len = h[0].length, k = y.w[0][0].length, m = (len + 2 * y.pad - k) / y.stride + 1; double[][] out = new double[y.w.length][m];
      for (int o = 0; o < out.length; o++) for (int i = 0; i < m; i++) {
        double s = y.b[o]; int a = i * y.stride - y.pad;
        for (int c = 0; c < h.length; c++) for (int q = Math.max(0, -a), e = Math.min(k, len - a); q < e; q++) s += y.w[o][c][q] * h[c][a + q];
        out[o][i] = s > 0 ? s : 0;
      }
      h = out;
    }
    double r = outB; for (int c = 0; c < h.length; c++) { double s = 0, mx = Double.NEGATIVE_INFINITY; for (double v : h[c]) { s += v; mx = Math.max(mx, v); } r += outW[c] * s / h[c].length + outW[h.length + c] * mx; }
    return r;
  }

  /** One 50 Hz sample in g. Returns a pick when a shake has been judged, otherwise null. */
  Pick push(double ax, double ay, double az) {
    double[] a = {ax, ay, az}; if (first == null) first = a; double e = 0;
    for (int c = 0; c < 3; c++) {
      double x = a[c] - first[c], y = B0 * x + z[c][0]; z[c][0] = B1 * x - A1 * y + z[c][1]; z[c][1] = B2 * x - A2 * y;
      System.arraycopy(buf[c], 1, buf[c], 0, 127); buf[c][127] = y; e += y * y;
    }
    n++; sta += (e - sta) / 10; if (on < 0) lta += (e - lta) / Math.min(500, n);
    if (tracking) { max = Math.max(max, Math.sqrt(e)); if (n - from > 2000) tracking = false; }
    if (n < 150) return null;
    if (on < 0) { if (quiet > 0) { quiet--; return null; } if (sta > 2.5 * lta && Math.sqrt(sta) > .004) on = n; return null; }
    if (n - on < 50) return null;
    Pick p = new Pick(); p.sample = on; on = -1; quiet = 100; lta = Math.max(lta, sta / 4);
    double pk = 0; for (double[] b : buf) for (double v : b) pk = Math.max(pk, Math.abs(v)); if (pk == 0) pk = 1e-9;
    double[][] x = new double[3][128]; for (int c = 0; c < 3; c++) for (int i = 0; i < 128; i++) x[c][i] = buf[c][i] / pk;
    p.peak = pk; p.logit = infer(x); p.quake = p.logit > threshold;
    if (p.quake && !tracking) { tracking = true; from = at = n; max = sent = pk; }
    return p;
  }

  /** After a quake report: the strongest shaking so far, whenever it has clearly grown. 0 means nothing new. */
  double grow() { if (!tracking || max < sent * 1.4 || n - at < 25) return 0; sent = max; at = n; return max; }

  static String read(java.io.InputStream s) { try (Scanner c = new Scanner(s, "UTF-8").useDelimiter("\\A")) { return c.hasNext() ? c.next() : ""; } }
}

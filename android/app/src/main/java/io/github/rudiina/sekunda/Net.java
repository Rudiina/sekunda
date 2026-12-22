package io.github.rudiina.sekunda;

import org.json.JSONObject;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Tiny client for the Sekunda server. */
final class Net {
  static final class Refused extends IOException { final int code; Refused(int c) { super("HTTP " + c); code = c; } }
  static JSONObject call(String server, String path, JSONObject body, int waitMs) throws IOException {
    HttpURLConnection c = (HttpURLConnection) new URL(server + "/v1/" + path).openConnection();
    try {
      c.setConnectTimeout(8000); c.setReadTimeout(waitMs); c.setUseCaches(false);
      if (body != null) { c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json"); try (OutputStream o = c.getOutputStream()) { o.write(body.toString().getBytes(StandardCharsets.UTF_8)); } }
      int code = c.getResponseCode(); if (code != 200) throw new Refused(code);
      try (InputStream in = c.getInputStream()) { return new JSONObject(Detector.read(in)); } catch (org.json.JSONException e) { throw new IOException(e); }
    } finally { c.disconnect(); }
  }
  /** https only, except in test builds. Returns null when the address is not usable. */
  static String clean(String s) {
    s = s.trim().replaceAll("/+$", ""); if (!s.contains("://")) s = "https://" + s;
    try { URL u = new URL(s); boolean ok = u.getProtocol().equals("https") || BuildConfig.DEBUG && u.getProtocol().equals("http"); return ok && !u.getHost().isEmpty() && u.getUserInfo() == null ? u.getProtocol() + "://" + u.getAuthority() : null; } catch (IOException e) { return null; }
  }
}

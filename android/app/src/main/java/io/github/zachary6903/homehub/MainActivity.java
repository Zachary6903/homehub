package io.github.zachary6903.homehub;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * HomeHub for Android: opens the HomeHub that runs in your home (the Windows or Linux app with network sharing on,
 * or a HomeHub server) in a full-screen view. It finds HomeHub on the Wi-Fi by itself, or you can type the address.
 * Nothing goes through the internet: the phone talks to HomeHub directly over the home network.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "homehub";
    private static final String KEY_URL = "hubUrl";
    private static final String KEY_SCREEN_ON = "keepScreenOn";
    private static final int[] PORTS = {8088, 18088, 28088, 38088, 3000};
    private static final int FILE_REQUEST = 41;
    private static final int ACCENT = Color.rgb(0x63, 0x66, 0xF1);

    private SharedPreferences prefs;
    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private final Handler main = new Handler(Looper.getMainLooper());
    private ExecutorService scanPool;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(0xF4, 0xF4, 0xF7));
        // Keep content clear of the status and navigation bars (Android 15 always draws edge to edge).
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        setContentView(root);
        applyKeepScreenOn();

        String url = prefs.getString(KEY_URL, null);
        if (url == null) showSetup(null);
        else openHub(url);
    }

    // ---------------------------------------------------------------- HomeHub view

    private void openHub(String url) {
        stopScan();
        root.removeAllViews();
        if (web == null) web = makeWebView();
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(url + "/");
    }

    private WebView makeWebView() {
        WebView w = new WebView(this);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // timer alarm sound
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        String version;
        try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { version = "?"; }
        s.setUserAgentString(s.getUserAgentString() + " HomeHubAndroid/" + version);
        CookieManager.getInstance().setAcceptCookie(true);

        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (isHub(u)) return false;
                // Anything outside HomeHub (help links, calendar sign-in pages) opens in the phone's browser.
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showUnreachable();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                CookieManager.getInstance().flush(); // keep the sign-in if the app is closed
            }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                // Photo uploads and recipe/ICS imports.
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent i = params.createIntent();
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(Intent.createChooser(i, "Choose files"), FILE_REQUEST);
                    return true;
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
            }
        });
        return w;
    }

    private boolean isHub(Uri u) {
        String hub = prefs.getString(KEY_URL, null);
        if (hub == null || u == null) return false;
        Uri h = Uri.parse(hub);
        return u.getScheme() != null && u.getScheme().equals(h.getScheme())
                && u.getHost() != null && u.getHost().equalsIgnoreCase(h.getHost())
                && portOf(u) == portOf(h);
    }

    private static int portOf(Uri u) {
        if (u.getPort() != -1) return u.getPort();
        return "https".equals(u.getScheme()) ? 443 : 80;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_REQUEST && fileCallback != null) {
            Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            if (result == null && data != null && data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                result = new Uri[n];
                for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void showUnreachable() {
        String hub = prefs.getString(KEY_URL, "");
        LinearLayout box = card();
        box.addView(title("Can't reach HomeHub"));
        box.addView(body("HomeHub at " + hub + " isn't answering.\n\nCheck that this phone is on your home Wi-Fi, and that the "
                + "computer running HomeHub is on with \"Let other devices on this network connect\" turned on."));
        Button retry = primary("Try again");
        retry.setOnClickListener(v -> openHub(hub));
        box.addView(retry);
        Button change = secondary("Choose a different HomeHub");
        change.setOnClickListener(v -> showSetup(hub));
        box.addView(change);
        showCard(box);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.getParent() != null && web.canGoBack()) { web.goBack(); return; }
        if (web != null && web.getParent() != null) { showMenu(); return; }
        super.onBackPressed();
    }

    /** Back on HomeHub's first page: app settings. */
    private void showMenu() {
        boolean on = prefs.getBoolean(KEY_SCREEN_ON, false);
        String[] items = {
                on ? "Let the screen turn off" : "Keep the screen on (wall tablet)",
                "Choose a different HomeHub",
                "Close HomeHub",
        };
        new AlertDialog.Builder(this)
                .setTitle("HomeHub")
                .setItems(items, (d, which) -> {
                    if (which == 0) { prefs.edit().putBoolean(KEY_SCREEN_ON, !on).apply(); applyKeepScreenOn(); }
                    else if (which == 1) showSetup(prefs.getString(KEY_URL, null));
                    else finish();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void applyKeepScreenOn() {
        if (prefs.getBoolean(KEY_SCREEN_ON, false)) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    // ---------------------------------------------------------------- Finding HomeHub

    private void showSetup(String current) {
        LinearLayout box = card();
        box.addView(title("Connect to HomeHub"));
        box.addView(body("HomeHub runs on a computer or server in your home. This phone needs to be on the same Wi-Fi.\n\n"
                + "On the Windows or Linux app, turn on \"Let other devices on this network connect\" in the HomeHub menu."));

        LinearLayout results = new LinearLayout(this);
        results.setOrientation(LinearLayout.VERTICAL);
        TextView status = body("Looking for HomeHub on your Wi-Fi…");
        ProgressBar spinner = new ProgressBar(this);
        box.addView(spinner);
        box.addView(status);
        box.addView(results);

        TextView manualLabel = body("Or type its address:");
        manualLabel.setPadding(0, dp(18), 0, dp(4));
        box.addView(manualLabel);
        EditText address = new EditText(this);
        address.setHint("192.168.1.20:8088");
        address.setSingleLine(true);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        if (current != null) address.setText(current.replaceFirst("^http://", ""));
        box.addView(address);
        TextView manualError = body("");
        manualError.setTextColor(Color.rgb(0xDC, 0x26, 0x26));
        manualError.setVisibility(View.GONE);
        box.addView(manualError);
        Button connect = primary("Connect");
        box.addView(connect);
        Runnable doConnect = () -> {
            String url = normalise(address.getText().toString());
            if (url == null) { manualError.setText("That doesn't look like an address."); manualError.setVisibility(View.VISIBLE); return; }
            connect.setEnabled(false);
            manualError.setVisibility(View.GONE);
            runAsync(() -> {
                String version = probe(url, 4000);
                main.post(() -> {
                    connect.setEnabled(true);
                    if (version != null) choose(url);
                    else { manualError.setText("No HomeHub answered at " + url + "."); manualError.setVisibility(View.VISIBLE); }
                });
            });
        };
        connect.setOnClickListener(v -> doConnect.run());
        address.setOnEditorActionListener((v, actionId, e) -> { doConnect.run(); return true; });

        Button rescan = secondary("Search again");
        box.addView(rescan);
        rescan.setOnClickListener(v -> scan(spinner, status, results));
        showCard(box);
        scan(spinner, status, results);
    }

    private void choose(String url) {
        prefs.edit().putString(KEY_URL, url).apply();
        openHub(url);
    }

    private void scan(ProgressBar spinner, TextView status, LinearLayout results) {
        stopScan();
        results.removeAllViews();
        spinner.setVisibility(View.VISIBLE);
        status.setText("Looking for HomeHub on your Wi-Fi…");
        List<String> hosts = candidateHosts();
        if (hosts.isEmpty()) {
            spinner.setVisibility(View.GONE);
            status.setText("This phone isn't connected to a Wi-Fi network. Connect to your home Wi-Fi, then tap Search again.");
            return;
        }
        ExecutorService pool = Executors.newFixedThreadPool(48);
        scanPool = pool;
        Set<String> found = Collections.synchronizedSet(new LinkedHashSet<>());
        for (String host : hosts) {
            for (int port : PORTS) {
                pool.execute(() -> {
                    String url = "http://" + host + ":" + port;
                    String version = probe(url, 700);
                    if (version != null && found.add(url) && scanPool == pool) {
                        main.post(() -> {
                            if (scanPool != pool) return;
                            Button b = secondary("HomeHub at " + host + ":" + port + "   (version " + version + ")");
                            b.setOnClickListener(v -> choose(url));
                            results.addView(b);
                        });
                    }
                });
            }
        }
        pool.shutdown();
        runAsync(() -> {
            try { pool.awaitTermination(60, TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            main.post(() -> {
                if (scanPool != pool) return;
                spinner.setVisibility(View.GONE);
                status.setText(found.isEmpty()
                        ? "No HomeHub found on this Wi-Fi. Check that it's running with network sharing on, or type its address below."
                        : "Tap your HomeHub:");
                if (found.size() == 1 && prefs.getString(KEY_URL, null) == null) choose(found.iterator().next());
            });
        });
    }

    private void stopScan() {
        if (scanPool != null) scanPool.shutdownNow();
        scanPool = null;
    }

    /** Addresses on this phone's local network (up to 254 neighbours on each IPv4 network it is connected to). */
    private List<String> candidateHosts() {
        List<String> out = new ArrayList<>();
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            for (Network n : cm.getAllNetworks()) {
                LinkProperties lp = cm.getLinkProperties(n);
                if (lp == null) continue;
                for (LinkAddress la : lp.getLinkAddresses()) {
                    InetAddress a = la.getAddress();
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress() || !a.isSiteLocalAddress()) continue;
                    byte[] b = a.getAddress();
                    String prefix = (b[0] & 255) + "." + (b[1] & 255) + "." + (b[2] & 255) + ".";
                    for (int i = 1; i < 255; i++) {
                        String h = prefix + i;
                        if (i != (b[3] & 255) && !out.contains(h)) out.add(h);
                    }
                }
            }
        } catch (RuntimeException ignored) { }
        return out;
    }

    /** Returns HomeHub's version if a HomeHub answers at this address, otherwise null. */
    private static String probe(String base, int timeoutMs) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/health").openConnection();
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs * 2);
            c.setInstanceFollowRedirects(false);
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[1024];
                int n;
                while ((n = in.read(chunk)) > 0 && buf.size() < 4096) buf.write(chunk, 0, n);
                org.json.JSONObject j = new org.json.JSONObject(buf.toString("UTF-8"));
                if (!j.optBoolean("ok") || !j.has("version")) return null;
                return j.getString("version");
            }
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** "192.168.1.20:8088" or "http://homehub.local:8088/" → "http://192.168.1.20:8088". */
    static String normalise(String input) {
        String s = input.trim();
        if (s.isEmpty()) return null;
        if (!s.matches("(?i)^https?://.*")) s = "http://" + s;
        Uri u = Uri.parse(s);
        if (u.getHost() == null || u.getHost().isEmpty()) return null;
        String port = u.getPort() != -1 ? ":" + u.getPort() : (u.getScheme().equalsIgnoreCase("http") ? ":8088" : "");
        return u.getScheme().toLowerCase() + "://" + u.getHost() + port;
    }

    private void runAsync(Runnable r) { new Thread(r, "homehub-bg").start(); }

    @Override
    protected void onDestroy() {
        stopScan();
        super.onDestroy();
    }

    // ---------------------------------------------------------------- Small UI helpers (no extra libraries)

    private int dp(int v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }

    private LinearLayout card() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(24), dp(28), dp(24), dp(28));
        return box;
    }

    private void showCard(LinearLayout box) {
        root.removeAllViews();
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout center = new LinearLayout(this);
        center.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(Math.min(dp(520), getResources().getDisplayMetrics().widthPixels), ViewGroup.LayoutParams.WRAP_CONTENT);
        center.addView(box, lp);
        scroll.addView(center);
        root.addView(scroll);
    }

    private TextView title(String t) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(24);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setTextColor(Color.rgb(0x1F, 0x20, 0x2A));
        v.setPadding(0, 0, 0, dp(10));
        return v;
    }

    private TextView body(String t) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(16);
        v.setTextColor(Color.rgb(0x52, 0x55, 0x66));
        v.setPadding(0, dp(4), 0, dp(4));
        return v;
    }

    private Button primary(String t) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.getBackground().setTint(ACCENT);
        b.setMinHeight(dp(48));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        b.setLayoutParams(lp);
        return b;
    }

    private Button secondary(String t) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setMinHeight(dp(48));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(8);
        b.setLayoutParams(lp);
        return b;
    }
}

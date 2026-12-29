package com.rockfort.hms;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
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
import android.widget.TextView;

/**
 * Shows the hotel web app. The app never holds the database password: it talks to the web server,
 * and only the server talks to Neon.
 */
public class MainActivity extends Activity {
    private static final String KEY_URL = "server_url";

    private SharedPreferences prefs;
    private FrameLayout root;
    private WebView web;
    private ProgressBar progress;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("app", MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        // Keep the page clear of the status bar, navigation bar and keyboard.
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                        | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            root.setFitsSystemWindows(true);
        }
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        setContentView(root);

        String url = prefs.getString(KEY_URL, "");
        if (url.isEmpty()) showSetup(null);
        else showApp(url);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void showSetup(String message) {
        destroyWeb();
        root.removeAllViews();
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(dp(28), dp(28), dp(28), dp(28));

        TextView title = new TextView(this);
        title.setText("Rockfort HMS");
        title.setTextSize(26);
        box.addView(title);

        TextView help = new TextView(this);
        help.setText(message != null ? message : "Enter the web address of your hotel system.");
        help.setPadding(0, dp(10), 0, dp(18));
        box.addView(help);

        EditText input = new EditText(this);
        input.setHint("https://your-hotel.onrender.com");
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(prefs.getString(KEY_URL, ""));
        box.addView(input);

        Button save = new Button(this);
        save.setText("Connect");
        save.setOnClickListener(v -> {
            String url = normalise(input.getText().toString());
            if (url == null) {
                input.setError("Enter an https:// address");
                return;
            }
            prefs.edit().putString(KEY_URL, url).apply();
            showApp(url);
        });
        box.addView(save);
        root.addView(box, new FrameLayout.LayoutParams(-1, -1));
    }

    /** Returns "scheme://host[:port]", or null. Plain http is allowed only on the local network. */
    private static String normalise(String raw) {
        String text = raw.trim();
        if (text.isEmpty()) return null;
        if (!text.contains("://")) text = "https://" + text;
        Uri uri = Uri.parse(text);
        String host = uri.getHost();
        // A real address is a dotted name or IP, so a half-typed one is refused.
        if (host == null || !host.matches("[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+")) return null;
        String scheme = String.valueOf(uri.getScheme()).toLowerCase();
        boolean local = host.matches("(10|127)(\\.\\d{1,3}){3}|192\\.168(\\.\\d{1,3}){2}|172\\.(1[6-9]|2\\d|3[01])(\\.\\d{1,3}){2}");
        if (!scheme.equals("https") && !(scheme.equals("http") && local)) return null;
        return scheme + "://" + uri.getEncodedAuthority();
    }

    private void showApp(String url) {
        destroyWeb();
        root.removeAllViews();
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // The web app reads this marker to show staff only their own pages.
        s.setUserAgentString(s.getUserAgentString() + " RockfortApp/1.0");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int p) {
                if (progress != null) progress.setVisibility(p < 100 ? View.VISIBLE : View.GONE);
            }
        });
        String host = Uri.parse(url).getEncodedAuthority();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (host.equalsIgnoreCase(target.getEncodedAuthority())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, target));
                } catch (Exception ignored) {
                    // No app can open this link.
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError(url);
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        progress = new ProgressBar(this);
        root.addView(progress, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        web.loadUrl(url);
    }

    private void showError(String url) {
        root.post(() -> {
            showSetup("Could not reach " + url + ". Check the internet connection and the address, then press Connect.");
        });
    }

    private void destroyWeb() {
        progress = null;
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        if (web == null) {
            super.onBackPressed();
            return;
        }
        new AlertDialog.Builder(this)
                .setMessage("Close the app?")
                .setPositiveButton("Close", (d, w) -> finish())
                .setNegativeButton("Stay", null)
                .setNeutralButton("Change server", (d, w) -> showSetup(null))
                .show();
    }
}

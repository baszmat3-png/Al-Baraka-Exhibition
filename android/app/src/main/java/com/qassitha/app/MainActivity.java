package com.qassitha.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.CookieManager;
import com.google.firebase.messaging.FirebaseMessaging;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.content.res.ColorStateList;
import android.view.Gravity;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.os.Handler;
import android.os.Looper;
import java.net.HttpURLConnection;
import java.net.URL;
import android.webkit.JavascriptInterface;
import android.os.CancellationSignal;

import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import org.json.JSONObject;

public class MainActivity extends Activity {

    private static final int FILE_REQUEST = 1001;
    private static final int LOCATION_REQUEST = 1002;
    private static final int NOTIF_REQUEST = 1003;
    private volatile String pushToken = null;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String appHost;
    // واجهة البداية: تظهر حتى يستيقظ السيرفر وتكتمل الصفحة الأولى (بدل صفحة Render أثناء الخمول)
    private View splash;
    private TextView splashStatus;
    private volatile boolean serverReady = false;
    private boolean splashHidden = false;
    private final Handler ui = new Handler(Looper.getMainLooper());

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        appHost = Uri.parse(BuildConfig.APP_URL).getHost();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0B1F3A")); // بلون واجهة البداية حتى تختفي
        // Android 15: التطبيق يُرسم خلف أشرطة النظام، نضيف هوامش بقدرها
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int top, bottom, left, right;
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                top = i.top; bottom = i.bottom; left = i.left; right = i.right;
            } else {
                top = insets.getSystemWindowInsetTop(); bottom = insets.getSystemWindowInsetBottom();
                left = insets.getSystemWindowInsetLeft(); right = insets.getSystemWindowInsetRight();
            }
            v.setPadding(left, top, right, bottom);
            return insets;
        });

        web = new WebView(this);
        web.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(web);
        splash = buildSplash();
        root.addView(splash);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setGeolocationEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " QassithaApp/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);
        // جسر تسجيل الدخول عبر Google (Google يمنع تسجيل الدخول من داخل WebView)
        web.addJavascriptInterface(new GoogleBridge(), "AndroidApp");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    view.loadUrl("file:///android_asset/offline.html");
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && !url.startsWith("about:")) hideSplash();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // تحديد موقع السيارة عند عرضها للبيع: نطلب إذن الموقع من النظام ثم نسمح للصفحة
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (!origin.startsWith(BuildConfig.APP_URL)) { callback.invoke(origin, false, false); return; }
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                    callback.invoke(origin, true, false);
                } else {
                    geoCallback = callback; geoOrigin = origin;
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, LOCATION_REQUEST);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        String openPath = getIntent() != null ? getIntent().getStringExtra("path") : null;
        if (savedInstanceState != null && openPath == null) {
            web.restoreState(savedInstanceState);
            hideSplash();
        } else {
            final String target = BuildConfig.APP_URL + (openPath != null && openPath.startsWith("#/") ? "/" + openPath : BuildConfig.START_PATH);
            wakeServerThenLoad(target);
        }
        setupPush();
    }

    /** إشعارات Firebase: إذن الإشعارات (Android 13+) ثم جلب الرمز وتسليمه للصفحة لتربطه بالحساب */
    private void setupPush() {
        if (!"customer".equals(BuildConfig.FLAVOR)) return;
        try {
            PushService.ensureChannel(this);
            if (android.os.Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIF_REQUEST);
            }
            pushToken = getSharedPreferences("push", MODE_PRIVATE).getString("token", null);
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null) {
                    pushToken = task.getResult();
                    getSharedPreferences("push", MODE_PRIVATE).edit().putString("token", pushToken).apply();
                    runOnUiThread(() -> web.evaluateJavascript("window.onPushToken && window.onPushToken()", null));
                }
            });
        } catch (Exception ignored) { /* Firebase غير مهيأ */ }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String path = intent != null ? intent.getStringExtra("path") : null;
        if (path != null && path.startsWith("#/") && web != null) web.loadUrl(BuildConfig.APP_URL + "/" + path);
    }

    /** يُستدعى من صفحة الويب: window.AndroidApp.googleSignIn() */
    private class GoogleBridge {
        @JavascriptInterface
        public boolean isGoogleAvailable() {
            return BuildConfig.GOOGLE_WEB_CLIENT_ID != null && !BuildConfig.GOOGLE_WEB_CLIENT_ID.isEmpty();
        }

        @JavascriptInterface
        public String pushToken() {
            return pushToken == null ? "" : pushToken;
        }

        @JavascriptInterface
        public void googleSignIn() {
            runOnUiThread(MainActivity.this::startGoogleSignIn);
        }
    }

    private void startGoogleSignIn() {
        if (BuildConfig.GOOGLE_WEB_CLIENT_ID.isEmpty()) {
            sendToWeb("onGoogleError", "تسجيل الدخول عبر Google غير مفعّل");
            return;
        }
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(BuildConfig.GOOGLE_WEB_CLIENT_ID).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        CredentialManager cm = CredentialManager.Companion.create(this);
        cm.getCredentialAsync(this, request, new CancellationSignal(), this::runOnUiThread,
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential c = response.getCredential();
                    if (c instanceof CustomCredential
                            && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                        try {
                            GoogleIdTokenCredential g = GoogleIdTokenCredential.Companion.createFrom(c.getData());
                            sendToWeb("onGoogleCredential", g.getIdToken());
                        } catch (Exception e) {
                            sendToWeb("onGoogleError", "تعذّر قراءة حساب Google");
                        }
                    } else {
                        sendToWeb("onGoogleError", "نوع حساب غير مدعوم");
                    }
                }

                @Override
                public void onError(GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) {
                        sendToWeb("onGoogleError", "");
                    } else {
                        sendToWeb("onGoogleError", "تعذّر تسجيل الدخول عبر Google");
                    }
                }
            });
    }

    /** نوقظ السيرفر بطلب خفيف (/health) ونبقي واجهة البداية ظاهرة حتى يرد بـ JSON، ثم نفتح الصفحة */
    private void wakeServerThenLoad(final String target) {
        ui.postDelayed(() -> { if (!serverReady && splashStatus != null) splashStatus.setText("جارٍ تشغيل الخادم… قد يستغرق ذلك دقيقة"); }, 4000);
        new Thread(() -> {
            long until = System.currentTimeMillis() + 120000;
            while (System.currentTimeMillis() < until) {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(BuildConfig.APP_URL + "/health").openConnection();
                    c.setConnectTimeout(8000); c.setReadTimeout(15000);
                    c.setRequestProperty("Accept", "application/json");
                    String ct = c.getContentType();
                    if (c.getResponseCode() == 200 && ct != null && ct.contains("json")) { serverReady = true; break; }
                } catch (Exception ignored) {
                } finally { if (c != null) c.disconnect(); }
                try { Thread.sleep(1500); } catch (InterruptedException e) { break; }
            }
            ui.post(() -> web.loadUrl(target));
        }).start();
    }

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private View buildSplash() {
        FrameLayout box = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.parseColor("#0B1F3A"), Color.parseColor("#13315C"), Color.parseColor("#0A1A33")});
        box.setBackground(bg);
        box.setClickable(true);
        box.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        cp.bottomMargin = dp(40);
        box.addView(col, cp);

        // الشعار داخل دائرة بيضاء بإطار ذهبي
        FrameLayout ring = new FrameLayout(this);
        GradientDrawable ringBg = new GradientDrawable();
        ringBg.setShape(GradientDrawable.OVAL);
        ringBg.setColor(Color.parseColor("#1A3A66"));
        ringBg.setStroke(dp(3), Color.parseColor("#C9A86A"));
        ring.setBackground(ringBg);
        col.addView(ring, new LinearLayout.LayoutParams(dp(220), dp(220)));
        FrameLayout disc = new FrameLayout(this);
        GradientDrawable discBg = new GradientDrawable();
        discBg.setShape(GradientDrawable.OVAL);
        discBg.setColor(Color.parseColor("#F7F5EE"));
        discBg.setStroke(dp(2), Color.parseColor("#E7D7B0"));
        disc.setBackground(discBg);
        ring.addView(disc, new FrameLayout.LayoutParams(dp(190), dp(190), Gravity.CENTER));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.splash_logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        disc.addView(logo, new FrameLayout.LayoutParams(dp(150), dp(150), Gravity.CENTER));
        ObjectAnimator pulse = ObjectAnimator.ofFloat(ring, "alpha", 1f, 0.82f);
        pulse.setDuration(1100); pulse.setRepeatMode(ValueAnimator.REVERSE); pulse.setRepeatCount(ValueAnimator.INFINITE); pulse.start();

        TextView name = new TextView(this);
        name.setText(getString(R.string.app_name));
        name.setTextColor(Color.parseColor("#E3C27A"));
        name.setTextSize(36);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams np = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        np.topMargin = dp(34);
        col.addView(name, np);

        TextView hello = new TextView(this);
        hello.setText("أهلاً بك في " + getString(R.string.app_name));
        hello.setTextColor(Color.parseColor("#CBD5E1"));
        hello.setTextSize(19);
        hello.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hp.topMargin = dp(14);
        col.addView(hello, hp);

        // شريط تحميل ذهبي وحالة في الأسفل
        LinearLayout bottom = new LinearLayout(this);
        bottom.setOrientation(LinearLayout.VERTICAL);
        bottom.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        bp.bottomMargin = dp(70);
        box.addView(bottom, bp);
        ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setIndeterminate(true);
        bar.setIndeterminateTintList(ColorStateList.valueOf(Color.parseColor("#C9A86A")));
        bar.setProgressBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#2A4670")));
        bottom.addView(bar, new LinearLayout.LayoutParams(dp(180), dp(6)));
        splashStatus = new TextView(this);
        splashStatus.setText("جارٍ التحميل…");
        splashStatus.setTextColor(Color.parseColor("#94A3B8"));
        splashStatus.setTextSize(13);
        splashStatus.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sp.topMargin = dp(12);
        bottom.addView(splashStatus, sp);
        return box;
    }

    private void hideSplash() {
        if (splashHidden || splash == null) return;
        splashHidden = true;
        splash.animate().alpha(0f).setDuration(350).withEndAction(() -> {
            splash.setVisibility(View.GONE);
            View root = (View) splash.getParent();
            if (root != null) root.setBackgroundColor(Color.parseColor("#F3F4F6"));
        }).start();
    }

    private void sendToWeb(String fn, String value) {
        String arg = JSONObject.quote(value == null ? "" : value);
        web.evaluateJavascript("window." + fn + " && window." + fn + "(" + arg + ")", null);
    }

    /** روابط التطبيق تبقى داخله، أي رابط خارجي (واتساب، إعلان، اتصال) يُفتح بالتطبيق المناسب */
    private boolean handleUrl(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme();
        if (scheme.equals("file") && uri.toString().startsWith("file:///android_asset/")) {
            return false;
        }
        if (scheme.equals("retry")) {
            web.loadUrl(BuildConfig.APP_URL + BuildConfig.START_PATH);
            return true;
        }
        if (scheme.equals("https") && appHost != null && appHost.equals(uri.getHost())) {
            return false;
        }
        try {
            Intent i = new Intent(scheme.equals("tel") ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, uri);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException ignored) {
            // لا يوجد تطبيق يفتح الرابط
        }
        return true;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == LOCATION_REQUEST && geoCallback != null) {
            boolean ok = false;
            for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) ok = true;
            geoCallback.invoke(geoOrigin, ok, false);
            geoCallback = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
        }
        super.onDestroy();
    }
}

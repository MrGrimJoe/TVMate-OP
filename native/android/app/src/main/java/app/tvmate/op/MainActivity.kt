package app.tvmate.op

import android.app.UiModeManager
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.*
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

private const val ORIGIN = "https://appassets.androidplatform.net"
private const val MAX_BODY = 80 * 1024 * 1024

fun setImmersive(window: android.view.Window, on: Boolean) {
    val bars = androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
    val types = androidx.core.view.WindowInsetsCompat.Type.systemBars()
    // Lets full screen video reach into the notch area instead of leaving a black strip.
    if (android.os.Build.VERSION.SDK_INT >= 28) {
        window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = if (on) android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                else android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
        }
    }
    bars.systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (on) bars.hide(types) else bars.show(types)
}

fun enterPip(activity: android.app.Activity) {
    if (android.os.Build.VERSION.SDK_INT < 26) return
    runCatching {
        activity.enterPictureInPictureMode(
            android.app.PictureInPictureParams.Builder().setAspectRatio(android.util.Rational(16, 9)).build()
        )
    }
}

/** Phones and tablets with picture-in-picture; on a TV, Home should simply leave. */
fun canPip(activity: android.app.Activity): Boolean {
    val mode = (activity.getSystemService(android.content.Context.UI_MODE_SERVICE) as UiModeManager).currentModeType
    return android.os.Build.VERSION.SDK_INT >= 26 && mode != Configuration.UI_MODE_TYPE_TELEVISION &&
        activity.packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE)
}

class MainActivity : ComponentActivity() {
    /** True while the web player is open (it asks for full screen then). */
    private var webPlayerOpen = false
    private lateinit var web: WebView
    private val io = Executors.newFixedThreadPool(8)
    private var reply: JavaScriptReplyProxy? = null
    private var playId: Int? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var authId: Int? = null

    private val deviceAuth = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val id = authId ?: return@registerForActivityResult
        authId = null
        respond(id, true, JSONObject().put("ok", result.resultCode == RESULT_OK))
    }

    private fun keyguard() = getSystemService(KEYGUARD_SERVICE) as android.app.KeyguardManager

    private val player = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val id = playId ?: return@registerForActivityResult
        playId = null
        val error = result.data?.getStringExtra("error")
        val data = JSONObject().put("zap", result.data?.getStringExtra("zap"))
        result.data?.let { intent ->
            if (intent.hasExtra("positionSeconds")) data.put("positionSeconds", intent.getDoubleExtra("positionSeconds", 0.0))
            if (intent.hasExtra("durationSeconds")) data.put("durationSeconds", intent.getDoubleExtra("durationSeconds", 0.0))
        }
        respond(id, error == null, data, error)
    }
    private var cameraRequest: PermissionRequest? = null
    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        cameraRequest?.let { if (granted) it.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else it.deny() }
        cameraRequest = null
    }
    private val picker = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileCallback?.onReceiveValue(uri?.let { arrayOf(it) } ?: emptyArray())
        fileCallback = null
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        web = WebView(this)
        val root = FrameLayout(this).apply { addView(web) }
        setContentView(root)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            allowFileAccess = false
        }
        // Serving the bundle over https gives a secure context (crypto, IndexedDB, DRM).
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/") { path ->
                val name = path.ifEmpty { "index.html" }
                val file = runCatching { this.assets.open("www/$name") }.getOrNull()
                val served = if (file != null) name else "index.html"
                val mime = when (served.substringAfterLast('.')) {
                    "js", "mjs" -> "text/javascript"
                    "css" -> "text/css"
                    "html" -> "text/html"
                    "json", "webmanifest" -> "application/json"
                    "svg" -> "image/svg+xml"
                    "png" -> "image/png"
                    "jpg" -> "image/jpeg"
                    else -> "application/octet-stream"
                }
                WebResourceResponse(mime, null, file ?: this.assets.open("www/index.html"))
            }.build()
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                assets.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame || request.url.toString().startsWith(ORIGIN)) return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // Recover from a WebView renderer crash (common on low-memory TV boxes) instead of killing the app.
                runOnUiThread { recreate() }
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            private var custom: View? = null
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                custom = view
                root.addView(view, ViewGroup.LayoutParams(-1, -1))
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            }
            override fun onHideCustomView() {
                custom?.let { root.removeView(it) }
                custom = null
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
            override fun onPermissionRequest(request: PermissionRequest) {
                // QR scanning. Only the app itself, and Android asks the person first.
                if (request.origin.toString().startsWith(ORIGIN) && PermissionRequest.RESOURCE_VIDEO_CAPTURE in request.resources) {
                    cameraRequest?.deny()
                    cameraRequest = request
                    cameraPermission.launch(android.Manifest.permission.CAMERA)
                    return
                }
                // Only the app itself may use the DRM module; embedded pages get nothing.
                val drm = PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID
                if (request.origin.toString().startsWith(ORIGIN) && drm in request.resources) {
                    request.grant(arrayOf(drm))
                } else request.deny()
            }
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(emptyArray())
                fileCallback = cb
                picker.launch("*/*")
                return true
            }
        }

        PlayerActivity.onZap = { to ->
            reply?.postMessage(JSONObject().put("event", "zap").put("to", to).toString())
        }
        PlayerActivity.onSubtitles = { fileId ->
            val event = JSONObject().put("event", if (fileId == null) "subsearch" else "subpick").put("fileId", fileId)
            reply?.postMessage(event.toString())
        }
        check(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) { "Update Android System WebView" }
        // Restricted to our origin and main frame, so an embedded page cannot use native fetch.
        WebViewCompat.addWebMessageListener(web, "tvmateNative", setOf(ORIGIN)) { _, message, _, isMainFrame, proxy ->
            if (!isMainFrame) return@addWebMessageListener
            reply = proxy
            handle(JSONObject(message.data ?: return@addWebMessageListener))
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                reply?.postMessage("""{"event":"back"}""") ?: finish()
            }
        })
        web.loadUrl("$ORIGIN/index.html")
        web.requestFocus()
    }

    private fun handle(msg: JSONObject) {
        val id = msg.optInt("id")
        when (msg.getString("type")) {
            "hello" -> {
                val mode = (getSystemService(UI_MODE_SERVICE) as UiModeManager).currentModeType
                val tv = mode == Configuration.UI_MODE_TYPE_TELEVISION
                // Televisions use the parental PIN instead.
                respond(id, true, JSONObject().put("isTv", tv).put("deviceLock", !tv && keyguard().isDeviceSecure))
            }
            "exit" -> finish()
            "deviceAuth" -> runOnUiThread {
                @Suppress("DEPRECATION")
                val ask = keyguard().createConfirmDeviceCredentialIntent("Parental lock", "Confirm to watch age restricted titles")
                if (ask == null || authId != null) respond(id, true, JSONObject().put("ok", false))
                else { authId = id; deviceAuth.launch(ask) }
            }
            "playerError" -> runOnUiThread { PlayerActivity.current?.showError(msg.optString("text")) }
            "subResults" -> runOnUiThread { PlayerActivity.current?.showResults(msg.getJSONArray("items")) }
            "subText" -> runOnUiThread { PlayerActivity.current?.useDownloaded(msg.getString("text"), msg.optInt("remaining", -1)) }
            "immersive" -> runOnUiThread { webPlayerOpen = msg.optBoolean("on"); setImmersive(window, msg.optBoolean("on")); requestedOrientation =
                if (msg.optBoolean("on")) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
            "pip" -> runOnUiThread { enterPip(this) }
            "play" -> {
                // If another player instance is active (e.g. in PiP), release the old callback and let the new stream take over.
                playId?.let { oldId -> respond(oldId, true, JSONObject()) }
                playId = id
                val intent = Intent(this, PlayerActivity::class.java)
                    .putExtra("url", msg.getString("url"))
                    .putExtra("title", msg.optString("title"))
                    .putExtra("live", msg.optBoolean("isLive"))
                    .putExtra("start", msg.optDouble("startSeconds", 0.0))
                    .putExtra("hasNext", msg.optBoolean("hasNext"))
                    .putExtra("canSearch", msg.optBoolean("canSearch"))
                val open = PlayerActivity.current?.takeUnless { it.isFinishing || it.isDestroyed }
                runOnUiThread {
                    if (open == null) player.launch(intent)
                    else {
                        val small = android.os.Build.VERSION.SDK_INT >= 24 && open.isInPictureInPictureMode
                        open.switchTo(intent)
                        // A pick made in the app while the small window is up brings the player back.
                        if (small) startActivity(Intent(this, PlayerActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
                    }
                }
            }
            "fetch" -> io.execute {
                runCatching { fetch(msg) }
                    .onSuccess { respond(id, true, it) }
                    // The exception text can contain the URL with its credentials, so only the type is sent.
                    .onFailure { respond(id, false, null, "Network request failed (${it.javaClass.simpleName})") }
            }
        }
    }

    private fun respond(id: Int, ok: Boolean, data: JSONObject?, error: String? = null) {
        val out = JSONObject().put("id", id).put("ok", ok).put("data", data).put("error", error).toString()
        runOnUiThread { reply?.postMessage(out) }
    }

    /** Redirects are followed by hand because HttpURLConnection will not cross between http and https. */
    private fun fetch(msg: JSONObject): JSONObject {
        var url = URL(msg.getString("url"))
        var method = msg.getString("method")
        var body = if (msg.has("body")) msg.getString("body") else null
        val headers = msg.getJSONObject("headers")
        val firstHost = url.host
        val limit = msg.optInt("limit", 0)
        repeat(6) {
            require(url.protocol == "http" || url.protocol == "https")
            val c = url.openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 20_000
            c.readTimeout = 60_000
            c.requestMethod = method
            for (key in headers.keys()) {
                // Never carry credentials to another host.
                if (url.host != firstHost && (key.equals("authorization", true) || key.equals("cookie", true))) continue
                c.setRequestProperty(key, headers.getString(key))
            }
            // Many IPTV panels refuse Android's default agent, often with a 404.
            if (headers.keys().asSequence().none { it.equals("user-agent", true) }) {
                c.setRequestProperty("User-Agent", "VLC/3.0.20 LibVLC/3.0.20")
            }
            body?.let { b ->
                c.doOutput = true
                c.outputStream.use { it.write(b.toByteArray()) }
            }
            val status = c.responseCode
            val next = c.getHeaderField("Location")
            if (status in listOf(301, 302, 303, 307, 308) && next != null) {
                url = URL(url, next)
                if (status <= 303 && method == "POST") { method = "GET"; body = null }
                c.disconnect()
                return@repeat
            }
            val bytes = ByteArrayOutputStream()
            (if (status >= 400) c.errorStream else c.inputStream)?.use { input ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    bytes.write(buffer, 0, n)
                    if (limit > 0 && bytes.size() >= limit) break
                    check(bytes.size() <= MAX_BODY) { "Response too large" }
                }
            }
            val out = JSONObject()
            c.headerFields.forEach { (k, v) ->
                // The body is already decompressed, so these two would no longer be true.
                if (k != null && k.lowercase() !in listOf("content-encoding", "content-length", "set-cookie")) {
                    out.put(k.lowercase(), v.joinToString(", "))
                }
            }
            return JSONObject().put("status", status).put("headers", out).put("url", url.toString())
                .put("body", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP))
        }
        error("Too many redirects")
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        // playId is set while the native player is opening or open; that one looks after itself.
        // Opening the file picker also counts as leaving, and must not shrink the app.
        if (webPlayerOpen && playId == null && fileCallback == null && authId == null && canPip(this)) enterPip(this)
    }

    override fun onDestroy() {
        PlayerActivity.onZap = null
        PlayerActivity.onSubtitles = null
        io.shutdownNow()
        web.destroy()
        super.onDestroy()
    }
}

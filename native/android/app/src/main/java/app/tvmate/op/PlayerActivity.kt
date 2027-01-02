package app.tvmate.op

import android.content.Intent
import android.widget.TextView
import android.widget.SeekBar
import android.widget.LinearLayout
import android.view.View
import android.view.MotionEvent
import android.os.Looper
import android.os.Handler
import android.graphics.Color
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Bundle
import android.app.AlertDialog
import android.view.Gravity
import android.view.KeyEvent
import android.widget.Button
import android.widget.ImageButton
import android.widget.FrameLayout
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import org.videolan.libvlc.util.VLCVideoLayout

/** libVLC player for everything the WebView cannot open. */
class PlayerActivity : ComponentActivity() {
    companion object {
        /** The open player, so a channel change swaps the stream instead of starting a new screen and engine. */
        var current: PlayerActivity? = null
        /** Set by MainActivity: hands a channel key to the web app while this player stays open. */
        var onZap: ((String) -> Unit)? = null
        /** Set by MainActivity: asks the web app to search (null) or to download one result. */
        var onSubtitles: ((Int?) -> Unit)? = null
    }

    private val prefs by lazy { getSharedPreferences("player", MODE_PRIVATE) }
    /** Everything this screen reports back. One object, so finishing cannot drop an error or a request. */
    private val outcome = Intent()
    private var searching = false
    private var audioRestored = false
    private var subtitleRestored = false

    private lateinit var titleView: TextView
    /** A subtitle file picked for this title, and whether the picker is open. */
    private var subtitle: Uri? = null
    private var picking = false
    private val subtitlePicker = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.GetContent()) { uri ->
        picking = false
        if (uri != null) loadSubtitle(uri)
    }
    private lateinit var vlc: LibVLC
    private lateinit var player: MediaPlayer
    private lateinit var video: VLCVideoLayout
    private var multicast: WifiManager.MulticastLock? = null

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var bar: FrameLayout
    private lateinit var seekBar: SeekBar
    private lateinit var clock: TextView
    private lateinit var status: TextView
    private lateinit var playButton: ImageButton
    private val hide = Runnable { bar.visibility = View.GONE }
    private var attempts = 0
    private var position = 0L
    private var duration = 0L
    private var live = false
    private var digits = ""
    private val sendDigits = Runnable { zap(digits) }
    private var retryRunnable: Runnable? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        video = VLCVideoLayout(this)
        live = intent.getBooleanExtra("live", false)
        subtitle = state?.getString("subtitle")?.let(Uri::parse)
        current = this
        setContentView(FrameLayout(this).apply {
            addView(video)
            status = TextView(context).apply { setTextColor(Color.WHITE); textSize = 16f; text = "Connecting…" }
            addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
            bar = buildControls()
            addView(bar, FrameLayout.LayoutParams(-1, -1))
        })
        val wifi = applicationContext.getSystemService(WIFI_SERVICE) as WifiManager
        multicast = wifi.createMulticastLock("tvmate").apply { acquire() }

        // In libVLC a smaller number means larger text.
        vlc = LibVLC(this, arrayListOf("--http-reconnect", "--freetype-rel-fontsize=${prefs.getInt("textSize", 16)}"))
        player = MediaPlayer(vlc)

        if (!load()) return

        player.setEventListener { event ->
            when (event.type) {
                MediaPlayer.Event.Playing -> { status.text = ""; playButton.setImageResource(R.drawable.ic_pause); restoreTracks() }
                MediaPlayer.Event.ESAdded -> restoreTracks()
                MediaPlayer.Event.Paused -> playButton.setImageResource(R.drawable.ic_play)
                MediaPlayer.Event.TimeChanged -> {
                    // Real progress means the stream recovered.
                    if (event.timeChanged > 0) {
                        attempts = 0
                        status.text = ""
                        if (!live) {
                            position = event.timeChanged
                            if (player.length > 0) duration = player.length
                        }
                    }
                    showTime()
                }
                MediaPlayer.Event.EndReached -> when {
                    live -> reconnect()
                    // A dropped connection can also report the end; that must not skip the rest of an episode.
                    duration > 0 && position < duration - 180_000 -> reconnect()
                    intent.getBooleanExtra("hasNext", false) -> nextEpisode(finished = true)
                    else -> { if (duration > 0) position = duration; finish() }
                }
                MediaPlayer.Event.EncounteredError -> reconnect()
            }
        }
        subtitle?.let { player.addSlave(IMedia.Slave.Type.Subtitle, it, true) }
        showControls()
    }

    override fun onSaveInstanceState(state: Bundle) {
        super.onSaveInstanceState(state)
        state.putString("subtitle", subtitle?.toString())
    }

    private fun nextEpisode(finished: Boolean = false) {
        if (finished && duration > 0) position = duration
        outcome.putExtra("zap", "next")
        finish()
    }

    /** Puts back the audio and subtitle language chosen last time, once the stream has listed its tracks. */
    private fun restoreTracks() {
        if (live) return
        if (!audioRestored) prefs.getString("audio", null)?.let { wanted ->
            player.audioTracks?.firstOrNull { language(it.name) == wanted }?.let { audioRestored = player.setAudioTrack(it.id) }
        }
        if (!subtitleRestored && subtitle == null) prefs.getString("subtitle", null)?.let { wanted ->
            player.spuTracks?.firstOrNull { language(it.name) == wanted }?.let { subtitleRestored = player.setSpuTrack(it.id) }
        }
    }

    /** "Track 2 - [English]" is remembered as "English", which other files also use. */
    private fun language(name: String) = name.substringAfter('[', name).substringBefore(']')

    /** Points the player at the address in the current intent. */
    private fun load(): Boolean {
        // "url|User-Agent=x&Referer=y" is the usual IPTV way of attaching headers.
        val parts = intent.getStringExtra("url")!!.split("|", limit = 2)
        val uri = Uri.parse(parts[0])
        // A playlist must not be able to point the player at files on the device.
        val allowed = listOf("http", "https", "rtsp", "rtsps", "rtp", "udp", "rtmp", "rtmps", "srt", "mms")
        if (uri.scheme?.lowercase() !in allowed) {
            outcome.putExtra("error", "Unsupported address.")
            setResult(RESULT_OK, outcome)
            finish()
            return false
        }
        val media = Media(vlc, uri)
        parts.getOrNull(1)?.split("&")?.forEach {
            val name = it.substringBefore('=').lowercase()
            val value = Uri.decode(it.substringAfter('=', ""))
            if (name == "user-agent") media.addOption(":http-user-agent=$value")
            if (name == "referer" || name == "referrer") media.addOption(":http-referrer=$value")
        }
        val start = intent.getDoubleExtra("start", 0.0)
        if (start > 3) media.addOption(":start-time=$start")
        position = (start * 1000).toLong()
        // A short buffer starts live channels sooner; films keep the longer one.
        media.addOption(":network-caching=${if (live) 800 else 1500}")
        player.media = media
        media.release()
        return true
    }

    /** Swaps the stream in the open player. */
    fun switchTo(next: Intent) {
        retryRunnable?.let { handler.removeCallbacks(it) }
        retryRunnable = null
        attempts = 0
        position = 0L
        duration = 0L
        digits = ""
        subtitle = null
        searching = false
        audioRestored = false
        subtitleRestored = false
        outcome.replaceExtras(Bundle())
        val wasLive = live
        setIntent(next)
        live = next.getBooleanExtra("live", false)
        if (live != wasLive || !live) {
            val parent = bar.parent as FrameLayout
            parent.removeView(bar)
            bar = buildControls()
            parent.addView(bar, FrameLayout.LayoutParams(-1, -1))
        }
        titleView.text = next.getStringExtra("title")
        status.text = "Connecting…"
        player.stop()
        if (load() && lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)) player.play()
    }

    fun showError(text: String) {
        status.text = ""
        Toast.makeText(this, text, Toast.LENGTH_LONG).show()
    }

    /** Saves the latest VOD position into the Activity result for resume history. */
    private fun setProgressResult(extra: Intent = Intent()) {
        if (!live && position > 0) {
            extra.putExtra("positionSeconds", position / 1000.0)
            if (duration > 0) extra.putExtra("durationSeconds", duration / 1000.0)
        }
        outcome.putExtras(extra)
        setResult(RESULT_OK, outcome)
    }

    /** Three more tries, resuming a movie where it stopped, before giving up. */
    private fun reconnect() {
        if (attempts >= 3) {
            setProgressResult(Intent().putExtra("error", "This stream could not be played after 3 tries."))
            finish()
            return
        }
        attempts++
        status.text = "Trying again ($attempts of 3)…"
        retryRunnable?.let { handler.removeCallbacks(it) }
        val r = Runnable {
            retryRunnable = null
            if (isFinishing || isDestroyed) return@Runnable
            player.stop()
            player.media?.let { m ->
                if (position > 3000) m.addOption(":start-time=${position / 1000}")
                player.media = m
                m.release()
            }
            player.play()
            subtitle?.let { player.addSlave(IMedia.Slave.Type.Subtitle, it, true) }
        }
        retryRunnable = r
        handler.postDelayed(r, attempts * 2000L)
    }

    private fun button(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        setTextColor(Color.WHITE)
        // Borderless, but still highlights when the remote lands on it.
        val ripple = android.util.TypedValue()
        context.theme.resolveAttribute(android.R.attr.selectableItemBackground, ripple, true)
        setBackgroundResource(ripple.resourceId)
        isAllCaps = false
        minWidth = 0
        minimumWidth = 0
        setOnClickListener { action(); showControls() }
    }

    private fun icon(image: Int, label: String, size: Int = 48, action: () -> Unit) = ImageButton(this).apply {
        setImageResource(image)
        contentDescription = label
        scaleType = android.widget.ImageView.ScaleType.FIT_CENTER
        val ripple = android.util.TypedValue()
        context.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, ripple, true)
        setBackgroundResource(ripple.resourceId)
        val d = resources.displayMetrics.density
        layoutParams = LinearLayout.LayoutParams((size * d).toInt(), (size * d).toInt()).apply { marginStart = (8 * d).toInt(); marginEnd = (8 * d).toInt() }
        setPadding((10 * d).toInt(), (10 * d).toInt(), (10 * d).toInt(), (10 * d).toInt())
        setOnClickListener { action(); showControls() }
    }

    /** Speed, screen fit and the small window, kept off the picture. */
    private fun chooseMore() {
        val entries = mutableListOf<Pair<String, () -> Unit>>()
        if (!live) entries.add("Playback speed" to { chooseSpeed() })
        entries.add("Screen fit" to { nextScale() })
        menu("Settings", entries)
    }

    private fun buildControls(): FrameLayout {
        clock = TextView(this).apply { setTextColor(Color.WHITE) }
        seekBar = SeekBar(this).apply {
            max = 1000
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(s: SeekBar, value: Int, fromUser: Boolean) {
                    if (fromUser && player.length > 0) { player.time = player.length * value / 1000; showControls() }
                }
                override fun onStartTrackingTouch(s: SeekBar) {}
                override fun onStopTrackingTouch(s: SeekBar) {}
            })
        }
        playButton = icon(R.drawable.ic_pause, "Play or pause", 72) { togglePlay() }
        val transport = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            if (!live) addView(icon(R.drawable.ic_back10, "Back 10 seconds", 56) { seek(-10_000) })
            addView(playButton)
            if (!live) addView(icon(R.drawable.ic_forward10, "Forward 10 seconds", 56) { seek(10_000) })
        }
        // Fills the screen or shows the whole picture; always the last thing in the bottom row.
        val full = icon(R.drawable.ic_fullscreen, "Full screen") {
            player.videoScale = if (player.videoScale == MediaPlayer.ScaleType.SURFACE_FIT_SCREEN)
                MediaPlayer.ScaleType.SURFACE_BEST_FIT else MediaPlayer.ScaleType.SURFACE_FIT_SCREEN
        }
        val red = android.content.res.ColorStateList.valueOf(0xFFE50914.toInt())
        seekBar.progressTintList = red
        seekBar.thumbTintList = red
        if (live) {
            // Pinned at the end: a live stream cannot be scrubbed.
            seekBar.progress = seekBar.max
            seekBar.isEnabled = false
            seekBar.isFocusable = false
            clock.text = "● LIVE"
            clock.setTextColor(0xFFE50914.toInt())
        }
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0x99000000.toInt())
            setPadding(24, 8, 24, 8)
            addView(seekBar, LinearLayout.LayoutParams(-1, -2))
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL
                addView(clock, LinearLayout.LayoutParams(0, -2, 1f))
                if (!live && intent.getBooleanExtra("hasNext", false)) addView(button("Next episode") { nextEpisode() })
                addView(full)
            })
        }
        val top = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(0x99000000.toInt())
            setPadding(16, 8, 24, 8)
            addView(icon(R.drawable.ic_back, "Back") { finish() })
            titleView = TextView(context).apply {
                text = intent.getStringExtra("title")
                setTextColor(Color.WHITE)
                textSize = 16f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
            }
            addView(titleView, LinearLayout.LayoutParams(0, -2, 1f))
            if (android.os.Build.VERSION.SDK_INT >= 26) addView(icon(R.drawable.ic_pip, "Picture in picture") { enterPip(this@PlayerActivity) })
            addView(icon(R.drawable.ic_captions, "Audio and subtitles") { chooseTracks() })
            addView(icon(R.drawable.ic_settings, "Settings") { chooseMore() })
        }
        return FrameLayout(this).apply {
            addView(top, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
            addView(transport, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER))
            addView(bottom, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
        }
    }

    private fun showControls() {
        val wasHidden = bar.visibility != View.VISIBLE
        bar.visibility = View.VISIBLE
        if (wasHidden || !bar.hasFocus()) playButton.requestFocus()
        handler.removeCallbacks(hide)
        handler.postDelayed(hide, 5000)
    }

    private fun showTime() {
        fun fmt(ms: Long) = android.text.format.DateUtils.formatElapsedTime(ms / 1000)
        if (live || player.length <= 0) return
        clock.text = "${fmt(player.time)} / ${fmt(player.length)}"
        if (!seekBar.isPressed) seekBar.progress = (player.time * 1000 / player.length).toInt()
    }

    private fun togglePlay() { if (player.isPlaying) player.pause() else player.play() }

    private fun chooseSpeed() {
        val rates = floatArrayOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
        AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Playback speed")
            .setItems(rates.map { "${it}x" }.toTypedArray()) { _, i -> player.rate = rates[i] }
            .show()
    }

    private fun nextScale() {
        val scales = MediaPlayer.ScaleType.values()
        player.videoScale = scales[(player.videoScale.ordinal + 1) % scales.size]
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.action == MotionEvent.ACTION_DOWN) {
            val wasHidden = bar.visibility != View.VISIBLE
            showControls()
            if (wasHidden) return true
        }
        return super.dispatchTouchEvent(event)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) setImmersive(window, true)
    }

    override fun onPictureInPictureModeChanged(inPip: Boolean, config: android.content.res.Configuration) {
        super.onPictureInPictureModeChanged(inPip, config)
        if (inPip) { handler.removeCallbacks(hide); bar.visibility = View.GONE }
        // Leaving the small window with the app still stopped means it was closed, not expanded.
        else if (lifecycle.currentState == androidx.lifecycle.Lifecycle.State.CREATED) finish()
    }

    /** Home or app switching keeps the video going in a small window. */
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (!isFinishing && !picking && player.isPlaying && canPip(this)) enterPip(this)
    }

    override fun onStart() {
        super.onStart()
        if (isFinishing) return
        player.attachViews(video, null, false, false)
        // Cover the whole screen; the Screen button still offers the other fits.
        player.videoScale = MediaPlayer.ScaleType.SURFACE_FIT_SCREEN
        player.play()
    }

    override fun onStop() {
        retryRunnable?.let { handler.removeCallbacks(it) }
        retryRunnable = null
        handler.removeCallbacks(sendDigits)
        if (!live && isFinishing) setProgressResult()
        player.pause()
        player.detachViews()
        super.onStop()
    }

    override fun finish() {
        if (!live) setProgressResult()
        super.finish()
    }

    override fun onKeyDown(code: Int, event: KeyEvent): Boolean {
        val open = bar.visibility == View.VISIBLE
        if (live) {
            when (code) {
                KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_MEDIA_NEXT -> return zap("next")
                KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN, KeyEvent.KEYCODE_MEDIA_PREVIOUS -> return zap("prev")
                KeyEvent.KEYCODE_LAST_CHANNEL, KeyEvent.KEYCODE_DEL -> return zap("last")
                KeyEvent.KEYCODE_DPAD_UP -> if (!open) return zap("next")
                KeyEvent.KEYCODE_DPAD_DOWN -> if (!open) return zap("prev")
                in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 -> {
                    digits = (digits + (code - KeyEvent.KEYCODE_0)).takeLast(5)
                    status.text = digits
                    handler.removeCallbacks(sendDigits)
                    handler.postDelayed(sendDigits, 1500)
                    return true
                }
            }
        }
        if (open) showControls() // With the bar open, the remote moves between its buttons.
        when (code) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> togglePlay()
            KeyEvent.KEYCODE_MEDIA_REWIND -> seek(-10_000)
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> seek(10_000)
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_CAPTIONS -> chooseTracks()
            KeyEvent.KEYCODE_DPAD_LEFT -> if (open) return super.onKeyDown(code, event) else seek(-10_000)
            KeyEvent.KEYCODE_DPAD_RIGHT -> if (open) return super.onKeyDown(code, event) else seek(10_000)
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN ->
                if (open) return super.onKeyDown(code, event) else showControls()
            else -> return super.onKeyDown(code, event)
        }
        return true
    }

    /** The web app owns the channel list, so it picks the next one and sends it back here. */
    private fun zap(to: String): Boolean {
        onZap?.let {
            status.text = "Changing channel…"
            it(to)
            return true
        }
        setResult(RESULT_OK, Intent().putExtra("zap", to))
        finish()
        return true
    }

    private fun menu(title: String, entries: List<Pair<String, () -> Unit>>) {
        AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle(title)
            .setItems(entries.map { it.first }.toTypedArray()) { _, i -> entries[i].second() }
            .show()
    }

    /** Audio and subtitles as two short groups with a tick on the current one; the rest sits behind "options". */
    private fun chooseTracks() {
        val entries = mutableListOf<Pair<String, () -> Unit>>()
        fun tick(on: Boolean) = if (on) "✓ " else "    "
        player.audioTracks?.filter { it.id != -1 }?.forEach { track ->
            entries.add("${tick(track.id == player.audioTrack)}Audio: ${track.name}" to {
                player.setAudioTrack(track.id)
                prefs.edit().putString("audio", language(track.name)).apply()
                Unit
            })
        }
        entries.add("${tick(player.spuTrack == -1)}Subtitles: Off" to { player.setSpuTrack(-1); Unit })
        player.spuTracks?.filter { it.id != -1 }?.forEach { track ->
            entries.add("${tick(track.id == player.spuTrack)}Subtitles: ${track.name}" to {
                player.setSpuTrack(track.id)
                prefs.edit().putString("subtitle", language(track.name)).apply()
                Unit
            })
        }
        if (!live && intent.getBooleanExtra("canSearch", false)) entries.add("    Search subtitles online" to {
            searching = true
            status.text = "Searching…"
            onSubtitles?.invoke(null)
            Unit
        })
        entries.add("    Subtitle options…" to {
            menu("Subtitle options", listOf(
                "Timing" to { chooseTiming() },
                "Size" to { chooseSize() },
                "Load a subtitle file" to { pickFile() },
            ))
        })
        menu("Audio and subtitles", entries)
    }

    private fun pickFile() {
        picking = true
        // Some TVs ship without a file picker.
        runCatching { subtitlePicker.launch("*/*") }.onFailure {
            picking = false
            showError("This device has no file picker.")
        }
    }

    private fun chooseTiming() {
        fun shift(by: Long?) {
            player.setSpuDelay(if (by == null) 0L else player.getSpuDelay() + by)
            Toast.makeText(this, "Subtitle delay ${player.getSpuDelay() / 1_000_000.0}s", Toast.LENGTH_SHORT).show()
            chooseTiming()
        }
        menu("Subtitle timing", listOf("Show 0.5s earlier" to { shift(-500_000L) }, "Show 0.5s later" to { shift(500_000L) }, "Reset" to { shift(null) }))
    }

    /** libVLC reads the size only when it starts, so the player is rebuilt at the same spot. */
    private fun chooseSize() {
        menu("Subtitle size", listOf("Small" to 20, "Medium" to 16, "Large" to 12).map { (name, size) ->
            name to {
                prefs.edit().putInt("textSize", size).apply()
                if (!live) intent.putExtra("start", position / 1000.0)
                recreate()
            }
        })
    }

    /** Results of an online search, sent by the web app. */
    fun showResults(items: org.json.JSONArray) {
        if (!searching) return
        status.text = ""
        if (items.length() == 0) return showError("No subtitles found for this title.")
        menu("Subtitles online", (0 until items.length()).map { items.getJSONObject(it) }.map { item ->
            item.getString("label") to {
                status.text = "Downloading…"
                onSubtitles?.invoke(item.getInt("id"))
                Unit
            }
        })
    }

    fun useDownloaded(text: String, remaining: Int) {
        if (!searching) return
        searching = false
        status.text = ""
        val file = java.io.File(cacheDir, "online-${System.currentTimeMillis()}.srt")
        file.writeText(text)
        subtitle = Uri.fromFile(file)
        if (!player.addSlave(IMedia.Slave.Type.Subtitle, subtitle, true)) showError("That subtitle could not be loaded.")
        else if (remaining >= 0) Toast.makeText(this, "$remaining downloads left today", Toast.LENGTH_SHORT).show()
    }

    /** Copies the picked file in as UTF-8 and attaches it to what is playing. */
    private fun loadSubtitle(source: Uri) {
        runCatching {
            val name = contentResolver.query(source, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }
            val type = (name ?: source.lastPathSegment ?: "").substringAfterLast('.', "srt").lowercase()
            require(type in listOf("srt", "vtt", "ass", "ssa", "sub"))
            val bytes = contentResolver.openInputStream(source)!!.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    out.write(buffer, 0, n)
                    require(out.size() <= 5 * 1024 * 1024)
                }
                out.toByteArray()
            }
            val file = java.io.File(cacheDir, "subtitle.$type")
            file.writeText(decodeSubtitle(bytes))
            subtitle = Uri.fromFile(file)
            check(player.addSlave(IMedia.Slave.Type.Subtitle, subtitle, true))
        }.onFailure { showError("That subtitle file could not be loaded.") }
    }

    /** Same rule as the web app: UTF-8, else Arabic or Western Windows encoding by how many high bytes there are. */
    private fun decodeSubtitle(bytes: ByteArray): String {
        if (bytes.size >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xFE.toByte()) return String(bytes, Charsets.UTF_16)
        if (bytes.size >= 2 && bytes[0] == 0xFE.toByte() && bytes[1] == 0xFF.toByte()) return String(bytes, Charsets.UTF_16)
        runCatching { return Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString() }
        val high = bytes.count { (it.toInt() and 0xFF) >= 0xC0 }
        val latin = bytes.count { it.toInt().toChar() in 'a'..'z' || it.toInt().toChar() in 'A'..'Z' }
        return String(bytes, java.nio.charset.Charset.forName(if (high > latin) "windows-1256" else "windows-1252"))
    }

    private fun seek(ms: Long) {
        if (player.isSeekable) player.time = (player.time + ms).coerceAtLeast(0)
    }

    override fun onDestroy() {
        if (current === this) current = null
        handler.removeCallbacksAndMessages(null)
        player.setEventListener(null)
        player.release()
        vlc.release()
        multicast?.release()
        super.onDestroy()
    }
}

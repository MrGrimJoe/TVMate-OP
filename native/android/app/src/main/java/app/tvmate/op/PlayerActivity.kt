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
import android.widget.FrameLayout
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout

/** libVLC player for everything the WebView cannot open. */
class PlayerActivity : ComponentActivity() {
    private lateinit var vlc: LibVLC
    private lateinit var player: MediaPlayer
    private lateinit var video: VLCVideoLayout
    private var multicast: WifiManager.MulticastLock? = null

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var bar: FrameLayout
    private lateinit var seekBar: SeekBar
    private lateinit var clock: TextView
    private lateinit var status: TextView
    private lateinit var playButton: Button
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
        setContentView(FrameLayout(this).apply {
            addView(video)
            status = TextView(context).apply { setTextColor(Color.WHITE); textSize = 16f; text = "Connecting…" }
            addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
            bar = buildControls()
            addView(bar, FrameLayout.LayoutParams(-1, -1))
        })
        val wifi = applicationContext.getSystemService(WIFI_SERVICE) as WifiManager
        multicast = wifi.createMulticastLock("tvmate").apply { acquire() }

        vlc = LibVLC(this, arrayListOf("--network-caching=1500", "--http-reconnect"))
        player = MediaPlayer(vlc)

        // "url|User-Agent=x&Referer=y" is the usual IPTV way of attaching headers.
        val parts = intent.getStringExtra("url")!!.split("|", limit = 2)
        val uri = Uri.parse(parts[0])
        // A playlist must not be able to point the player at files on the device.
        val allowed = listOf("http", "https", "rtsp", "rtsps", "rtp", "udp", "rtmp", "rtmps", "srt", "mms")
        if (uri.scheme?.lowercase() !in allowed) {
            setResult(RESULT_OK, Intent().putExtra("error", "Unsupported address."))
            finish()
            return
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
        player.media = media
        media.release()

        player.setEventListener { event ->
            when (event.type) {
                MediaPlayer.Event.Playing -> { status.text = ""; playButton.text = "Pause" }
                MediaPlayer.Event.Paused -> playButton.text = "Play"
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
                MediaPlayer.Event.EndReached -> if (live) reconnect() else { setProgressResult(); finish() }
                MediaPlayer.Event.EncounteredError -> reconnect()
            }
        }
        showControls()
    }

    /** Saves the latest VOD position into the Activity result for resume history. */
    private fun setProgressResult(extra: Intent = Intent()) {
        if (!live && position > 0) {
            extra.putExtra("positionSeconds", position / 1000.0)
            if (duration > 0) extra.putExtra("durationSeconds", duration / 1000.0)
        }
        setResult(RESULT_OK, extra)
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
        playButton = button("Pause") { togglePlay() }
        val transport = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            if (!live) addView(button("−10s") { seek(-10_000) }.apply { textSize = 18f })
            addView(playButton.apply { textSize = 22f })
            if (!live) addView(button("+10s") { seek(10_000) }.apply { textSize = 18f })
        }
        val options = LinearLayout(this).apply {
            gravity = Gravity.END
            addView(button("Audio / CC") { chooseTracks() })
            if (!live) addView(button("Speed") { chooseSpeed() })
            addView(button("Screen") { nextScale() })
            if (android.os.Build.VERSION.SDK_INT >= 26) addView(button("Mini") { enterPip(this@PlayerActivity) })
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
                addView(options)
            })
        }
        val top = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(0x99000000.toInt())
            setPadding(16, 8, 24, 8)
            addView(button("←") { finish() }.apply { textSize = 22f; contentDescription = "Back" })
            addView(TextView(context).apply {
                text = intent.getStringExtra("title")
                setTextColor(Color.WHITE)
                textSize = 16f
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
            }, LinearLayout.LayoutParams(0, -2, 1f))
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
        if (!live && position > 0) setProgressResult()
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

    /** The web app owns the channel list, so it picks the next one and opens the player again. */
    private fun zap(to: String): Boolean {
        setResult(RESULT_OK, Intent().putExtra("zap", to))
        finish()
        return true
    }

    /** Subtitle and audio tracks carried by the stream itself. */
    private fun chooseTracks() {
        val subtitles = player.spuTracks?.map { Triple("Subtitles: ${it.name}", true, it.id) }.orEmpty()
        val audio = player.audioTracks?.map { Triple("Audio: ${it.name}", false, it.id) }.orEmpty()
        val choices = subtitles + audio
        if (choices.isEmpty()) {
            Toast.makeText(this, "No subtitle or audio choices in this stream", Toast.LENGTH_SHORT).show()
            return
        }
        AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Subtitles and audio")
            .setItems(choices.map { it.first }.toTypedArray()) { _, i ->
                val (_, isSubtitle, id) = choices[i]
                if (isSubtitle) player.setSpuTrack(id) else player.setAudioTrack(id)
            }
            .show()
    }

    private fun seek(ms: Long) {
        if (player.isSeekable) player.time = (player.time + ms).coerceAtLeast(0)
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        player.setEventListener(null)
        player.release()
        vlc.release()
        multicast?.release()
        super.onDestroy()
    }
}

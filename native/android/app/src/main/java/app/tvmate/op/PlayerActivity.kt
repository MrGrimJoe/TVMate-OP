package app.tvmate.op

import android.content.Intent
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

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        video = VLCVideoLayout(this)
        val controls = Button(this).apply {
            text = "CC / Audio"
            isAllCaps = false
            alpha = 0.8f
            setOnClickListener { chooseTracks() }
        }
        setContentView(FrameLayout(this).apply {
            addView(video)
            addView(controls, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.END).apply { setMargins(32, 32, 32, 32) })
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
        player.media = media
        media.release()

        player.setEventListener { event ->
            when (event.type) {
                MediaPlayer.Event.EndReached -> finish()
                MediaPlayer.Event.EncounteredError -> {
                    setResult(RESULT_OK, Intent().putExtra("error", "This stream could not be played."))
                    finish()
                }
            }
        }
        Toast.makeText(this, intent.getStringExtra("title"), Toast.LENGTH_SHORT).show()
    }

    override fun onStart() {
        super.onStart()
        if (isFinishing) return
        player.attachViews(video, null, false, false)
        player.play()
    }

    override fun onStop() {
        player.pause()
        player.detachViews()
        super.onStop()
    }

    override fun onKeyDown(code: Int, event: KeyEvent): Boolean {
        when (code) {
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ->
                if (player.isPlaying) player.pause() else player.play()
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> seek(-10_000)
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> seek(10_000)
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_CAPTIONS -> chooseTracks()
            else -> return super.onKeyDown(code, event)
        }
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
        player.setEventListener(null)
        player.release()
        vlc.release()
        multicast?.release()
        super.onDestroy()
    }
}

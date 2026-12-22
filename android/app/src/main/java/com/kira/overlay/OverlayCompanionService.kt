package com.kira.overlay

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.AudioAttributes
import android.media.ImageReader
import android.media.MediaPlayer
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Base64
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.Locale
import kotlin.math.hypot
import kotlin.math.max
import kotlin.random.Random

/**
 * Two-window floating overlay service:
 *  - Window A (avatarView): transparent 3D WebView with FLAG_NOT_TOUCHABLE by default.
 *  - Window B (controlsView): compact touchable pill + foldable tab slot.
 * Uses native Android MediaPlayer to play REAL Gemini Studio Voice audio (zero default TTS),
 * and native Android SpeechRecognizer to hear the user and send transcripts straight to Kira.
 */
class OverlayCompanionService : Service() {

    private lateinit var windowManager: WindowManager

    // Window A: Transparent avatar (pass-through by default!)
    private var avatarView: FrameLayout? = null
    private var avatarParams: WindowManager.LayoutParams? = null
    private var webView: WebView? = null

    // Window B: Compact touchable pill + foldable tab slot
    private var controlsView: LinearLayout? = null
    private var controlsParams: WindowManager.LayoutParams? = null
    private var foldDrawer: LinearLayout? = null
    private var foldArrowBtn: TextView? = null
    private var voiceTabBtn: TextView? = null
    private var walkTabBtn: TextView? = null
    private var chatTabBtn: TextView? = null
    private var soundTabBtn: TextView? = null
    private var tapModeTabBtn: TextView? = null
    private var sizeTabBtn: TextView? = null
    private var hideTabBtn: TextView? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null

    private var mediaPlayer: MediaPlayer? = null
    private var isAudioPlaying = false
    private var speechRecognizer: SpeechRecognizer? = null
    private var isRecognizerRunning = false

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeUrl: String = MainActivity.DEFAULT_APP_URL
    private var activeSize: String = "medium"
    private var activeVrmMode: String = "default"
    private var activeVrmVersion: Long = 0L
    private var isCaptureInFlight = false
    private var isAvatarVisible = true
    private var isSlotUnfolded = false
    private var isAutoRoamEnabled = true
    private var isChatFocused = false
    private var isAvatarTouchable = false
    private var isVoiceMuted = false
    private var isListeningActive = false
    private var isUserDragging = false

    // Shared exact (X, Y) anchor synced across both windows
    private var anchorX = 0f
    private var anchorY = 0f

    // Layout cache to avoid redundant WindowManager.updateViewLayout IPC calls
    private var lastCtrlX = Int.MIN_VALUE
    private var lastCtrlY = Int.MIN_VALUE
    private var lastCtrlW = -1
    private var lastAvX = Int.MIN_VALUE
    private var lastAvY = Int.MIN_VALUE
    private var lastAvW = -1
    private var lastAvH = -1
    private var lastAvVis = -1
    private var speechRetryCount = 0

    // Target-driven random roaming & idle behavior engine
    private var roamTargetX = 0f
    private var roamTargetY = 0f
    private var hasRoamTarget = false
    private var roamPauseTicks = 0
    private var lastWalkDirSent = 0
    private val randomIdleActions = listOf(
        "shy_hand", "shy_hand", "hair_touch", "hair_touch",
        "curious_lean", "curious_lean", "curtsy", "curtsy",
        "sit", "sit", "sleepy", "sleepy",
        "stretch", "shy", "look"
    )

    private val roamRunnable = object : Runnable {
        override fun run() {
            if (isAutoRoamEnabled && isAvatarVisible && !isUserDragging && !isChatFocused) {
                stepRandomRoam()
            }
            if (isAutoRoamEnabled) {
                mainHandler.postDelayed(this, 60L)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        isServiceRunning = true
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        isAutoRoamEnabled = prefs.getBoolean(KEY_AUTO_ROAM, true)
        activeVrmMode = prefs.getString(MainActivity.KEY_VRM_MODE, "default") ?: "default"
        activeVrmVersion = prefs.getLong(MainActivity.KEY_CUSTOM_VRM_VER, 0L)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_SEE_SCREEN -> {
                captureRealScreenAndSend()
                return START_STICKY
            }
            ACTION_TOGGLE_ROAM -> {
                toggleAutoRoam()
                return START_STICKY
            }
            ACTION_UPDATE_VRM -> {
                val nextMode = intent.getStringExtra(EXTRA_VRM_MODE)
                if (!nextMode.isNullOrBlank()) {
                    activeVrmMode = nextMode
                }
                activeVrmVersion = intent.getLongExtra(EXTRA_VRM_VER, System.currentTimeMillis())
                syncVrmToWebView()
                return START_STICKY
            }
        }

        val providedUrl = intent?.getStringExtra(EXTRA_URL)
        if (!providedUrl.isNullOrBlank()) activeUrl = providedUrl

        val providedSize = intent?.getStringExtra(EXTRA_SIZE)
        if (!providedSize.isNullOrBlank()) activeSize = providedSize

        val providedVrmMode = intent?.getStringExtra(EXTRA_VRM_MODE)
        if (!providedVrmMode.isNullOrBlank()) activeVrmMode = providedVrmMode

        if (intent?.hasExtra(EXTRA_VRM_VER) == true) {
            activeVrmVersion = intent.getLongExtra(EXTRA_VRM_VER, 0L)
        }

        val projCode = intent?.getIntExtra(EXTRA_PROJECTION_CODE, Activity.RESULT_CANCELED)
            ?: Activity.RESULT_CANCELED
        val projData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_PROJECTION_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_PROJECTION_DATA)
        }

        val hasProjection = projCode == Activity.RESULT_OK && projData != null

        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val fgsType = if (hasProjection) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            }
            ServiceCompat.startForeground(this, NOTIF_ID, notification, fgsType)
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val fgsType = if (hasProjection) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION else 0
            ServiceCompat.startForeground(this, NOTIF_ID, notification, fgsType)
        } else {
            startForeground(NOTIF_ID, notification)
        }

        if (hasProjection && projData != null) {
            initMediaProjection(projCode, projData)
        }

        if (controlsView == null) {
            createOverlayWindows()
        } else {
            loadOverlayUrl()
        }

        return START_STICKY
    }

    private fun initMediaProjection(resultCode: Int, data: Intent) {
        releaseProjection()
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val projection = mgr.getMediaProjection(resultCode, data) ?: return
        projection.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                mainHandler.post { releaseProjection() }
            }
        }, mainHandler)
        mediaProjection = projection
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun overlayDimensionsDp(size: String): Pair<Int, Int> {
        return when (size) {
            "small" -> 185 to 255
            "large" -> 285 to 410
            else -> 235 to 335
        }
    }

    private fun controlsHeightPx(): Int = dp(38) + if (isSlotUnfolded) dp(82) else 0

    private fun pillBackground(colorHex: String, radiusDp: Int = 18, strokeHex: String = "#CBD5E1"): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(colorHex))
            cornerRadius = dp(radiusDp).toFloat()
            setStroke(dp(1), Color.parseColor(strokeHex))
        }
    }

    private fun makeTabButton(
        label: String,
        bgHex: String = "#F1F5F9",
        textHex: String = "#0F172A",
        strokeHex: String = "#CBD5E1",
        onClick: () -> Unit
    ): TextView {
        return TextView(this).apply {
            text = label
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            isSingleLine = true
            setTextColor(Color.parseColor(textHex))
            setPadding(dp(5), dp(7), dp(5), dp(7))
            background = pillBackground(bgHex, 12, strokeHex)
            setOnClickListener { onClick() }
        }
    }

    private fun styleTabButton(
        btn: TextView?,
        active: Boolean,
        activeBg: String = "#0284C7",
        activeText: String = "#FFFFFF"
    ) {
        btn ?: return
        if (active) {
            btn.background = pillBackground(activeBg, 12, activeBg)
            btn.setTextColor(Color.parseColor(activeText))
        } else {
            btn.background = pillBackground("#F1F5F9", 12, "#CBD5E1")
            btn.setTextColor(Color.parseColor("#0F172A"))
        }
    }

    private fun applyAvatarFlags() {
        val ap = avatarParams ?: return
        val av = avatarView ?: return
        var flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
        if (!isChatFocused) {
            flags = flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        }
        if (!isAvatarTouchable && !isChatFocused) {
            flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        }
        ap.flags = flags
        try {
            windowManager.updateViewLayout(av, ap)
        } catch (_: Exception) {
        }
    }

    private fun getScreenBounds(): Pair<Int, Int> {
        val metrics = resources.displayMetrics
        return metrics.widthPixels to metrics.heightPixels
    }

    private fun syncWindowPositionsAndSizes() {
        val (wDp, hDp) = overlayDimensionsDp(activeSize)
        val ctrlW = if (isSlotUnfolded) max(dp(wDp), dp(264)) else dp(wDp)
        val ctrlH = controlsHeightPx()
        val avW = dp(wDp)
        val avH = dp(hDp)
        val (screenW, screenH) = getScreenBounds()

        // Allow placing Kira right up to screen edges & bottom dock (exact X-Y freedom!)
        val minX = -dp(24)
        val maxX = max(minX, screenW - dp(80))
        val minY = dp(8)
        val maxY = max(minY, screenH - dp(80))
        anchorX = anchorX.coerceIn(minX.toFloat(), maxX.toFloat())
        anchorY = anchorY.coerceIn(minY.toFloat(), maxY.toFloat())

        val cx = anchorX.toInt()
        val cy = anchorY.toInt()
        controlsParams?.let { cp ->
            if (cx != lastCtrlX || cy != lastCtrlY || ctrlW != lastCtrlW) {
                cp.width = ctrlW
                cp.height = WindowManager.LayoutParams.WRAP_CONTENT
                cp.x = cx
                cp.y = cy
                controlsView?.let { cv ->
                    try {
                        windowManager.updateViewLayout(cv, cp)
                        lastCtrlX = cx
                        lastCtrlY = cy
                        lastCtrlW = ctrlW
                    } catch (_: Exception) {
                    }
                }
            }
        }

        val ax = cx + ((ctrlW - avW) / 2)
        val ay = cy + ctrlH
        val targetVis = if (isAvatarVisible) View.VISIBLE else View.GONE
        avatarParams?.let { ap ->
            if (ax != lastAvX || ay != lastAvY || avW != lastAvW || avH != lastAvH || targetVis != lastAvVis) {
                ap.width = avW
                ap.height = avH
                ap.x = ax
                ap.y = ay
                avatarView?.let { av ->
                    if (av.visibility != targetVis) av.visibility = targetVis
                    try {
                        windowManager.updateViewLayout(av, ap)
                        lastAvX = ax
                        lastAvY = ay
                        lastAvW = avW
                        lastAvH = avH
                        lastAvVis = targetVis
                    } catch (_: Exception) {
                    }
                }
            }
        }
    }

    private fun saveAnchorPosition() {
        getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putFloat(KEY_ANCHOR_X, anchorX)
            .putFloat(KEY_ANCHOR_Y, anchorY)
            .apply()
    }

    private fun sendJsCommand(action: String, value: String = "") {
        val safeVal = value.replace("'", "\\'")
        webView?.evaluateJavascript(
            "window.kiraOverlayCommand && window.kiraOverlayCommand('$action', '$safeVal');",
            null
        )
    }

    private fun toggleFoldSlot() {
        isSlotUnfolded = !isSlotUnfolded
        foldDrawer?.visibility = if (isSlotUnfolded) View.VISIBLE else View.GONE
        foldArrowBtn?.text = if (isSlotUnfolded) "▴" else "▾"
        syncWindowPositionsAndSizes()
    }

    private fun pickRandomRoamDestination() {
        val (wDp, hDp) = overlayDimensionsDp(activeSize)
        val (screenW, screenH) = getScreenBounds()
        val avW = dp(wDp)
        val avH = dp(hDp)
        val ctrlH = controlsHeightPx()

        val maxX = max(dp(12), screenW - avW - dp(8))
        val minY = dp(42)
        val maxY = max(minY + 10, screenH - avH - ctrlH - dp(56))

        // Occasionally pick an edge spot so she can peek from the side!
        roamTargetX = if (Random.nextFloat() < 0.25f) {
            if (Random.nextBoolean()) 0f else maxX.toFloat()
        } else {
            Random.nextFloat() * maxX.toFloat()
        }
        roamTargetY = minY + Random.nextFloat() * (maxY - minY).toFloat()
        hasRoamTarget = true
    }

    private fun toggleAutoRoam() {
        isAutoRoamEnabled = !isAutoRoamEnabled
        getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_AUTO_ROAM, isAutoRoamEnabled)
            .apply()
        styleTabButton(walkTabBtn, isAutoRoamEnabled, "#0284C7", "#FFFFFF")
        walkTabBtn?.text = if (isAutoRoamEnabled) "Walk ON" else "Walk"
        mainHandler.removeCallbacks(roamRunnable)
        if (isAutoRoamEnabled) {
            roamPauseTicks = 0
            pickRandomRoamDestination()
            mainHandler.post(roamRunnable)
        } else {
            hasRoamTarget = false
            lastWalkDirSent = 0
            sendJsCommand("setWalkDir", "0")
        }
    }

    private fun stepRandomRoam() {
        if (roamPauseTicks > 0) {
            roamPauseTicks--
            if (lastWalkDirSent != 0) {
                lastWalkDirSent = 0
                sendJsCommand("setWalkDir", "0")
            }
            if (roamPauseTicks == 0) {
                pickRandomRoamDestination()
            }
            return
        }

        if (!hasRoamTarget) {
            pickRandomRoamDestination()
        }

        val dx = roamTargetX - anchorX
        val dy = roamTargetY - anchorY
        val dist = hypot(dx, dy)

        if (dist < 10f) {
            // Arrived at random spot! Stop, stand nicely, and do a random cute action!
            anchorX = roamTargetX
            anchorY = roamTargetY
            syncWindowPositionsAndSizes()
            lastWalkDirSent = 0
            sendJsCommand("setWalkDir", "0")
            hasRoamTarget = false
            val (screenW, _) = getScreenBounds()
            val nearEdge = anchorX <= dp(24) || anchorX >= screenW - dp(overlayDimensionsDp(activeSize).first + 32)
            val action = if (nearEdge && Random.nextFloat() < 0.42f) {
                "peek"
            } else {
                randomIdleActions[Random.nextInt(randomIdleActions.size)]
            }
            roamPauseTicks = when (action) {
                "sit", "sleepy" -> Random.nextInt(130, 210) // ~7.8s - 12.6s peaceful sit or dizzy sleepyhead
                "hair_touch" -> Random.nextInt(155, 215) // ~9.3s - 12.9s slow standing hair touch
                "curious_lean" -> Random.nextInt(155, 205) // ~9.3s - 12.3s curious lean-in inspect
                "curtsy" -> Random.nextInt(145, 195) // ~8.7s - 11.7s polite skirt curtsy
                "shy_hand" -> Random.nextInt(210, 260) // ~12.6s - 15.6s full look-down -> front -> shy -> hand sequence
                else -> Random.nextInt(90, 145) // ~5.4s - 8.7s calm pause
            }
            sendJsCommand("randomAction", action)
            return
        }

        // Slow, gentle natural walking speed (60ms tick rate = low Binder/SurfaceFlinger load)
        val stepPx = (1.6f * resources.displayMetrics.density).coerceIn(2.0f, 5.2f)
        val moveX = (dx / dist) * stepPx
        val moveY = (dy / dist) * stepPx
        anchorX += moveX
        anchorY += moveY

        val desiredDir = if (dx >= 0f) 1 else -1
        if (desiredDir != lastWalkDirSent) {
            lastWalkDirSent = desiredDir
            sendJsCommand("setWalkDir", desiredDir.toString())
        }

        syncWindowPositionsAndSizes()
    }

    private fun notifyWebAudioDone() {
        isAudioPlaying = false
        webView?.evaluateJavascript(
            "window.onAndroidTtsDone && window.onAndroidTtsDone();",
            null
        )
        if (isListeningActive) {
            mainHandler.postDelayed({ startNativeListening() }, 450L)
        }
    }

    private fun playGeminiAudioBase64(base64Audio: String, mimeType: String) {
        if (isVoiceMuted || base64Audio.isBlank()) {
            notifyWebAudioDone()
            return
        }
        stopGeminiAudio()
        stopNativeListening()
        try {
            val clean = base64Audio.replace(Regex("^data:audio/[\\w.+-]+;base64,"), "")
            val bytes = Base64.decode(clean, Base64.DEFAULT)
            val ext = when {
                mimeType.contains("mpeg") || mimeType.contains("mp3") -> "mp3"
                mimeType.contains("ogg") -> "ogg"
                else -> "wav"
            }
            val tmpFile = File(cacheDir, "kira_studio_voice.$ext")
            FileOutputStream(tmpFile).use { fos ->
                fos.write(bytes)
                fos.flush()
            }

            val mp = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                setDataSource(tmpFile.absolutePath)
                setOnPreparedListener { player ->
                    isAudioPlaying = true
                    player.start()
                }
                setOnCompletionListener { player ->
                    player.release()
                    if (mediaPlayer === player) mediaPlayer = null
                    mainHandler.post { notifyWebAudioDone() }
                }
                setOnErrorListener { player, _, _ ->
                    player.release()
                    if (mediaPlayer === player) mediaPlayer = null
                    mainHandler.post { notifyWebAudioDone() }
                    true
                }
                prepareAsync()
            }
            mediaPlayer = mp
        } catch (_: Exception) {
            notifyWebAudioDone()
        }
    }

    private fun stopGeminiAudio() {
        isAudioPlaying = false
        try {
            mediaPlayer?.stop()
        } catch (_: Exception) {
        }
        try {
            mediaPlayer?.release()
        } catch (_: Exception) {
        }
        mediaPlayer = null
    }

    private fun ensureSpeechRecognizer(): SpeechRecognizer? {
        if (speechRecognizer != null) return speechRecognizer
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Toast.makeText(this, "Speech recognition not available on this phone.", Toast.LENGTH_SHORT).show()
            return null
        }
        val sr = SpeechRecognizer.createSpeechRecognizer(this)
        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                isRecognizerRunning = true
                speechRetryCount = 0
            }
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {
                isRecognizerRunning = false
            }
            override fun onError(error: Int) {
                isRecognizerRunning = false
                if (!isListeningActive || isAudioPlaying) return
                // Stop retrying on fatal permission / audio errors to prevent ANR/freeze loops
                if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ||
                    error == SpeechRecognizer.ERROR_AUDIO
                ) {
                    isListeningActive = false
                    styleTabButton(voiceTabBtn, false)
                    voiceTabBtn?.text = "Voice"
                    Toast.makeText(this@OverlayCompanionService, "Mic unavailable. Tap Voice again.", Toast.LENGTH_SHORT).show()
                    return
                }
                speechRetryCount++
                val delayMs = (1000L * speechRetryCount.coerceAtMost(5)).coerceAtMost(5000L)
                mainHandler.postDelayed({ startNativeListening() }, delayMs)
            }
            override fun onResults(results: Bundle?) {
                isRecognizerRunning = false
                val spoken = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
                if (!spoken.isNullOrEmpty()) {
                    val escaped = spoken
                        .replace("\\", "\\\\")
                        .replace("'", "\\'")
                        .replace("\n", " ")
                        .replace("\r", " ")
                    webView?.evaluateJavascript(
                        "window.onAndroidSpeechTranscript && window.onAndroidSpeechTranscript('$escaped');",
                        null
                    )
                } else if (isListeningActive && !isAudioPlaying) {
                    mainHandler.postDelayed({ startNativeListening() }, 700L)
                }
            }
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        speechRecognizer = sr
        return sr
    }

    private fun startNativeListening() {
        if (!isListeningActive || isAudioPlaying) return
        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasMic) {
            isListeningActive = false
            styleTabButton(voiceTabBtn, false)
            voiceTabBtn?.text = "Voice"
            Toast.makeText(this, "Allow Microphone permission in Kira Overlay app first.", Toast.LENGTH_SHORT).show()
            return
        }
        val sr = ensureSpeechRecognizer() ?: return
        if (isRecognizerRunning) return
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.US.toLanguageTag())
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        try {
            sr.startListening(intent)
        } catch (_: Exception) {
            isRecognizerRunning = false
        }
    }

    private fun stopNativeListening() {
        isRecognizerRunning = false
        try {
            speechRecognizer?.stopListening()
        } catch (_: Exception) {
        }
        try {
            speechRecognizer?.cancel()
        } catch (_: Exception) {
        }
    }

    private fun cycleOverlaySize() {
        activeSize = when (activeSize) {
            "small" -> "medium"
            "medium" -> "large"
            else -> "small"
        }
        getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(MainActivity.KEY_SIZE, activeSize)
            .apply()
        sizeTabBtn?.text = when (activeSize) {
            "small" -> "Size: S"
            "large" -> "Size: L"
            else -> "Size: M"
        }
        syncWindowPositionsAndSizes()
    }

    @SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
    private fun createOverlayWindows() {
        val (wDp, hDp) = overlayDimensionsDp(activeSize)
        val (screenW, screenH) = getScreenBounds()
        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        anchorX = prefs.getFloat(KEY_ANCHOR_X, (screenW - dp(wDp) - dp(16)).coerceAtLeast(0).toFloat())
        anchorY = prefs.getFloat(KEY_ANCHOR_Y, (screenH / 3f))

        // 1. WINDOW A: Transparent Avatar WebView (FLAG_NOT_TOUCHABLE by default)
        val aParams = WindowManager.LayoutParams(
            dp(wDp),
            dp(hDp),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = anchorX.toInt()
            y = anchorY.toInt() + dp(38)
            alpha = 1.0f
        }
        avatarParams = aParams

        val aContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            alpha = 1.0f
        }

        val wv = WebView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            alpha = 1.0f
            setLayerType(View.LAYER_TYPE_NONE, null)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                allowFileAccess = false
                allowContentAccess = false
            }
            addJavascriptInterface(AndroidBridge(), "KiraAndroid")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val target = request?.url ?: return false
                    return target.scheme != "https"
                }

                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val reqUrl = request?.url ?: return null
                    if (reqUrl.path == CUSTOM_VRM_WEB_PATH) {
                        val customFile = File(filesDir, MainActivity.CUSTOM_VRM_FILENAME)
                        if (customFile.exists() && customFile.isFile) {
                            return try {
                                val headers = mapOf(
                                    "Access-Control-Allow-Origin" to "*",
                                    "Cache-Control" to "no-store, max-age=0"
                                )
                                WebResourceResponse(
                                    "model/gltf-binary",
                                    null,
                                    200,
                                    "OK",
                                    headers,
                                    FileInputStream(customFile)
                                )
                            } catch (_: Exception) {
                                null
                            }
                        }
                    }
                    return super.shouldInterceptRequest(view, request)
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    request?.grant(request.resources)
                }
            }
        }

        aContainer.addView(
            wv,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        windowManager.addView(aContainer, aParams)
        avatarView = aContainer
        webView = wv

        // 2. WINDOW B: Compact Touchable Pill & Folding Tab Slot
        val cParams = WindowManager.LayoutParams(
            dp(wDp),
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = anchorX.toInt()
            y = anchorY.toInt()
        }
        controlsParams = cParams

        val cContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(Color.TRANSPARENT)
        }

        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(4), dp(8), dp(4))
            background = pillBackground("#EBFFFFFF", 20, "#CBD5E1")
        }

        // NO setOnClickListener on dragLabel! Unified touch listener handles BOTH tap (fold) and drag (exact X, Y)!
        val dragLabel = TextView(this).apply {
            text = "⋮⋮ Kira"
            textSize = 11.5f
            typeface = Typeface.DEFAULT_BOLD
            isSingleLine = true
            setTextColor(Color.parseColor("#0F172A"))
            setPadding(dp(4), dp(4), dp(8), dp(4))
        }
        bar.addView(dragLabel)

        val arrowBtn = TextView(this).apply {
            text = "▾"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#0284C7"))
            setPadding(dp(4), dp(2), dp(8), dp(2))
            setOnClickListener { toggleFoldSlot() }
        }
        foldArrowBtn = arrowBtn
        bar.addView(arrowBtn)

        val seePillBtn = TextView(this).apply {
            text = "See"
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            isSingleLine = true
            setTextColor(Color.WHITE)
            setPadding(dp(10), dp(4), dp(10), dp(4))
            background = pillBackground("#0284C7", 14, "#0284C7")
            setOnClickListener { captureRealScreenAndSend() }
        }
        bar.addView(seePillBtn)

        val closeBtn = TextView(this).apply {
            text = "✕"
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#E11D48"))
            setPadding(dp(10), dp(2), dp(4), dp(2))
            setOnClickListener { stopSelf() }
        }
        bar.addView(closeBtn)

        // Shared smooth drag/tap handler attached to BOTH dragLabel and bar!
        var startAnchorX = 0f
        var startAnchorY = 0f
        var touchStartX = 0f
        var touchStartY = 0f
        var didMove = false

        val dragTouchListener = View.OnTouchListener { v, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startAnchorX = anchorX
                    startAnchorY = anchorY
                    touchStartX = event.rawX
                    touchStartY = event.rawY
                    didMove = false
                    isUserDragging = true
                    v.parent?.requestDisallowInterceptTouchEvent(true)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - touchStartX
                    val dy = event.rawY - touchStartY
                    if (!didMove && hypot(dx, dy) > dp(6)) {
                        didMove = true
                    }
                    if (didMove) {
                        anchorX = startAnchorX + dx
                        anchorY = startAnchorY + dy
                        syncWindowPositionsAndSizes()
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    isUserDragging = false
                    if (didMove) {
                        // Save the exact spot the user placed her & pause briefly before roaming again!
                        saveAnchorPosition()
                        hasRoamTarget = false
                        roamPauseTicks = Random.nextInt(130, 220)
                        lastWalkDirSent = 0
                        sendJsCommand("setWalkDir", "0")
                    } else if (v === dragLabel || v === bar) {
                        toggleFoldSlot()
                    }
                    true
                }
                else -> false
            }
        }
        dragLabel.setOnTouchListener(dragTouchListener)
        bar.setOnTouchListener(dragTouchListener)

        val drawer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setPadding(dp(8), dp(8), dp(8), dp(8))
            background = pillBackground("#F2FFFFFF", 16, "#CBD5E1")
        }

        val row1 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        val row2 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }

        val btnParams = { marginEndDp: Int ->
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(marginEndDp)
            }
        }

        // Row 1: Voice | See | Walk | Chat
        val vBtn = makeTabButton("Voice") {
            isListeningActive = !isListeningActive
            styleTabButton(voiceTabBtn, isListeningActive, "#E11D48", "#FFFFFF")
            voiceTabBtn?.text = if (isListeningActive) "Mic ON" else "Voice"
            if (isListeningActive) {
                startNativeListening()
            } else {
                stopNativeListening()
            }
        }
        voiceTabBtn = vBtn

        val sBtn = makeTabButton("See", "#E0F2FE", "#0369A1", "#7DD3FC") {
            captureRealScreenAndSend()
        }

        val wBtn = makeTabButton(if (isAutoRoamEnabled) "Walk ON" else "Walk") {
            toggleAutoRoam()
        }
        styleTabButton(wBtn, isAutoRoamEnabled, "#0284C7", "#FFFFFF")
        walkTabBtn = wBtn

        val cBtn = makeTabButton("Chat") {
            isChatFocused = !isChatFocused
            styleTabButton(chatTabBtn, isChatFocused, "#0284C7", "#FFFFFF")
            applyAvatarFlags()
            sendJsCommand("toggleChat", if (isChatFocused) "1" else "0")
        }
        chatTabBtn = cBtn

        row1.addView(vBtn, btnParams(4))
        row1.addView(sBtn, btnParams(4))
        row1.addView(wBtn, btnParams(4))
        row1.addView(cBtn, btnParams(0))

        // Row 2: Sound | Tap: Pass/Pat | Size | Hide
        val sndBtn = makeTabButton("Sound", "#DCFCE7", "#166534", "#86EFAC") {
            isVoiceMuted = !isVoiceMuted
            if (isVoiceMuted) {
                stopGeminiAudio()
                soundTabBtn?.text = "Muted"
                styleTabButton(soundTabBtn, true, "#64748B", "#FFFFFF")
            } else {
                soundTabBtn?.text = "Sound"
                soundTabBtn?.background = pillBackground("#DCFCE7", 12, "#86EFAC")
                soundTabBtn?.setTextColor(Color.parseColor("#166534"))
            }
            sendJsCommand("setMuted", if (isVoiceMuted) "1" else "0")
        }
        soundTabBtn = sndBtn

        val tBtn = makeTabButton("Pass", "#DCFCE7", "#166534", "#86EFAC") {
            isAvatarTouchable = !isAvatarTouchable
            if (isAvatarTouchable) {
                tapModeTabBtn?.text = "Pat"
                styleTabButton(tapModeTabBtn, true, "#0284C7", "#FFFFFF")
                Toast.makeText(this, "Solid Pat mode: tap/rotate Kira", Toast.LENGTH_SHORT).show()
            } else {
                tapModeTabBtn?.text = "Pass"
                tapModeTabBtn?.background = pillBackground("#DCFCE7", 12, "#86EFAC")
                tapModeTabBtn?.setTextColor(Color.parseColor("#166534"))
                Toast.makeText(this, "Pass-through ON: background icons work", Toast.LENGTH_SHORT).show()
            }
            applyAvatarFlags()
        }
        tapModeTabBtn = tBtn

        val szBtn = makeTabButton(
            when (activeSize) {
                "small" -> "Size: S"
                "large" -> "Size: L"
                else -> "Size: M"
            }
        ) { cycleOverlaySize() }
        sizeTabBtn = szBtn

        val hBtn = makeTabButton("Hide") {
            isAvatarVisible = !isAvatarVisible
            hideTabBtn?.text = if (isAvatarVisible) "Hide" else "Show"
            styleTabButton(hideTabBtn, !isAvatarVisible, "#0F172A", "#FFFFFF")
            if (isAvatarVisible) {
                webView?.onResume()
                webView?.resumeTimers()
            } else {
                if (isChatFocused) {
                    isChatFocused = false
                    styleTabButton(chatTabBtn, false)
                    applyAvatarFlags()
                    sendJsCommand("toggleChat", "0")
                }
                webView?.onPause()
                webView?.pauseTimers()
            }
            syncWindowPositionsAndSizes()
        }
        hideTabBtn = hBtn

        row2.addView(sndBtn, btnParams(4))
        row2.addView(tBtn, btnParams(4))
        row2.addView(szBtn, btnParams(4))
        row2.addView(hBtn, btnParams(0))

        drawer.addView(
            row1,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(6) }
        )
        drawer.addView(
            row2,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        )
        foldDrawer = drawer

        cContainer.addView(
            bar,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(34)
            ).apply { bottomMargin = dp(4) }
        )
        cContainer.addView(
            drawer,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        )

        windowManager.addView(cContainer, cParams)
        controlsView = cContainer

        syncWindowPositionsAndSizes()
        loadOverlayUrl()

        // Start lively autonomous roaming loop immediately if Walk is enabled!
        if (isAutoRoamEnabled) {
            pickRandomRoamDestination()
            mainHandler.postDelayed(roamRunnable, 1200L)
        }
    }

    private fun effectiveVrmMode(): String {
        if (activeVrmMode == "custom" && !File(filesDir, MainActivity.CUSTOM_VRM_FILENAME).exists()) {
            return "default"
        }
        return activeVrmMode
    }

    private fun resolveVrmUrlForJs(): String {
        return when (effectiveVrmMode()) {
            "custom" -> "$CUSTOM_VRM_WEB_PATH?v=${if (activeVrmVersion > 0L) activeVrmVersion else System.currentTimeMillis()}"
            "preset_b" -> "/avatar_b.vrm"
            "preset_a" -> "/avatar.vrm"
            else -> "/avatar_c.vrm"
        }
    }

    private fun syncVrmToWebView() {
        val nextUrl = resolveVrmUrlForJs()
        sendJsCommand("setVrmUrl", nextUrl)
    }

    private fun loadOverlayUrl() {
        val base = activeUrl.trimEnd('/')
        val mode = effectiveVrmMode()
        val builder = Uri.parse(base)
            .buildUpon()
            .appendQueryParameter("overlay", "true")
            .appendQueryParameter("vrm", mode)
        if (mode == "custom") {
            builder.appendQueryParameter("v", (if (activeVrmVersion > 0L) activeVrmVersion else System.currentTimeMillis()).toString())
        }
        webView?.loadUrl(builder.build().toString())
    }

    private fun captureRealScreenAndSend() {
        val projection = mediaProjection
        if (projection == null) {
            Toast.makeText(
                this,
                "Open Kira Overlay app and tap 'Allow See Screen' first.",
                Toast.LENGTH_SHORT
            ).show()
            return
        }
        if (isCaptureInFlight) return
        isCaptureInFlight = true

        avatarView?.visibility = View.INVISIBLE
        controlsView?.visibility = View.INVISIBLE
        mainHandler.postDelayed({
            try {
                val metrics = resources.displayMetrics
                val maxCapW = 384
                val scaleRatio = (maxCapW.toFloat() / metrics.widthPixels.toFloat()).coerceAtMost(0.5f)
                val capW = (metrics.widthPixels * scaleRatio).toInt().coerceAtLeast(240)
                val capH = (metrics.heightPixels * scaleRatio).toInt().coerceAtLeast(420)
                val reader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2)
                imageReader = reader
                virtualDisplay = projection.createVirtualDisplay(
                    "KiraScreenPeek",
                    capW,
                    capH,
                    metrics.densityDpi,
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                    reader.surface,
                    null,
                    mainHandler
                )

                mainHandler.postDelayed({
                    val image = reader.acquireLatestImage()
                    var base64Jpeg: String? = null
                    if (image != null) {
                        try {
                            val plane = image.planes[0]
                            val buffer = plane.buffer
                            val pixelStride = plane.pixelStride
                            val rowStride = plane.rowStride
                            val rowPadding = rowStride - pixelStride * capW
                            val bitmap = Bitmap.createBitmap(
                                capW + rowPadding / pixelStride,
                                capH,
                                Bitmap.Config.ARGB_8888
                            )
                            bitmap.copyPixelsFromBuffer(buffer)
                            val cropped = Bitmap.createBitmap(bitmap, 0, 0, capW, capH)
                            val out = ByteArrayOutputStream()
                            cropped.compress(Bitmap.CompressFormat.JPEG, 52, out)
                            base64Jpeg = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                            cropped.recycle()
                            bitmap.recycle()
                        } finally {
                            image.close()
                        }
                    }

                    virtualDisplay?.release()
                    virtualDisplay = null
                    imageReader?.close()
                    imageReader = null

                    if (isAvatarVisible) avatarView?.visibility = View.VISIBLE
                    controlsView?.visibility = View.VISIBLE
                    isCaptureInFlight = false

                    if (!base64Jpeg.isNullOrBlank()) {
                        val js = "window.onAndroidScreenCapture && window.onAndroidScreenCapture('$base64Jpeg');"
                        webView?.evaluateJavascript(js, null)
                    } else {
                        Toast.makeText(this, "Could not capture screen. Try again.", Toast.LENGTH_SHORT).show()
                    }
                }, 85)
            } catch (_: Exception) {
                if (isAvatarVisible) avatarView?.visibility = View.VISIBLE
                controlsView?.visibility = View.VISIBLE
                isCaptureInFlight = false
                Toast.makeText(this, "Screen capture unavailable right now.", Toast.LENGTH_SHORT).show()
            }
        }, 55)
    }

    private fun releaseProjection() {
        virtualDisplay?.release()
        virtualDisplay = null
        imageReader?.close()
        imageReader = null
        mediaProjection?.stop()
        mediaProjection = null
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notif_channel_name),
                NotificationManager.IMPORTANCE_LOW
            )
            val mgr = getSystemService(NotificationManager::class.java)
            mgr.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val openAppIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val seeIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, OverlayCompanionService::class.java).apply { action = ACTION_SEE_SCREEN },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val walkIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, OverlayCompanionService::class.java).apply { action = ACTION_TOGGLE_ROAM },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this,
            3,
            Intent(this, OverlayCompanionService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_kira)
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(getString(R.string.notif_text))
            .setContentIntent(openAppIntent)
            .addAction(0, "See", seeIntent)
            .addAction(0, "Walk", walkIntent)
            .addAction(0, "Stop", stopIntent)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(roamRunnable)
        isListeningActive = false
        stopNativeListening()
        try {
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = null
        stopGeminiAudio()
        releaseProjection()
        webView?.destroy()
        webView = null
        avatarView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        controlsView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        avatarView = null
        controlsView = null
        isServiceRunning = false
        super.onDestroy()
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun requestSeeScreen() {
            mainHandler.post { captureRealScreenAndSend() }
        }

        @JavascriptInterface
        fun hideOverlay() {
            mainHandler.post { stopSelf() }
        }

        @JavascriptInterface
        fun playAudioBase64(base64Audio: String, mimeType: String) {
            mainHandler.post { playGeminiAudioBase64(base64Audio, mimeType) }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            mainHandler.post { stopGeminiAudio() }
        }

        @JavascriptInterface
        fun setListening(enabled: Boolean) {
            mainHandler.post {
                isListeningActive = enabled
                styleTabButton(voiceTabBtn, enabled, "#E11D48", "#FFFFFF")
                voiceTabBtn?.text = if (enabled) "Mic ON" else "Voice"
                if (enabled) startNativeListening() else stopNativeListening()
            }
        }

        @JavascriptInterface
        fun setFocusEnabled(enabled: Boolean) {
            mainHandler.post {
                isChatFocused = enabled
                styleTabButton(chatTabBtn, enabled, "#0284C7", "#FFFFFF")
                applyAvatarFlags()
            }
        }
    }

    companion object {
        @Volatile
        var isServiceRunning = false
        const val CUSTOM_VRM_WEB_PATH = "/__kira_local__/custom.vrm"
        const val CHANNEL_ID = "kira_overlay_channel"
        const val NOTIF_ID = 7001
        const val KEY_AUTO_ROAM = "auto_roam_enabled"
        const val KEY_ANCHOR_X = "anchor_x"
        const val KEY_ANCHOR_Y = "anchor_y"
        const val ACTION_START = "com.kira.overlay.ACTION_START"
        const val ACTION_STOP = "com.kira.overlay.ACTION_STOP"
        const val ACTION_SEE_SCREEN = "com.kira.overlay.ACTION_SEE_SCREEN"
        const val ACTION_TOGGLE_ROAM = "com.kira.overlay.ACTION_TOGGLE_ROAM"
        const val ACTION_UPDATE_VRM = "com.kira.overlay.ACTION_UPDATE_VRM"
        const val EXTRA_URL = "extra_url"
        const val EXTRA_SIZE = "extra_size"
        const val EXTRA_VRM_MODE = "extra_vrm_mode"
        const val EXTRA_VRM_VER = "extra_vrm_ver"
        const val EXTRA_PROJECTION_CODE = "extra_projection_code"
        const val EXTRA_PROJECTION_DATA = "extra_projection_data"
    }
}

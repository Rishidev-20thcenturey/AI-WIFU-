package com.kira.overlay

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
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
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.io.ByteArrayOutputStream
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.random.Random

class OverlayCompanionService : Service(), TextToSpeech.OnInitListener {

    private lateinit var windowManager: WindowManager
    private var rootView: LinearLayout? = null
    private var webView: WebView? = null
    private var webViewWrapper: FrameLayout? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private var foldDrawer: LinearLayout? = null
    private var foldArrowBtn: TextView? = null
    private var voiceTabBtn: TextView? = null
    private var walkTabBtn: TextView? = null
    private var chatTabBtn: TextView? = null
    private var soundTabBtn: TextView? = null
    private var sizeTabBtn: TextView? = null
    private var hideTabBtn: TextView? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null

    private var tts: TextToSpeech? = null
    private var isTtsReady = false

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeUrl: String = MainActivity.DEFAULT_APP_URL
    private var activeSize: String = "medium"
    private var isCaptureInFlight = false
    private var isAvatarVisible = true
    private var isSlotUnfolded = false
    private var isAutoRoamEnabled = false // OFF by default — toggled from the folding slot!
    private var isChatFocused = false
    private var isVoiceMuted = false
    private var isListeningActive = false
    private var isUserDragging = false

    // Free autonomous roaming state
    private var roamVx = 2.6f
    private var roamVy = 0.7f
    private var roamPauseTicks = 0
    private var lastWalkDirSent = 0
    private val roamRunnable = object : Runnable {
        override fun run() {
            if (isAutoRoamEnabled && isAvatarVisible && !isUserDragging && !isChatFocused) {
                stepAutoRoam()
            }
            if (isAutoRoamEnabled) {
                mainHandler.postDelayed(this, 33L)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        createNotificationChannel()
        tts = TextToSpeech(this, this)
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val engine = tts ?: return
            val langResult = engine.setLanguage(Locale.US)
            if (langResult != TextToSpeech.LANG_MISSING_DATA &&
                langResult != TextToSpeech.LANG_NOT_SUPPORTED
            ) {
                engine.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                engine.setPitch(1.26f)
                engine.setSpeechRate(1.04f)
                // Prefer natural female English voice when available on device
                try {
                    val preferred = engine.voices?.firstOrNull { v ->
                        val n = v.name.lowercase(Locale.US)
                        v.locale.language == "en" && !v.isNetworkConnectionRequired &&
                            (n.contains("female") || n.contains("sfg") || n.contains("tpf") || n.contains("iob"))
                    }
                    if (preferred != null) {
                        engine.voice = preferred
                    }
                } catch (_: Exception) {
                }
                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        mainHandler.post {
                            webView?.evaluateJavascript(
                                "window.onAndroidTtsDone && window.onAndroidTtsDone();",
                                null
                            )
                        }
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        mainHandler.post {
                            webView?.evaluateJavascript(
                                "window.onAndroidTtsDone && window.onAndroidTtsDone();",
                                null
                            )
                        }
                    }
                })
                isTtsReady = true
            }
        }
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
        }

        val providedUrl = intent?.getStringExtra(EXTRA_URL)
        if (!providedUrl.isNullOrBlank()) activeUrl = providedUrl

        val providedSize = intent?.getStringExtra(EXTRA_SIZE)
        if (!providedSize.isNullOrBlank()) activeSize = providedSize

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
            val fgsType = if (hasProjection) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIF_ID, notification, fgsType)
        } else {
            startForeground(NOTIF_ID, notification)
        }

        if (hasProjection && projData != null) {
            initMediaProjection(projCode, projData)
        }

        if (rootView == null) {
            createOverlayWindow()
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

    private fun dp(value: Int): Int {
        return (value * resources.displayMetrics.density).toInt()
    }

    private fun overlayDimensionsDp(size: String): Pair<Int, Int> {
        return when (size) {
            "small" -> 185 to 255
            "large" -> 285 to 410
            else -> 235 to 335
        }
    }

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
            setPadding(dp(6), dp(7), dp(6), dp(7))
            background = pillBackground(bgHex, 12, strokeHex)
            setOnClickListener { onClick() }
        }
    }

    private fun styleTabButton(btn: TextView?, active: Boolean, activeBg: String = "#0284C7", activeText: String = "#FFFFFF") {
        btn ?: return
        if (active) {
            btn.background = pillBackground(activeBg, 12, activeBg)
            btn.setTextColor(Color.parseColor(activeText))
        } else {
            btn.background = pillBackground("#F1F5F9", 12, "#CBD5E1")
            btn.setTextColor(Color.parseColor("#0F172A"))
        }
    }

    private fun updateWindowHeightAndWidth() {
        val lp = layoutParams ?: return
        val root = rootView ?: return
        val (wDp, hDp) = overlayDimensionsDp(activeSize)
        val drawerH = if (isSlotUnfolded) dp(82) else 0
        val avatarH = if (isAvatarVisible) dp(hDp) else 0
        val desiredW = if (isSlotUnfolded) max(dp(wDp), dp(256)) else dp(wDp)

        lp.width = desiredW
        lp.height = dp(38) + drawerH + avatarH

        val maxX = (resources.displayMetrics.widthPixels - lp.width).coerceAtLeast(0)
        val maxY = (resources.displayMetrics.heightPixels - lp.height).coerceAtLeast(0)
        lp.x = lp.x.coerceIn(0, maxX)
        lp.y = lp.y.coerceIn(0, maxY)

        webViewWrapper?.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            if (isAvatarVisible) dp(hDp) else 0
        )

        try {
            windowManager.updateViewLayout(root, lp)
        } catch (_: Exception) {
        }
    }

    private fun updateKeyboardFocusable(focusable: Boolean) {
        val lp = layoutParams ?: return
        val root = rootView ?: return
        val baseFlags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
        lp.flags = if (focusable) {
            baseFlags
        } else {
            baseFlags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        }
        try {
            windowManager.updateViewLayout(root, lp)
        } catch (_: Exception) {
        }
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
        updateWindowHeightAndWidth()
    }

    private fun toggleAutoRoam() {
        isAutoRoamEnabled = !isAutoRoamEnabled
        styleTabButton(walkTabBtn, isAutoRoamEnabled, "#0284C7", "#FFFFFF")
        walkTabBtn?.text = if (isAutoRoamEnabled) "Walk ON" else "Walk"
        mainHandler.removeCallbacks(roamRunnable)
        if (isAutoRoamEnabled) {
            roamPauseTicks = 0
            roamVx = if (Random.nextBoolean()) 2.8f else -2.8f
            roamVy = (Random.nextFloat() - 0.5f) * 1.4f
            mainHandler.post(roamRunnable)
            sendJsCommand("setWalkDir", if (roamVx >= 0f) "1" else "-1")
            lastWalkDirSent = if (roamVx >= 0f) 1 else -1
        } else {
            sendJsCommand("setWalkDir", "0")
            lastWalkDirSent = 0
        }
    }

    private fun stepAutoRoam() {
        val lp = layoutParams ?: return
        val root = rootView ?: return
        val metrics = resources.displayMetrics
        val maxX = max(0, metrics.widthPixels - lp.width)
        val topPad = dp(36)
        val botPad = dp(90)
        val maxY = max(topPad, metrics.heightPixels - lp.height - botPad)

        if (roamPauseTicks > 0) {
            roamPauseTicks--
            if (lastWalkDirSent != 0) {
                lastWalkDirSent = 0
                sendJsCommand("setWalkDir", "0")
            }
            return
        }

        // Occasional playful pause to glance around
        if (Random.nextInt(1000) < 6) {
            roamPauseTicks = Random.nextInt(45, 95)
            return
        }

        var nextX = lp.x + roamVx
        var nextY = lp.y + roamVy

        if (nextX <= 0f) {
            nextX = 0f
            roamVx = abs(roamVx)
        } else if (nextX >= maxX.toFloat()) {
            nextX = maxX.toFloat()
            roamVx = -abs(roamVx)
        }

        if (nextY <= topPad.toFloat()) {
            nextY = topPad.toFloat()
            roamVy = abs(roamVy)
        } else if (nextY >= maxY.toFloat()) {
            nextY = maxY.toFloat()
            roamVy = -abs(roamVy)
        }

        lp.x = nextX.toInt()
        lp.y = nextY.toInt()

        val desiredDir = if (roamVx >= 0f) 1 else -1
        if (desiredDir != lastWalkDirSent) {
            lastWalkDirSent = desiredDir
            sendJsCommand("setWalkDir", desiredDir.toString())
        }

        try {
            windowManager.updateViewLayout(root, lp)
        } catch (_: Exception) {
        }
    }

    private fun speakNativeTts(text: String) {
        if (isVoiceMuted) return
        val clean = text
            .replace(Regex("[*_`~#]"), "")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (clean.isEmpty()) return
        val engine = tts
        if (engine != null && isTtsReady) {
            engine.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "kira_${System.currentTimeMillis()}")
        }
    }

    private fun stopNativeTts() {
        try {
            tts?.stop()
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
        val label = when (activeSize) {
            "small" -> "Size: S"
            "large" -> "Size: L"
            else -> "Size: M"
        }
        sizeTabBtn?.text = label
        updateWindowHeightAndWidth()
    }

    private fun openFullWebApp() {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(activeUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: Exception) {
            Toast.makeText(this, "Could not open browser.", Toast.LENGTH_SHORT).show()
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
    private fun createOverlayWindow() {
        val (wDp, hDp) = overlayDimensionsDp(activeSize)
        val metrics: DisplayMetrics = resources.displayMetrics

        val params = WindowManager.LayoutParams(
            dp(wDp),
            dp(hDp) + dp(38),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = (metrics.widthPixels - dp(wDp) - dp(12)).coerceAtLeast(0)
            y = (metrics.heightPixels / 3)
        }
        layoutParams = params

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.TRANSPARENT)
        }

        // Top compact draggable pill bar: [⋮⋮ Kira | ▾ | See | ✕]
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(4), dp(8), dp(4))
            background = pillBackground("#EBFFFFFF", 20, "#CBD5E1")
        }

        val dragLabel = TextView(this).apply {
            text = "⋮⋮ Kira"
            textSize = 11.5f
            typeface = Typeface.DEFAULT_BOLD
            isSingleLine = true
            setTextColor(Color.parseColor("#0F172A"))
            setPadding(dp(2), dp(2), dp(8), dp(2))
            setOnClickListener { toggleFoldSlot() }
        }
        bar.addView(dragLabel)

        val arrowBtn = TextView(this).apply {
            text = "▾"
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#0284C7"))
            setPadding(dp(6), dp(2), dp(8), dp(2))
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

        // Dragging the top pill moves Kira freely across the real Android screen
        var initialX = 0
        var initialY = 0
        var touchStartX = 0f
        var touchStartY = 0f
        var dragged = false
        bar.setOnTouchListener { _, event ->
            val lp = layoutParams ?: return@setOnTouchListener false
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = lp.x
                    initialY = lp.y
                    touchStartX = event.rawX
                    touchStartY = event.rawY
                    dragged = false
                    isUserDragging = true
                    false
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchStartX).toInt()
                    val dy = (event.rawY - touchStartY).toInt()
                    if (abs(dx) > 6 || abs(dy) > 6) {
                        dragged = true
                        val maxX = max(0, resources.displayMetrics.widthPixels - lp.width)
                        val maxY = max(0, resources.displayMetrics.heightPixels - dp(48))
                        lp.x = min(maxX, max(0, initialX + dx))
                        lp.y = min(maxY, max(0, initialY + dy))
                        windowManager.updateViewLayout(container, lp)
                        true
                    } else {
                        false
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    isUserDragging = false
                    dragged
                }
                else -> false
            }
        }

        // Unfoldable 2-Row Folding Tab Slot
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
                sendJsCommand("testVoice")
            } else {
                sendJsCommand("toggleListen")
            }
        }
        voiceTabBtn = vBtn

        val sBtn = makeTabButton("See", "#E0F2FE", "#0369A1", "#7DD3FC") {
            captureRealScreenAndSend()
        }

        val wBtn = makeTabButton("Walk") {
            toggleAutoRoam()
        }
        walkTabBtn = wBtn

        val cBtn = makeTabButton("Chat") {
            isChatFocused = !isChatFocused
            styleTabButton(chatTabBtn, isChatFocused, "#0284C7", "#FFFFFF")
            updateKeyboardFocusable(isChatFocused)
            sendJsCommand("toggleChat", if (isChatFocused) "1" else "0")
        }
        chatTabBtn = cBtn

        row1.addView(vBtn, btnParams(4))
        row1.addView(sBtn, btnParams(4))
        row1.addView(wBtn, btnParams(4))
        row1.addView(cBtn, btnParams(0))

        // Row 2: Sound | Size | App | Hide
        val sndBtn = makeTabButton("Sound", "#DCFCE7", "#166534", "#86EFAC") {
            isVoiceMuted = !isVoiceMuted
            if (isVoiceMuted) {
                stopNativeTts()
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

        val sizeLabel = when (activeSize) {
            "small" -> "Size: S"
            "large" -> "Size: L"
            else -> "Size: M"
        }
        val szBtn = makeTabButton(sizeLabel) { cycleOverlaySize() }
        sizeTabBtn = szBtn

        val appBtn = makeTabButton("App") { openFullWebApp() }

        val hBtn = makeTabButton("Hide") {
            isAvatarVisible = !isAvatarVisible
            webView?.visibility = if (isAvatarVisible) View.VISIBLE else View.GONE
            hideTabBtn?.text = if (isAvatarVisible) "Hide" else "Show"
            styleTabButton(hideTabBtn, !isAvatarVisible, "#0F172A", "#FFFFFF")
            if (!isAvatarVisible && isChatFocused) {
                isChatFocused = false
                styleTabButton(chatTabBtn, false)
                updateKeyboardFocusable(false)
                sendJsCommand("toggleChat", "0")
            }
            updateWindowHeightAndWidth()
        }
        hideTabBtn = hBtn

        row2.addView(sndBtn, btnParams(4))
        row2.addView(szBtn, btnParams(4))
        row2.addView(appBtn, btnParams(4))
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

        val wvWrapper = FrameLayout(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
        }
        webViewWrapper = wvWrapper

        val wv = WebView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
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
                    request: android.webkit.WebResourceRequest?
                ): Boolean {
                    val target = request?.url ?: return false
                    return target.scheme != "https"
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    request?.grant(request.resources)
                }
            }
        }

        wvWrapper.addView(
            wv,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        container.addView(
            bar,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(34)
            ).apply {
                gravity = Gravity.CENTER_HORIZONTAL
                bottomMargin = dp(4)
            }
        )
        container.addView(
            drawer,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(4)
            }
        )
        container.addView(
            wvWrapper,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(hDp)
            )
        )

        windowManager.addView(container, params)
        rootView = container
        webView = wv
        loadOverlayUrl()
    }

    private fun loadOverlayUrl() {
        val base = activeUrl.trimEnd('/')
        val overlayUrl = Uri.parse(base)
            .buildUpon()
            .appendQueryParameter("overlay", "true")
            .build()
            .toString()
        webView?.loadUrl(overlayUrl)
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

        rootView?.visibility = View.INVISIBLE
        mainHandler.postDelayed({
            try {
                val metrics = resources.displayMetrics
                val capW = (metrics.widthPixels / 2).coerceAtLeast(360)
                val capH = (metrics.heightPixels / 2).coerceAtLeast(640)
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
                            cropped.compress(Bitmap.CompressFormat.JPEG, 70, out)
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

                    rootView?.visibility = View.VISIBLE
                    isCaptureInFlight = false

                    if (!base64Jpeg.isNullOrBlank()) {
                        val js = "window.onAndroidScreenCapture && window.onAndroidScreenCapture('$base64Jpeg');"
                        webView?.evaluateJavascript(js, null)
                    } else {
                        Toast.makeText(this, "Could not capture screen. Try again.", Toast.LENGTH_SHORT).show()
                    }
                }, 140)
            } catch (_: Exception) {
                rootView?.visibility = View.VISIBLE
                isCaptureInFlight = false
                Toast.makeText(this, "Screen capture unavailable right now.", Toast.LENGTH_SHORT).show()
            }
        }, 110)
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
        stopNativeTts()
        tts?.shutdown()
        tts = null
        releaseProjection()
        webView?.destroy()
        webView = null
        rootView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        rootView = null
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
        fun speakText(text: String) {
            mainHandler.post { speakNativeTts(text) }
        }

        @JavascriptInterface
        fun stopSpeaking() {
            mainHandler.post { stopNativeTts() }
        }

        @JavascriptInterface
        fun setFocusEnabled(enabled: Boolean) {
            mainHandler.post {
                isChatFocused = enabled
                styleTabButton(chatTabBtn, enabled, "#0284C7", "#FFFFFF")
                updateKeyboardFocusable(enabled)
            }
        }
    }

    companion object {
        const val CHANNEL_ID = "kira_overlay_channel"
        const val NOTIF_ID = 7001
        const val ACTION_START = "com.kira.overlay.ACTION_START"
        const val ACTION_STOP = "com.kira.overlay.ACTION_STOP"
        const val ACTION_SEE_SCREEN = "com.kira.overlay.ACTION_SEE_SCREEN"
        const val ACTION_TOGGLE_ROAM = "com.kira.overlay.ACTION_TOGGLE_ROAM"
        const val EXTRA_URL = "extra_url"
        const val EXTRA_SIZE = "extra_size"
        const val EXTRA_PROJECTION_CODE = "extra_projection_code"
        const val EXTRA_PROJECTION_DATA = "extra_projection_data"
    }
}

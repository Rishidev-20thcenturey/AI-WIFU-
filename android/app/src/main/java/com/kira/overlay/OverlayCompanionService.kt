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
import android.graphics.drawable.GradientDrawable
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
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
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.io.ByteArrayOutputStream
import kotlin.math.abs

class OverlayCompanionService : Service() {

    private lateinit var windowManager: WindowManager
    private var rootView: LinearLayout? = null
    private var webView: WebView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private var controlsRow: LinearLayout? = null

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeUrl: String = MainActivity.DEFAULT_APP_URL
    private var activeSize: String = "medium"
    private var isCaptureInFlight = false
    private var isControlsExpanded = true

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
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
            "small" -> 170 to 250
            "large" -> 270 to 400
            else -> 220 to 320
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

        // Compact draggable pill toolbar sitting directly above Kira
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(4), dp(6), dp(4))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#E6FFFFFF"))
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), Color.parseColor("#CBD5E1"))
            }
        }

        val dragLabel = TextView(this).apply {
            text = "⋮⋮ Kira"
            textSize = 11f
            setTextColor(Color.parseColor("#0F172A"))
            setPadding(dp(4), dp(2), dp(8), dp(2))
        }
        bar.addView(dragLabel)

        val btnGroup = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        val seeBtn = TextView(this).apply {
            text = "See"
            textSize = 11f
            setTextColor(Color.WHITE)
            setPadding(dp(8), dp(4), dp(8), dp(4))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#0284C7"))
                cornerRadius = dp(12).toFloat()
            }
            setOnClickListener { captureRealScreenAndSend() }
        }
        btnGroup.addView(seeBtn)

        val toggleBtn = TextView(this).apply {
            text = "−"
            textSize = 13f
            setTextColor(Color.parseColor("#334155"))
            setPadding(dp(10), dp(2), dp(6), dp(2))
            setOnClickListener {
                isControlsExpanded = !isControlsExpanded
                webView?.visibility = if (isControlsExpanded) View.VISIBLE else View.GONE
                text = if (isControlsExpanded) "−" else "+"
                layoutParams?.let { lp ->
                    lp.height = if (isControlsExpanded) dp(hDp) + dp(38) else dp(38)
                    windowManager.updateViewLayout(container, lp)
                }
            }
        }
        btnGroup.addView(toggleBtn)

        val closeBtn = TextView(this).apply {
            text = "✕"
            textSize = 12f
            setTextColor(Color.parseColor("#E11D48"))
            setPadding(dp(6), dp(2), dp(6), dp(2))
            setOnClickListener { stopSelf() }
        }
        btnGroup.addView(closeBtn)

        bar.addView(btnGroup)
        controlsRow = bar

        // Dragging the pill bar moves Kira smoothly anywhere over the real Android screen
        var initialX = 0
        var initialY = 0
        var touchStartX = 0f
        var touchStartY = 0f
        bar.setOnTouchListener { _, event ->
            val lp = layoutParams ?: return@setOnTouchListener false
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = lp.x
                    initialY = lp.y
                    touchStartX = event.rawX
                    touchStartY = event.rawY
                    false
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchStartX).toInt()
                    val dy = (event.rawY - touchStartY).toInt()
                    if (abs(dx) > 4 || abs(dy) > 4) {
                        lp.x = (initialX + dx).coerceIn(0, (resources.displayMetrics.widthPixels - dp(80)).coerceAtLeast(0))
                        lp.y = (initialY + dy).coerceIn(0, (resources.displayMetrics.heightPixels - dp(48)).coerceAtLeast(0))
                        windowManager.updateViewLayout(container, lp)
                        true
                    } else {
                        false
                    }
                }
                else -> false
            }
        }

        val wvWrapper = FrameLayout(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
        }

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
                override fun shouldOverrideUrlLoading(view: WebView?, request: android.webkit.WebResourceRequest?): Boolean {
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

        // Hide Kira briefly so she sees what's behind her without capturing herself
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
        val stopIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, OverlayCompanionService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_kira)
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(getString(R.string.notif_text))
            .setContentIntent(openAppIntent)
            .addAction(0, "See Screen", seeIntent)
            .addAction(0, "Stop", stopIntent)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    override fun onDestroy() {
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
    }

    companion object {
        const val CHANNEL_ID = "kira_overlay_channel"
        const val NOTIF_ID = 7001
        const val ACTION_START = "com.kira.overlay.ACTION_START"
        const val ACTION_STOP = "com.kira.overlay.ACTION_STOP"
        const val ACTION_SEE_SCREEN = "com.kira.overlay.ACTION_SEE_SCREEN"
        const val EXTRA_URL = "extra_url"
        const val EXTRA_SIZE = "extra_size"
        const val EXTRA_PROJECTION_CODE = "extra_projection_code"
        const val EXTRA_PROJECTION_DATA = "extra_projection_data"
    }
}

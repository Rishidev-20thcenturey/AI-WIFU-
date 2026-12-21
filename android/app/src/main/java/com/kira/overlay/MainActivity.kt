package com.kira.overlay

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var urlInput: EditText
    private lateinit var sizeGroup: RadioGroup
    private lateinit var statusText: TextView

    private var projectionResultCode: Int = Activity.RESULT_CANCELED
    private var projectionData: Intent? = null

    private val overlayPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        updateStatus()
    }

    private val screenCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            projectionResultCode = result.resultCode
            projectionData = result.data
            Toast.makeText(this, "Screen view ready! Tap Start Kira Overlay.", Toast.LENGTH_SHORT).show()
        } else {
            Toast.makeText(this, "Screen capture skipped. Overlay still works!", Toast.LENGTH_SHORT).show()
        }
        updateStatus()
    }

    private val runtimePermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        updateStatus()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        urlInput = findViewById(R.id.urlInput)
        sizeGroup = findViewById(R.id.sizeGroup)
        statusText = findViewById(R.id.statusText)

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        urlInput.setText(prefs.getString(KEY_URL, DEFAULT_APP_URL) ?: DEFAULT_APP_URL)

        when (prefs.getString(KEY_SIZE, "medium")) {
            "small" -> sizeGroup.check(R.id.sizeSmall)
            "large" -> sizeGroup.check(R.id.sizeLarge)
            else -> sizeGroup.check(R.id.sizeMedium)
        }

        findViewById<Button>(R.id.btnOverlayPermission).setOnClickListener {
            requestOverlayPermission()
        }

        findViewById<Button>(R.id.btnScreenPermission).setOnClickListener {
            val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            screenCaptureLauncher.launch(mgr.createScreenCaptureIntent())
        }

        findViewById<Button>(R.id.btnStartOverlay).setOnClickListener {
            startOverlay()
        }

        findViewById<Button>(R.id.btnStopOverlay).setOnClickListener {
            stopService(Intent(this, OverlayCompanionService::class.java))
            updateStatus()
        }

        requestBasicPermissions()
        updateStatus()
    }

    override fun onResume() {
        super.onResume()
        updateStatus()
    }

    private fun requestBasicPermissions() {
        val perms = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            perms.add(Manifest.permission.RECORD_AUDIO)
        }
        if (perms.isNotEmpty()) {
            runtimePermissionsLauncher.launch(perms.toTypedArray())
        }
    }

    private fun requestOverlayPermission() {
        if (!Settings.canDrawOverlays(this)) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            overlayPermissionLauncher.launch(intent)
        } else {
            Toast.makeText(this, "Display over other apps is already allowed.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun selectedSizeKey(): String {
        return when (sizeGroup.checkedRadioButtonId) {
            R.id.sizeSmall -> "small"
            R.id.sizeLarge -> "large"
            else -> "medium"
        }
    }

    private fun sanitizedUrl(raw: String): String? {
        val trimmed = raw.trim().trimEnd('/')
        val uri = Uri.parse(trimmed)
        val scheme = uri.scheme?.lowercase()
        if (scheme != "https") return null
        if (uri.host.isNullOrBlank()) return null
        return trimmed
    }

    private fun startOverlay() {
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "Please allow Display over other apps first.", Toast.LENGTH_SHORT).show()
            requestOverlayPermission()
            return
        }

        val url = sanitizedUrl(urlInput.text.toString())
        if (url == null) {
            Toast.makeText(this, "Enter a valid https:// companion URL.", Toast.LENGTH_SHORT).show()
            return
        }

        val sizeKey = selectedSizeKey()
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putString(KEY_URL, url)
            .putString(KEY_SIZE, sizeKey)
            .apply()

        val intent = Intent(this, OverlayCompanionService::class.java).apply {
            action = OverlayCompanionService.ACTION_START
            putExtra(OverlayCompanionService.EXTRA_URL, url)
            putExtra(OverlayCompanionService.EXTRA_SIZE, sizeKey)
            if (projectionResultCode == Activity.RESULT_OK && projectionData != null) {
                putExtra(OverlayCompanionService.EXTRA_PROJECTION_CODE, projectionResultCode)
                putExtra(OverlayCompanionService.EXTRA_PROJECTION_DATA, projectionData)
            }
        }

        ContextCompat.startForegroundService(this, intent)
        Toast.makeText(this, "Kira is now floating on your screen!", Toast.LENGTH_SHORT).show()
        moveTaskToBack(true)
    }

    private fun updateStatus() {
        val hasOverlay = Settings.canDrawOverlays(this)
        val hasScreen = projectionResultCode == Activity.RESULT_OK && projectionData != null
        statusText.text = when {
            !hasOverlay -> "Step 1: Tap 'Allow Display Over Other Apps'."
            !hasScreen -> "Overlay ready! Optional: tap 'Allow See Screen' so she can react to apps behind her."
            else -> "All set! Tap 'Start Kira Overlay' to launch her on your home screen."
        }
    }

    companion object {
        const val PREFS_NAME = "kira_overlay_prefs"
        const val KEY_URL = "app_url"
        const val KEY_SIZE = "overlay_size"
        const val DEFAULT_APP_URL = "https://ais-pre-xexkn5fxtdue4vrqofu4av-33845308648.asia-southeast1.run.app"
    }
}

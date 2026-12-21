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
import android.provider.OpenableColumns
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileOutputStream

class MainActivity : AppCompatActivity() {

    private lateinit var urlInput: EditText
    private lateinit var sizeGroup: RadioGroup
    private lateinit var vrmPresetGroup: RadioGroup
    private lateinit var vrmStatusText: TextView
    private lateinit var statusText: TextView

    private var projectionResultCode: Int = Activity.RESULT_CANCELED
    private var projectionData: Intent? = null
    private var suppressPresetCallback = false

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
            Toast.makeText(this, "Screen capture skipped. Overlay still works.", Toast.LENGTH_SHORT).show()
        }
        updateStatus()
    }

    private val pickVrmLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri != null) {
            importCustomVrmFromUri(uri)
        }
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
        vrmPresetGroup = findViewById(R.id.vrmPresetGroup)
        vrmStatusText = findViewById(R.id.vrmStatusText)
        statusText = findViewById(R.id.statusText)

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        urlInput.setText(prefs.getString(KEY_URL, DEFAULT_APP_URL) ?: DEFAULT_APP_URL)

        when (prefs.getString(KEY_SIZE, "medium")) {
            "small" -> sizeGroup.check(R.id.sizeSmall)
            "large" -> sizeGroup.check(R.id.sizeLarge)
            else -> sizeGroup.check(R.id.sizeMedium)
        }

        syncVrmUiFromPrefs()

        vrmPresetGroup.setOnCheckedChangeListener { _, checkedId ->
            if (suppressPresetCallback) return@setOnCheckedChangeListener
            val mode = when (checkedId) {
                R.id.vrmModelB -> "preset_b"
                R.id.vrmModelC -> "preset_a"
                else -> "default"
            }
            prefs.edit()
                .putString(KEY_VRM_MODE, mode)
                .apply()
            syncVrmUiFromPrefs()
            notifyOverlayVrmChanged(mode)
        }

        findViewById<Button>(R.id.btnUploadVrm).setOnClickListener {
            pickVrmLauncher.launch(arrayOf("*/*"))
        }

        findViewById<Button>(R.id.btnResetVrm).setOnClickListener {
            val customFile = File(filesDir, CUSTOM_VRM_FILENAME)
            if (customFile.exists()) {
                customFile.delete()
            }
            prefs.edit()
                .putString(KEY_VRM_MODE, "default")
                .remove(KEY_CUSTOM_VRM_NAME)
                .putLong(KEY_CUSTOM_VRM_VER, System.currentTimeMillis())
                .apply()
            syncVrmUiFromPrefs()
            notifyOverlayVrmChanged("default")
            Toast.makeText(this, "Reset to original Kira model.", Toast.LENGTH_SHORT).show()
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
        syncVrmUiFromPrefs()
        updateStatus()
    }

    private fun queryDisplayName(uri: Uri): String {
        var name = "custom.vrm"
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val candidate = cursor.getString(idx)
                        if (!candidate.isNullOrBlank()) name = candidate
                    }
                }
            }
        } catch (_: Exception) {
        }
        return name
    }

    private fun importCustomVrmFromUri(uri: Uri) {
        vrmStatusText.text = "Importing custom VRM..."
        val displayName = queryDisplayName(uri)
        Thread {
            val tempFile = File(filesDir, "custom_avatar_tmp.vrm")
            val targetFile = File(filesDir, CUSTOM_VRM_FILENAME)
            var ok = false
            var errorMsg = "Could not read selected file."
            try {
                contentResolver.openInputStream(uri)?.use { input ->
                    val header = ByteArray(8)
                    val headerRead = input.read(header)
                    val isGlb = headerRead >= 8 &&
                        header[0] == 0x67.toByte() && // g
                        header[1] == 0x6C.toByte() && // l
                        header[2] == 0x54.toByte() && // T
                        header[3] == 0x46.toByte() && // F
                        header[4] == 0x02.toByte()    // glTF v2
                    if (!isGlb) {
                        errorMsg = "Please choose a valid .VRM or .GLB binary model."
                    } else {
                        FileOutputStream(tempFile).use { out ->
                            out.write(header, 0, headerRead)
                            input.copyTo(out, 32 * 1024)
                        }
                        if (targetFile.exists()) targetFile.delete()
                        ok = tempFile.renameTo(targetFile)
                        if (!ok) {
                            tempFile.copyTo(targetFile, overwrite = true)
                            tempFile.delete()
                            ok = true
                        }
                    }
                }
            } catch (_: Exception) {
                errorMsg = "Failed to import custom VRM file."
                if (tempFile.exists()) tempFile.delete()
            }

            runOnUiThread {
                if (ok) {
                    val ver = System.currentTimeMillis()
                    getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
                        .putString(KEY_VRM_MODE, "custom")
                        .putString(KEY_CUSTOM_VRM_NAME, displayName)
                        .putLong(KEY_CUSTOM_VRM_VER, ver)
                        .apply()
                    syncVrmUiFromPrefs()
                    notifyOverlayVrmChanged("custom", ver)
                    Toast.makeText(this, "Custom VRM loaded: $displayName", Toast.LENGTH_SHORT).show()
                } else {
                    syncVrmUiFromPrefs()
                    Toast.makeText(this, errorMsg, Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    private fun syncVrmUiFromPrefs() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val savedMode = prefs.getString(KEY_VRM_MODE, "default") ?: "default"
        val customFile = File(filesDir, CUSTOM_VRM_FILENAME)
        val mode = if (savedMode == "custom" && !customFile.exists()) "default" else savedMode
        val customName = prefs.getString(KEY_CUSTOM_VRM_NAME, "custom.vrm") ?: "custom.vrm"

        suppressPresetCallback = true
        when (mode) {
            "preset_b" -> {
                vrmPresetGroup.check(R.id.vrmModelB)
                vrmStatusText.text = "Current: Model B"
            }
            "preset_a" -> {
                vrmPresetGroup.check(R.id.vrmModelC)
                vrmStatusText.text = "Current: Model C"
            }
            "custom" -> {
                vrmPresetGroup.clearCheck()
                vrmStatusText.text = "Current: Custom ($customName)"
            }
            else -> {
                vrmPresetGroup.check(R.id.vrmOriginal)
                vrmStatusText.text = "Current: Original Kira"
            }
        }
        suppressPresetCallback = false
    }

    private fun notifyOverlayVrmChanged(mode: String, version: Long = System.currentTimeMillis()) {
        if (!OverlayCompanionService.isServiceRunning) return
        val intent = Intent(this, OverlayCompanionService::class.java).apply {
            action = OverlayCompanionService.ACTION_UPDATE_VRM
            putExtra(OverlayCompanionService.EXTRA_VRM_MODE, mode)
            putExtra(OverlayCompanionService.EXTRA_VRM_VER, version)
        }
        try {
            startService(intent)
        } catch (_: Exception) {
        }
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
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_URL, url)
            .putString(KEY_SIZE, sizeKey)
            .apply()

        val savedMode = prefs.getString(KEY_VRM_MODE, "default") ?: "default"
        val customVer = prefs.getLong(KEY_CUSTOM_VRM_VER, 0L)
        val effectiveMode = if (savedMode == "custom" && File(filesDir, CUSTOM_VRM_FILENAME).exists()) "custom" else if (savedMode == "custom") "default" else savedMode

        val intent = Intent(this, OverlayCompanionService::class.java).apply {
            action = OverlayCompanionService.ACTION_START
            putExtra(OverlayCompanionService.EXTRA_URL, url)
            putExtra(OverlayCompanionService.EXTRA_SIZE, sizeKey)
            putExtra(OverlayCompanionService.EXTRA_VRM_MODE, effectiveMode)
            putExtra(OverlayCompanionService.EXTRA_VRM_VER, customVer)
            if (projectionResultCode == Activity.RESULT_OK && projectionData != null) {
                putExtra(OverlayCompanionService.EXTRA_PROJECTION_CODE, projectionResultCode)
                putExtra(OverlayCompanionService.EXTRA_PROJECTION_DATA, projectionData)
            }
        }

        ContextCompat.startForegroundService(this, intent)
        Toast.makeText(this, "Kira is now floating on your screen.", Toast.LENGTH_SHORT).show()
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
        const val KEY_VRM_MODE = "vrm_mode"
        const val KEY_CUSTOM_VRM_NAME = "custom_vrm_name"
        const val KEY_CUSTOM_VRM_VER = "custom_vrm_ver"
        const val CUSTOM_VRM_FILENAME = "custom_avatar.vrm"
        const val DEFAULT_APP_URL = "https://ais-pre-xexkn5fxtdue4vrqofu4av-33845308648.asia-southeast1.run.app"
    }
}

# Keep default ProGuard rules minimal for Kira Overlay
-keepclassmembers class com.kira.overlay.OverlayCompanionService$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}

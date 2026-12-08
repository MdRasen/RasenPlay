package app.rasenplay.desktop

import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import java.io.ByteArrayInputStream

class MainActivity : TauriActivity() {
  private var customView: View? = null
  private var customViewCallback: WebChromeClient.CustomViewCallback? = null
  private var fullscreenContainer: FrameLayout? = null
  private var priorOrientation: Int = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

  private val blockedHostSuffixes = setOf(
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "pagead2.googlesyndication.com",
    "popads.net",
    "popcash.net",
    "propellerads.com",
    "onclickads.net",
    "adsterra.com",
    "highperformanceformat.com",
    "juicyads.com",
    "exoclick.com",
    "trafficjunky.net",
    "revcontent.com",
    "mgid.com",
    "taboola.com",
    "outbrain.com",
    "histats.com",
    "scorecardresearch.com"
  )

  private fun isBlockedHost(host: String?): Boolean {
    val h = host?.lowercase() ?: return false
    return blockedHostSuffixes.any { h == it || h.endsWith(".$it") }
  }

  private fun hideFullscreenView() {
    fullscreenContainer?.let { (window.decorView as? ViewGroup)?.removeView(it) }
    fullscreenContainer = null
    customView = null
    customViewCallback?.onCustomViewHidden()
    customViewCallback = null
    requestedOrientation = priorOrientation
    val controller = WindowInsetsControllerCompat(window, window.decorView)
    controller.show(WindowInsetsCompat.Type.systemBars())
    controller.isAppearanceLightStatusBars = false
    controller.isAppearanceLightNavigationBars = false
    findViewById<View>(android.R.id.content)?.let { ViewCompat.requestApplyInsets(it) }
  }

  private fun applySystemBarInsets() {
    window.decorView.setBackgroundColor(Color.parseColor("#13161d"))
    WindowCompat.setDecorFitsSystemWindows(window, false)
    if (Build.VERSION.SDK_INT < 35) {
      @Suppress("DEPRECATION")
      window.statusBarColor = Color.TRANSPARENT
      @Suppress("DEPRECATION")
      window.navigationBarColor = Color.TRANSPARENT
    }
    val controller = WindowInsetsControllerCompat(window, window.decorView)
    controller.isAppearanceLightStatusBars = false
    controller.isAppearanceLightNavigationBars = false
    val content = findViewById<View>(android.R.id.content) ?: return
    ViewCompat.setOnApplyWindowInsetsListener(content) { v, windowInsets ->
      if (customView != null) {
        v.setPadding(0, 0, 0, 0)
        return@setOnApplyWindowInsetsListener windowInsets
      }
      val insets = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      v.setPadding(insets.left, insets.top, insets.right, insets.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    applySystemBarInsets()
    onBackPressedDispatcher.addCallback(
      this,
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          if (customView != null) {
            hideFullscreenView()
          } else {
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
          }
        }
      }
    )
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      mediaPlaybackRequiresUserGesture = false
      setSupportMultipleWindows(false)
    }

    // wry sets RustWebViewClient and RustWebChromeClient right after onWebViewCreate returns,
    // so defer wrapping to the UI message queue where both Tauri clients are already attached.
    webView.post {
      findViewById<View>(android.R.id.content)?.let { ViewCompat.requestApplyInsets(it) }
      val baseClient = try { WebViewCompat.getWebViewClient(webView) } catch (_: Throwable) { null }
      if (baseClient != null) {
        webView.webViewClient = object : WebViewClient() {
          override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
            if (request != null && !request.isForMainFrame && isBlockedHost(request.url?.host)) {
              return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }
            return if (view != null && request != null) {
              baseClient.shouldInterceptRequest(view, request) ?: super.shouldInterceptRequest(view, request)
            } else {
              super.shouldInterceptRequest(view, request)
            }
          }

          override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
            return if (view != null && request != null) {
              baseClient.shouldOverrideUrlLoading(view, request)
            } else {
              super.shouldOverrideUrlLoading(view, request)
            }
          }

          override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
            if (view != null && url != null) {
              baseClient.onPageStarted(view, url, favicon)
            } else {
              super.onPageStarted(view, url, favicon)
            }
          }

          override fun onPageFinished(view: WebView?, url: String?) {
            if (view != null && url != null) {
              baseClient.onPageFinished(view, url)
            } else {
              super.onPageFinished(view, url)
            }
          }

          override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
            if (view != null && url != null) {
              baseClient.doUpdateVisitedHistory(view, url, isReload)
            } else {
              super.doUpdateVisitedHistory(view, url, isReload)
            }
          }

          override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
            if (view != null && request != null && error != null) {
              baseClient.onReceivedError(view, request, error)
            } else {
              super.onReceivedError(view, request, error)
            }
          }
        }
      }

      val baseChrome = try { WebViewCompat.getWebChromeClient(webView) } catch (_: Throwable) { null }
      webView.webChromeClient = object : WebChromeClient() {
        override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
          if (view == null) {
            callback?.onCustomViewHidden()
            return
          }
          if (customView != null) {
            hideFullscreenView()
          }
          customView = view
          customViewCallback = callback
          priorOrientation = requestedOrientation
          requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
          val root = window.decorView as FrameLayout
          val container = FrameLayout(this@MainActivity).apply {
            setBackgroundColor(Color.BLACK)
            addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
          }
          fullscreenContainer = container
          root.addView(container, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
          val controller = WindowInsetsControllerCompat(window, window.decorView)
          controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
          controller.hide(WindowInsetsCompat.Type.systemBars())
        }

        override fun onHideCustomView() {
          hideFullscreenView()
        }

        override fun onPermissionRequest(request: PermissionRequest?) {
          if (request != null) baseChrome?.onPermissionRequest(request) ?: super.onPermissionRequest(request)
        }

        override fun getDefaultVideoPoster(): Bitmap? {
          return baseChrome?.defaultVideoPoster ?: super.getDefaultVideoPoster()
        }

        override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
          return if (view != null && url != null && message != null && result != null) {
            baseChrome?.onJsAlert(view, url, message, result) ?: super.onJsAlert(view, url, message, result)
          } else {
            super.onJsAlert(view, url, message, result)
          }
        }

        override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
          return if (view != null && url != null && message != null && result != null) {
            baseChrome?.onJsConfirm(view, url, message, result) ?: super.onJsConfirm(view, url, message, result)
          } else {
            super.onJsConfirm(view, url, message, result)
          }
        }

        override fun onJsPrompt(view: WebView?, url: String?, message: String?, defaultValue: String?, result: JsPromptResult?): Boolean {
          return if (view != null && url != null && message != null && defaultValue != null && result != null) {
            baseChrome?.onJsPrompt(view, url, message, defaultValue, result) ?: super.onJsPrompt(view, url, message, defaultValue, result)
          } else {
            super.onJsPrompt(view, url, message, defaultValue, result)
          }
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback?) {
          if (origin != null && callback != null) {
            baseChrome?.onGeolocationPermissionsShowPrompt(origin, callback) ?: super.onGeolocationPermissionsShowPrompt(origin, callback)
          }
        }

        override fun onShowFileChooser(
          webView: WebView?,
          filePathCallback: ValueCallback<Array<android.net.Uri>>?,
          fileChooserParams: FileChooserParams?
        ): Boolean {
          return if (webView != null && filePathCallback != null && fileChooserParams != null) {
            baseChrome?.onShowFileChooser(webView, filePathCallback, fileChooserParams) ?: super.onShowFileChooser(webView, filePathCallback, fileChooserParams)
          } else {
            super.onShowFileChooser(webView, filePathCallback, fileChooserParams)
          }
        }

        override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
          return if (consoleMessage != null) {
            baseChrome?.onConsoleMessage(consoleMessage) ?: super.onConsoleMessage(consoleMessage)
          } else {
            super.onConsoleMessage(consoleMessage)
          }
        }

        override fun onReceivedTitle(view: WebView?, title: String?) {
          if (view != null && title != null) baseChrome?.onReceivedTitle(view, title) else super.onReceivedTitle(view, title)
        }
      }
    }
  }
}

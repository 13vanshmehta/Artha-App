package com.frontend

import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.atomic.AtomicBoolean

class ArthaBiometricModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    @Volatile
    private var activePrompt: BiometricPrompt? = null

    @Volatile
    private var activeCancelResolve: (() -> Unit)? = null

    override fun getName(): String = "ArthaBiometricPrompt"

    @ReactMethod
    fun getAvailableBiometrics(promise: Promise) {
        try {
            val bm = BiometricManager.from(reactApplicationContext)
            val strongOrWeak =
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.BIOMETRIC_WEAK
            val canBiometric =
                bm.canAuthenticate(strongOrWeak) == BiometricManager.BIOMETRIC_SUCCESS

            val km =
                reactApplicationContext.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
            val hasDeviceCredential = km?.isDeviceSecure == true

            val result = Arguments.createMap().apply {
                putBoolean("biometricAvailable", canBiometric)
                putBoolean("deviceCredentialAvailable", hasDeviceCredential)
                putString(
                    "label",
                    if (canBiometric) "Fingerprint / Face Unlock" else "Device PIN"
                )
            }
            promise.resolve(result)
        } catch (e: Throwable) {
            promise.reject("E_BIOMETRIC_CHECK", e.message, e)
        }
    }

    @ReactMethod
    fun authenticate(
        title: String,
        subtitle: String,
        description: String,
        promise: Promise
    ) {
        val activity = reactApplicationContext.currentActivity as? FragmentActivity
        if (activity == null || activity.isFinishing || activity.isDestroyed) {
            val map = Arguments.createMap().apply {
                putBoolean("success", false)
                putString("errorMessage", "Activity is not ready for biometric prompt.")
            }
            promise.resolve(map)
            return
        }

        val resolved = AtomicBoolean(false)
        val mainHandler = Handler(Looper.getMainLooper())

        fun resolveOnce(build: () -> com.facebook.react.bridge.WritableMap) {
            if (resolved.compareAndSet(false, true)) {
                promise.resolve(build())
            }
        }

        mainHandler.post {
            try {
                if (activity.isFinishing || activity.isDestroyed) {
                    resolveOnce {
                        Arguments.createMap().apply {
                            putBoolean("success", false)
                            putString("errorMessage", "Activity is not ready for biometric prompt.")
                        }
                    }
                    return@post
                }

                // Cancel any stale in-flight prompt cleanly before presenting a new one
                // so Android never stacks dialogs or leaks a previous JS promise.
                activePrompt?.let { prev ->
                    try {
                        prev.cancelAuthentication()
                    } catch (_: Throwable) {
                    }
                }
                activeCancelResolve?.invoke()
                activePrompt = null
                activeCancelResolve = null

                val bm = BiometricManager.from(reactApplicationContext)
                val promptBuilder = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title.ifBlank { "Unlock Artha" })
                    .setSubtitle(subtitle.ifBlank { "Verify with Fingerprint, Face, or PIN" })
                    .setDescription(
                        description.ifBlank {
                            "Use your fingerprint, face unlock, or screen lock PIN"
                        }
                    )
                    .setConfirmationRequired(false)

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    // Android 11+ (API 30+): Allow BIOMETRIC_STRONG (Fingerprint / 3D Face) +
                    // BIOMETRIC_WEAK (2D Camera Face Unlock) + DEVICE_CREDENTIAL (PIN/Pattern/Password)
                    val combined =
                        BiometricManager.Authenticators.BIOMETRIC_STRONG or
                            BiometricManager.Authenticators.BIOMETRIC_WEAK or
                            BiometricManager.Authenticators.DEVICE_CREDENTIAL
                    val weakAndCredential =
                        BiometricManager.Authenticators.BIOMETRIC_WEAK or
                            BiometricManager.Authenticators.DEVICE_CREDENTIAL

                    val combinedStatus = bm.canAuthenticate(combined)
                    val weakStatus =
                        if (combinedStatus == BiometricManager.BIOMETRIC_SUCCESS) {
                            combinedStatus
                        } else {
                            bm.canAuthenticate(weakAndCredential)
                        }

                    when {
                        combinedStatus == BiometricManager.BIOMETRIC_SUCCESS -> {
                            promptBuilder.setAllowedAuthenticators(combined)
                        }
                        weakStatus == BiometricManager.BIOMETRIC_SUCCESS -> {
                            promptBuilder.setAllowedAuthenticators(weakAndCredential)
                        }
                        else -> {
                            val msg = when (weakStatus) {
                                BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE ->
                                    "Biometric authentication is not supported on this device."
                                BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE ->
                                    "Biometric hardware is temporarily unavailable. Please try again."
                                BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ->
                                    "No biometrics or screen lock PIN are enrolled on this device."
                                BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED ->
                                    "A device security update is required before using biometrics."
                                else ->
                                    "Biometric authentication is not available on this device."
                            }
                            resolveOnce {
                                Arguments.createMap().apply {
                                    putBoolean("success", false)
                                    putString("errorMessage", msg)
                                }
                            }
                            return@post
                        }
                    }
                } else {
                    // Android 10 and below: allow BIOMETRIC_WEAK (includes Strong + Weak Face/Fingerprint)
                    // plus Device Credential fallback
                    @Suppress("DEPRECATION")
                    promptBuilder.setDeviceCredentialAllowed(true)
                }

                val executor = ContextCompat.getMainExecutor(activity)
                var currentPrompt: BiometricPrompt? = null

                val clearActiveIfCurrent = {
                    if (activePrompt === currentPrompt) {
                        activePrompt = null
                        activeCancelResolve = null
                    }
                }

                val callback = object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(
                        result: BiometricPrompt.AuthenticationResult
                    ) {
                        clearActiveIfCurrent()
                        resolveOnce {
                            Arguments.createMap().apply {
                                putBoolean("success", true)
                            }
                        }
                    }

                    override fun onAuthenticationError(
                        errorCode: Int,
                        errString: CharSequence
                    ) {
                        clearActiveIfCurrent()
                        val cancelled =
                            errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                                errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                                errorCode == BiometricPrompt.ERROR_CANCELED
                        val lockedOut =
                            errorCode == BiometricPrompt.ERROR_LOCKOUT ||
                                errorCode == BiometricPrompt.ERROR_LOCKOUT_PERMANENT
                        val rawMsg = errString.toString().trim()
                        val fallbackMsg = when (errorCode) {
                            BiometricPrompt.ERROR_USER_CANCELED,
                            BiometricPrompt.ERROR_NEGATIVE_BUTTON,
                            BiometricPrompt.ERROR_CANCELED ->
                                "Biometric authentication was cancelled."
                            BiometricPrompt.ERROR_LOCKOUT,
                            BiometricPrompt.ERROR_LOCKOUT_PERMANENT ->
                                "Biometrics temporarily locked due to too many failed attempts. Please use your PIN or password."
                            BiometricPrompt.ERROR_NO_BIOMETRICS,
                            BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL ->
                                "No biometrics or screen lock PIN are enrolled on this device."
                            BiometricPrompt.ERROR_HW_NOT_PRESENT ->
                                "Biometric authentication is not supported on this device."
                            BiometricPrompt.ERROR_HW_UNAVAILABLE ->
                                "Biometric hardware is temporarily unavailable. Please try again."
                            BiometricPrompt.ERROR_TIMEOUT ->
                                "Biometric authentication timed out. Please try again."
                            else -> "Biometric verification failed."
                        }
                        resolveOnce {
                            Arguments.createMap().apply {
                                putBoolean("success", false)
                                putBoolean("cancelled", cancelled)
                                putBoolean("lockedOut", lockedOut)
                                putString("errorMessage", rawMsg.ifBlank { fallbackMsg })
                            }
                        }
                    }
                }

                currentPrompt = BiometricPrompt(activity, executor, callback)
                activePrompt = currentPrompt
                activeCancelResolve = {
                    resolveOnce {
                        Arguments.createMap().apply {
                            putBoolean("success", false)
                            putBoolean("cancelled", true)
                            putString("errorMessage", "Biometric authentication was cancelled.")
                        }
                    }
                }

                currentPrompt.authenticate(promptBuilder.build())
            } catch (e: Throwable) {
                activePrompt = null
                activeCancelResolve = null
                resolveOnce {
                    Arguments.createMap().apply {
                        putBoolean("success", false)
                        putString(
                            "errorMessage",
                            e.message ?: "Biometric authentication failed."
                        )
                    }
                }
            }
        }
    }
}

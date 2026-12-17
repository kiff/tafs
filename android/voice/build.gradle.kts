// A call to a taf (docs/voice.md): the relay's socket, its messages and the device's microphone and speaker. One session for the
// phone and the Wear OS watch, so both carry a call the same way; what a call may do is tafs cloud's, never this module's.
plugins {
  alias(libs.plugins.android.library)
  alias(libs.plugins.kotlin.serialization)
}

android {
  namespace = "bot.tafs.voice"
  compileSdk { version = release(37) { minorApiLevel = 0 } }

  defaultConfig {
    // Android 11 and Wear OS 3, as both apps.
    minSdk = 30
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
  buildFeatures {
    aidl = false
    buildConfig = false
    shaders = false
  }
}

kotlin {
  jvmToolchain(17)
}

dependencies {
  implementation(libs.androidx.core.ktx)
  implementation(libs.kotlinx.coroutines.android)
  implementation(libs.kotlinx.serialization.json)
  api(libs.okhttp)
}

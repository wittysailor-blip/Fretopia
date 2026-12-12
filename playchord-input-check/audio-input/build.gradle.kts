plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.playchord.audioinput"
    compileSdk = 35
    defaultConfig {
        minSdk = 26
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        consumerProguardFiles("consumer-rules.pro")
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64", "x86") }
        // AAudio input presets and session ids are Android 9 (API 28). The library is only loaded there (AAudioNative);
        // older phones capture through AudioRecord.
        externalNativeBuild { cmake { arguments += "-DANDROID_PLATFORM=android-28" } }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    // AAudio capture (src/main/cpp): Android 9+ only at run time; AudioRecord is the fallback
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "3.22.1" } }
}

dependencies {
    // No UI and no coroutines: the module only needs the Android SDK and the Kotlin standard library.
    testImplementation("junit:junit:4.13.2")
}

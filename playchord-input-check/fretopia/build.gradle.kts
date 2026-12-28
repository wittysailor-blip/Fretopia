plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The web app (built by build.py at the repository root) is bundled into the APK, so it works offline.
val webRoot: File = rootProject.projectDir.parentFile
val webOnly: List<String> = Regex("WEB_ONLY = \\[([^\\]]*)\\]").find(webRoot.resolve("tools/app_files.py").readText())!!
    .groupValues[1].let { Regex("\"([^\"]+)\"").findAll(it).map { m -> m.groupValues[1] }.toList() }
    .also { require(it.isNotEmpty()) { "WEB_ONLY list not found in tools/app_files.py" } }
val copyWebApp by tasks.registering(Sync::class) {
    from(webRoot) {
        include("index.html", "version.json", "app-files.json", "manifest.webmanifest", "icon-192.png", "icon-512.png", "fonts/**", "sounds/**", "img/**")
        // web-only files (see WEB_ONLY in tools/app_files.py): photos and a font only the web's classic pages use
        exclude(webOnly)
    }
    into(layout.buildDirectory.dir("generated/webapp/assets/web"))
}

android {
    namespace = "com.fretopia.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.fretopia.app"
        minSdk = 26
        targetSdk = 35
        // Release builds get their numbers from CI (android-release workflow): -PappVersionCode / -PappVersionName.
        versionCode = (findProperty("appVersionCode") as String?)?.toInt() ?: 58
        versionName = (findProperty("appVersionName") as String?) ?: "1.0 (web 58)"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        testInstrumentationRunnerArguments["useTestStorageService"] = "true"
    }
    // The release key is never in the repository: CI writes it from GitHub secrets and passes its path.
    val keystorePath = System.getenv("FRETOPIA_KEYSTORE_FILE")
    signingConfigs {
        if (keystorePath != null) create("release") {
            storeFile = file(keystorePath)
            storePassword = System.getenv("FRETOPIA_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("FRETOPIA_KEY_ALIAS") ?: "fretopia"
            keyPassword = System.getenv("FRETOPIA_KEYSTORE_PASSWORD")
        }
    }
    // An isolated debug build can coexist with an installed release and
    // stays on its bundled engine even while main serves an older page.
    val isolated = project.findProperty("isolatedDebug") == "true"
    if (isolated) sourceSets["debug"].res.srcDir("src/isolated/res")
    buildTypes {
        debug {
            if (isolated) applicationIdSuffix = ".preview"
            // Test builds don't update themselves (they are signed with a throwaway key).
            buildConfigField("boolean", "UPDATES", "false")
            buildConfigField("boolean", "WEB_UPDATES", (!isolated).toString())
        }
        release {
            isMinifyEnabled = false
            buildConfigField("boolean", "UPDATES", "true")
            buildConfigField("boolean", "WEB_UPDATES", "true")
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("generated/webapp/assets"))
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
}

tasks.named("preBuild") { dependsOn(copyWebApp) }

dependencies {
    implementation(project(":input-check")) // brings :audio-input and the Microphone check screen
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.core:core-ktx:1.13.1")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")

    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test:rules:1.6.1")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test.uiautomator:uiautomator:2.3.0")
    androidTestImplementation("androidx.test.services:storage:1.5.0")
    androidTestUtil("androidx.test.services:test-services:1.5.0")
}

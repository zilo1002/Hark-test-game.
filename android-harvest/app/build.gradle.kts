plugins {
    id("com.android.application")
}

android {
    namespace = "com.zilo.banmuharvest"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.zilo.banmuharvest"
        minSdk = 28
        targetSdk = 34
        versionCode = 120
        versionName = "6.3.10"
        val googleServerClientId = providers.gradleProperty("googleServerClientId")
            .orElse("YOUR_WEB_CLIENT_ID.apps.googleusercontent.com")
        resValue("string", "google_server_client_id", googleServerClientId.get())
    }

    // Release output is intentionally unsigned here; build-apk.sh adds the existing v3 signing lineage.
    buildTypes {
        getByName("release") {
            signingConfig = null
            isMinifyEnabled = false
        }
    }

    // fixed debug key (checked in) so every debug build installs over the previous one
    signingConfigs {
        getByName("debug") {
            storeFile = rootProject.file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    sourceSets {
        getByName("main") {
            assets.srcDirs(layout.buildDirectory.dir("gameAssets"))
        }
    }

    buildFeatures { buildConfig = false }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// the game itself lives in ../harvest; copy it into the APK's assets
val syncGame by tasks.registering(Sync::class) {
    from(rootProject.file("../harvest")) {
        include("index.html", "style.css", "js/**", "vendor/**", "models/**", "assets/**")
    }
    into(layout.buildDirectory.dir("gameAssets/harvest"))
    // Overlay Android-only artwork after Sync, matching the custom APK packager's copy order.
    doLast {
        copy {
            from(rootProject.file("overrides")) { include("assets/**") }
            into(layout.buildDirectory.dir("gameAssets/harvest"))
        }
    }
}
val patchGame by tasks.registering(Exec::class) {
    dependsOn(syncGame)
    commandLine("python3", rootProject.file("apk-patch/apply.py").absolutePath,
        layout.buildDirectory.dir("gameAssets/harvest").get().asFile.absolutePath)
}
tasks.named("preBuild") { dependsOn(patchGame) }

// Native Google account picker: keep auth on Android, never inside the game WebView.
dependencies {
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
}

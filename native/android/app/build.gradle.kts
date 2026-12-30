plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.tvmate.op"
    compileSdk = 36
    defaultConfig {
        applicationId = "app.tvmate.op"
        minSdk = 24
        targetSdk = 36
        versionCode = System.getenv("VERSION_CODE")?.toInt() ?: 1
        versionName = "0.7.1-beta"
    }
    // Without a keystore the release build is signed with the debug key, so it still installs.
    val keystore = System.getenv("KEYSTORE_FILE")?.takeIf { it.isNotEmpty() }
    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = System.getenv("KEYSTORE_PASSWORD")
            keyAlias = System.getenv("KEY_ALIAS")
            keyPassword = System.getenv("KEY_PASSWORD")
        }
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (keystore != null) "release" else "debug")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    // One small APK per CPU plus a universal one. The Play bundle is built with -PnoSplits.
    splits {
        abi {
            isEnable = !project.hasProperty("noSplits")
            reset()
            include("armeabi-v7a", "arm64-v8a") // most TV boxes are 32-bit
            isUniversalApk = true
        }
    }
    if (project.hasProperty("noSplits")) defaultConfig.ndk.abiFilters += listOf("armeabi-v7a", "arm64-v8a")
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    // The web build is the UI. Run `bun run build` before Gradle.
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web"))
}

val copyWeb by tasks.registering(Sync::class) {
    val dist = rootDir.resolve("../../dist")
    doFirst { require(dist.resolve("index.html").exists()) { "Run `bun run build` first" } }
    from(dist)
    into(layout.buildDirectory.dir("web/www"))
}
tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    // Something in the tree brings an old fragment, which fails release lint for registerForActivityResult.
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("org.videolan.android:libvlc-all:3.6.0")
}

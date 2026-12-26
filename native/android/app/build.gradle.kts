plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.tvmate.op"
    compileSdk = 35
    defaultConfig {
        applicationId = "app.tvmate.op"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "0.2.0"
        ndk { abiFilters += listOf("armeabi-v7a", "arm64-v8a") } // most TV boxes are 32-bit
    }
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
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("org.videolan.android:libvlc-all:3.6.0")
}

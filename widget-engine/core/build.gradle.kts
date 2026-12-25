plugins { id("org.jetbrains.kotlin.jvm") }
java { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17); allWarningsAsErrors.set(true) } }
dependencies {
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.6.2")
    testImplementation("junit:junit:4.13.2"); testImplementation("org.xerial:sqlite-jdbc:3.46.1.3")
}
tasks.test { if (System.getenv("OSA_LIVE") != "1") exclude("**/LiveTest*"); testLogging { events("failed", "skipped"); showStandardStreams = false }
    afterSuite(KotlinClosure2<TestDescriptor, TestResult, Unit>({ d, r -> if (d.parent == null) println("core: ${r.testCount} tests, ${r.failedTestCount} failed") })) }

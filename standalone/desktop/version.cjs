// Jedyne miejsce wersji bazy APK dla desktopu. Wersja desktopu NIE jest
// tu hardcodowana: bierze się z package.json przez app.getVersion().
// test-secure-store/test-desktop pilnują zgodności APK_BASE_VERSION
// z android/app/build.gradle (versionCode/versionName).
module.exports = {
  APK_BASE_VERSION: "v51 / 1.49",
  APK_VERSION_CODE: 51,
};

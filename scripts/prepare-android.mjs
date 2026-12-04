import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = path.join(root, 'node_modules/@capacitor/cli/bin/capacitor');
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Versión Android no válida');
const [major, minor, patch] = version.split('.').map(Number);
const versionCode = major * 10000 + minor * 100 + patch;
if (minor > 99 || patch > 99 || !Number.isSafeInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) throw new Error('Código de versión Android fuera de rango');
const installMode = process.env.CARGAGRATIS_ANDROID_TEST_INSTALL;
if (installMode != null && !['', '0', '1'].includes(installMode)) throw new Error('CARGAGRATIS_ANDROID_TEST_INSTALL debe ser 1, 0 o estar sin definir');
const parallelTestInstall = installMode === '1';
const applicationId = parallelTestInstall ? `es.cargagratis.app.pruebas.v${versionCode}` : 'es.cargagratis.app';
const appName = parallelTestInstall ? `CargaGratis Jpaz Pruebas ${version}` : 'Carga Gratis España Jpaz';
if (!existsSync(path.join(root, 'dist/index.html'))) {
  throw new Error('Primero ejecuta npm run build: falta dist/index.html');
}
if (!existsSync(cli)) throw new Error('Primero instala las dependencias con npm ci');
function capacitor(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Capacitor ${args.join(' ')} falló: ${result.status}`);
}
if (!existsSync(path.join(root, 'android'))) capacitor('add', 'android');
capacitor('sync', 'android');

const manifestPath = path.join(root, 'android/app/src/main/AndroidManifest.xml');
let manifest = readFileSync(manifestPath, 'utf8');
for (const permission of ['android.permission.ACCESS_COARSE_LOCATION', 'android.permission.ACCESS_FINE_LOCATION']) {
  if (!manifest.includes(`android:name="${permission}"`)) {
    if (!manifest.includes('<application')) throw new Error('AndroidManifest.xml sin application');
    manifest = manifest.replace('<application', `<uses-permission android:name="${permission}" />\n    <application`);
  }
}
// Providers must follow the installed identity so a test APK can coexist safely.
if (!manifest.includes('android:name="androidx.core.content.FileProvider"')) throw new Error('Falta FileProvider para compartir copias');
manifest = manifest.replace(/(<provider\b[^>]*\bandroid:name="androidx\.core\.content\.FileProvider"[^>]*\bandroid:authorities=")[^"]*(")/s, '$1${applicationId}.fileprovider$2');
if (!manifest.includes('android:authorities="${applicationId}.fileprovider"')) throw new Error('FileProvider debe utilizar applicationId');
writeFileSync(manifestPath, manifest);

// Keep the installed APK identifiable and its version code increasing with fixes.
const gradlePath = path.join(root, 'android/app/build.gradle');
let gradle = readFileSync(gradlePath, 'utf8');
if (!/versionCode\s+\d+/.test(gradle) || !/versionName\s+"[^"]*"/.test(gradle) || !/applicationId\s+"[^"]*"/.test(gradle)) throw new Error('No se encontró la identidad o versión en Gradle');
if (!/namespace\s+"es\.cargagratis\.app"/.test(gradle)) throw new Error('El namespace Java debe conservarse como es.cargagratis.app');
gradle = gradle.replace(/versionCode\s+\d+/, 'versionCode ' + versionCode)
  .replace(/versionName\s+"[^"]*"/, 'versionName "' + version + '"')
  .replace(/applicationId\s+"[^"]*"/, 'applicationId "' + applicationId + '"');
writeFileSync(gradlePath, gradle);
if (!gradle.includes('testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"')) throw new Error('Falta el runner de instrumentación Android');

const stringsPath = path.join(root, 'android/app/src/main/res/values/strings.xml');
let strings = readFileSync(stringsPath, 'utf8');
for (const [name, value] of [['app_name', appName], ['title_activity_main', appName], ['package_name', applicationId], ['custom_url_scheme', applicationId]]) {
  const pattern = new RegExp(`(<string\\s+name="${name}">)[^<]*(</string>)`);
  if (!pattern.test(strings)) throw new Error(`Falta el recurso Android ${name}`);
  strings = strings.replace(pattern, (_, open, close) => open + value + close);
}
writeFileSync(stringsPath, strings);
const nativeConfigPath = path.join(root, 'android/app/src/main/assets/capacitor.config.json');
const nativeConfig = JSON.parse(readFileSync(nativeConfigPath, 'utf8'));
writeFileSync(nativeConfigPath, JSON.stringify({ ...nativeConfig, appId: applicationId, appName }, null, 2) + '\n');

const androidTestSource = path.join(root, 'android-tests/java');
const androidTestDestination = path.join(root, 'android/app/src/androidTest/java');
if (!existsSync(androidTestSource)) throw new Error('Faltan las pruebas de ejecución Android');
mkdirSync(androidTestDestination, { recursive: true });
cpSync(androidTestSource, androidTestDestination, { recursive: true });
console.log('Android sincronizado:', version, '(código ' + versionCode + '),', applicationId, '·', appName + '; permisos GPS y pruebas de instrumentación preparados. Compila con ./android/gradlew -p android assembleDebug');

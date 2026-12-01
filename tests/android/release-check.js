'use strict';
/* GymQuest Android — release build check.
     node tests/android/release-check.js            (builds www + the signed release AABs first: phone and watch)
     GQ_SKIP_BUILD=1 node tests/android/release-check.js

   Checks both signed AABs: package, version, non-debuggable manifest, embedded R8 mapping, retained
   manifest components and available native symbols. The phone must also retain Capacitor plugin
   classes and annotations, the reminder drawable, and disabled WebView debugging, and stay under
   40 MB. The privacy page loads without console errors in
   both languages and covers Health Connect, notifications, account deletion; no keystore,
   google-services.json, www/ or local.properties is tracked by git. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { counter, startServerOnce, closeAll, BASE } = require('./lib-native');
const { Browser } = require('../sync/lib');

const REPO = path.resolve(__dirname, '..', '..');
const JAVA_HOME = process.env.JAVA_HOME_21 || path.join(os.homedir(), '.local/share/jdk/jdk-21.0.13+9');
const SDK = process.env.ANDROID_HOME || path.join(os.homedir(), 'Android/Sdk');
const AAB = path.join(REPO, 'android/app/build/outputs/bundle/release/app-release.aab');
const WEAR_AAB = path.join(REPO, 'android/wear/build/outputs/bundle/release/wear-release.aab');
const MAPPING_ENTRY = 'BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map';
const SYMBOLS_DIR = 'BUNDLE-METADATA/com.android.tools.build.debugsymbols/';
/* Native libraries that arrive already stripped from their AAR (checked on the four ABIs: no .symtab, no
   .debug_*), so no symbol file can exist for them. A new native library must NOT be added here without symbols. */
const STRIPPED_UPSTREAM = new Set(['libdatastore_shared_counter.so']);
const t = counter();
const check = t.check;
const run = (cmd, args, opts) => execFileSync(cmd, args, Object.assign({ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }, opts || {}));

const zipNames = (aab) => run('unzip', ['-Z1', aab], { maxBuffer: 1 << 26 }).split('\n').filter(Boolean);
const zipRead = (aab, entry) => execFileSync('unzip', ['-p', aab, entry], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });

function findDexdump() {
  const bt = path.join(SDK, 'build-tools');
  const versions = fs.readdirSync(bt).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).reverse();
  const hit = versions.map((v) => path.join(bt, v, 'dexdump')).find((p) => fs.existsSync(p));
  if (!hit) throw new Error('dexdump not found in ' + bt);
  return hit;
}

/* aapt2 proto XML (base/manifest/AndroidManifest.xml in an AAB): only element names and the raw string value
   of attributes are needed (XmlNode.element=1; XmlElement.name=3, attribute=4, child=5; XmlAttribute.name=2, value=3). */
function pbFields(buf) {
  const out = [];
  let i = 0;
  const varint = () => { let r = 0; let s = 0; let b; do { b = buf[i++]; r += (b & 0x7f) * Math.pow(2, s); s += 7; } while (b & 0x80); return r; };
  while (i < buf.length) {
    const k = varint(); const f = Math.floor(k / 8); const w = k & 7;
    if (w === 0) out.push([f, varint()]);
    else if (w === 2) { const n = varint(); out.push([f, buf.subarray(i, i + n)]); i += n; }
    else if (w === 1) { out.push([f, buf.subarray(i, i + 8)]); i += 8; }
    else if (w === 5) { out.push([f, buf.subarray(i, i + 4)]); i += 4; }
    else throw new Error('manifest protobuf: wire type ' + w);
  }
  return out;
}
function xmlNode(buf) {
  const el = pbFields(buf).find((x) => x[0] === 1);
  if (!el) return null;
  const node = { name: '', attrs: {}, children: [] };
  pbFields(el[1]).forEach(([f, v]) => {
    if (f === 3) node.name = v.toString('utf8');
    else if (f === 4) {
      const a = {};
      pbFields(v).forEach(([af, av]) => { if (af === 2) a.name = av.toString('utf8'); if (af === 3) a.value = av.toString('utf8'); });
      if (a.name) node.attrs[a.name] = a.value;
    } else if (f === 5) { const c = xmlNode(v); if (c) node.children.push(c); }
  });
  return node;
}

function forEachLine(file, fn) {
  const fd = fs.openSync(file, 'r');
  const dec = new TextDecoder('utf-8');
  const buf = Buffer.alloc(1 << 22);
  let rest = '';
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      const parts = (rest + dec.decode(buf.subarray(0, n), { stream: true })).split('\n');
      rest = parts.pop();
      parts.forEach(fn);
    }
    if (rest) fn(rest);
  } finally { fs.closeSync(fd); }
}

/* Every class of the AAB's dex files: descriptor → { members: Set of field/method names, ann: { cls, methods } }
   where ann keeps only Capacitor annotations ({ type, text }). dexdump -a prints a class's annotation block
   ("Class #N annotations:") before its body ("Class #N -"). */
function dexClasses(aab, annotationTypes) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-dex-'));
  try {
    run('unzip', ['-o', '-q', aab, 'base/dex/*.dex', '-d', tmp]);
    const dexdump = findDexdump();
    const classes = new Map();
    fs.readdirSync(path.join(tmp, 'base/dex')).filter((f) => /\.dex$/.test(f)).forEach((f) => {
      const txt = path.join(tmp, f + '.txt');
      run(dexdump, ['-a', '-n', '-o', txt, path.join(tmp, 'base/dex', f)]);
      let ann = null; let target = null; let pending = null; let cur = null;
      forEachLine(txt, (l) => {
        let m;
        if ((m = /^Class #(\d+) annotations:/.exec(l))) { ann = { n: m[1], cls: [], methods: {} }; target = null; return; }
        if ((m = /^Class #(\d+) +-/.exec(l))) { pending = ann && ann.n === m[1] ? ann : null; ann = null; target = null; return; }
        if ((m = /^  Class descriptor  : '(.*)'$/.exec(l))) { cur = { members: new Set(), ann: pending || { cls: [], methods: {} } }; classes.set(m[1], cur); pending = null; return; }
        if (ann) {
          if (l === 'Annotations on class') { target = ann.cls; return; }
          if ((m = /^Annotations on method #\d+ '(.*)'$/.exec(l))) { target = ann.methods[m[1]] = ann.methods[m[1]] || []; return; }
          if (/^Annotations on /.test(l)) { target = null; return; }
          if (target && (m = /^  VISIBILITY_RUNTIME (L[^;]+;)(.*)$/.exec(l)) && annotationTypes.has(m[1])) target.push({ type: m[1], text: m[2].trim() });
          return;
        }
        if (cur && (m = /^      name          : '(.*)'$/.exec(l))) cur.members.add(m[1]);
      });
    });
    return classes;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/* R8 can rename the annotation types without changing the annotated JavaScript entry points. */
function parseMapping(text) {
  const classes = new Map();
  for (const [, original, obfuscated] of text.matchAll(/^(\S+) -> (\S+):$/gm)) classes.set(original, obfuscated);
  return classes;
}

const descriptor = (fqcn) => 'L' + fqcn.replace(/\./g, '/') + ';';
const PLUGIN_ANNOTATION = 'com.getcapacitor.annotation.CapacitorPlugin';
const PLUGIN_METHOD = 'com.getcapacitor.PluginMethod';
const CALLBACKS = ['com.getcapacitor.annotation.ActivityCallback', 'com.getcapacitor.annotation.PermissionCallback'];

/* App Capacitor plugins from the sources: { cls, fqcn, pluginName, methods: [{ name, type }] } */
function appPlugins() {
  const dir = path.join(REPO, 'android/app/src/main/java');
  const out = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return walk(p);
    if (!/\.(kt|java)$/.test(e.name)) return;
    const src = fs.readFileSync(p, 'utf8');
    const pkg = (/^package\s+([\w.]+)/m.exec(src) || [])[1];
    const m = /@CapacitorPlugin\s*\(([^)]*)\)\s*(?:(?:public|open|final)\s+)*class\s+(\w+)/.exec(src);
    if (!m) return;
    const methods = [];
    const re = /@(PluginMethod|ActivityCallback|PermissionCallback)\b(?:\s*\([^)]*\))?\s*(?:(?:public|private|protected|internal|override|final|suspend)\s+)*(?:fun\s+|[\w.<>\[\]]+\s+)(\w+)\s*\(/g;
    let r;
    while ((r = re.exec(src.slice(m.index)))) methods.push({ name: r[2], type: r[1] === 'PluginMethod' ? PLUGIN_METHOD : 'com.getcapacitor.annotation.' + r[1] });
    out.push({ cls: m[2], fqcn: pkg + '.' + m[2], pluginName: (/name\s*=\s*"(\w+)"/.exec(m[1]) || [])[1], methods });
  });
  walk(dir);
  return out;
}

/* Release AAB: signature, embedded manifest, R8 mapping, dex survivors and native symbols. */
function verifyReleaseAab(label, aab, spec) {
  const L = label + ': ';
  const v = run(path.join(JAVA_HOME, 'bin/jarsigner'), ['-verify', '-verbose', '-certs', aab], { maxBuffer: 1 << 26 });
  check(L + 'AAB signature verifies', /jar verified/.test(v));
  check(L + 'signed by the GymQuest upload key (not the debug key)', /CN=GymQuest/.test(v) && !/Android Debug/.test(v));

  const names = zipNames(aab);
  const manifest = xmlNode(zipRead(aab, 'base/manifest/AndroidManifest.xml'));
  const pkg = manifest.attrs.package;
  check(L + 'package surotvsk.gymapp', pkg === 'surotvsk.gymapp', pkg);
  const app = manifest.children.find((c) => c.name === 'application') || { attrs: {}, children: [] };
  check(L + 'not debuggable', app.attrs.debuggable !== 'true', app.attrs.debuggable);
  const vn = manifest.attrs.versionName || '';
  check(L + 'versionName carries CACHE_VERSION (' + vn + ')', !!spec.cache && vn.includes(spec.cache));
  check(L + 'versionCode ' + spec.versionCode, Number(manifest.attrs.versionCode) === spec.versionCode, manifest.attrs.versionCode);
  if (spec.watch) {
    check(L + 'declares the watch hardware feature', manifest.children.some((c) => c.name === 'uses-feature' && c.attrs.name === 'android.hardware.type.watch'));
    check(L + 'standalone=false meta-data', app.children.some((c) => c.name === 'meta-data' && c.attrs.name === 'com.google.android.wearable.standalone' && c.attrs.value === 'false'));
  }

  /* R8: the mapping is embedded in the AAB (Play deobfuscation) and really renamed app classes */
  check(L + 'proguard mapping embedded in the AAB', names.includes(MAPPING_ENTRY));
  const mapping = parseMapping(zipRead(aab, MAPPING_ENTRY).toString('utf8'));
  const renamed = [...mapping].filter(([orig, obfuscated]) => obfuscated !== orig);
  const renamedApp = renamed.filter(([orig]) => orig.startsWith('surotvsk.gymapp.'));
  check(L + 'R8 obfuscated app classes (' + renamedApp.length + ' of ' + renamed.length + ' renamed classes)', renamedApp.length > 0);

  /* every manifest component exists in the dex under its declared name (and is not renamed by R8) */
  const annotation = (name) => descriptor(mapping.get(name) || name);
  const dex = dexClasses(aab, new Set(spec.watch ? [] : [PLUGIN_ANNOTATION, PLUGIN_METHOD, ...CALLBACKS].map(annotation)));
  const comps = app.children.filter((c) => /^(activity|service|receiver|provider)$/.test(c.name) && c.attrs.name);
  const missing = [];
  comps.forEach((c) => {
    const n = c.attrs.name;
    const full = n.startsWith('.') ? pkg + n : (n.includes('.') ? n : pkg + '.' + n);
    if (!dex.has(descriptor(full))) missing.push(full);
  });
  check(L + 'all ' + comps.length + ' manifest components kept under their names', comps.length > 0 && missing.length === 0, missing);
  const alias = app.children.filter((c) => c.name === 'activity-alias');
  check(L + 'activity-alias targets kept', alias.every((c) => dex.has(descriptor(c.attrs.targetActivity.startsWith('.') ? pkg + c.attrs.targetActivity : c.attrs.targetActivity))));

  /* native debug symbols: every native lib has them unless it ships stripped upstream */
  const libs = names.filter((n) => /^base\/lib\/[^/]+\/[^/]+\.so$/.test(n));
  const bare = libs.filter((n) => !names.some((s) => s.startsWith(SYMBOLS_DIR + n.split('/')[2] + '/' + n.split('/')[3] + '.')));
  const unexpected = bare.filter((n) => !STRIPPED_UPSTREAM.has(n.split('/')[3]));
  check(L + 'native libs without debug symbols are only the known upstream-stripped ones', unexpected.length === 0, unexpected);
  if (bare.length) console.log('  note: ' + L + bare.length + ' of ' + libs.length + ' native libs have no debug symbols (shipped stripped upstream): ' + [...new Set(bare.map((n) => n.split('/')[3]))].join(', '));
  return { dex, vn, annotation };
}

/* Phone: Capacitor plugins keep class name, @CapacitorPlugin name and annotated methods. */
function verifyPhonePlugins(aab, r) {
  const plugins = appPlugins();
  const hasAnn = (list, type, text) => list.some((a) => a.type === type && (!text || a.text.includes(text)));
  plugins.forEach((p) => {
    const c = r.dex.get(descriptor(p.fqcn));
    const bad = [];
    if (!c) bad.push('class missing from dex');
    if (c && !hasAnn(c.ann.cls, r.annotation(PLUGIN_ANNOTATION), 'name="' + p.pluginName + '"')) bad.push('@CapacitorPlugin(name="' + p.pluginName + '") lost');
    if (!p.methods.length) bad.push('no annotated methods found in the source');
    p.methods.forEach((mt) => {
      if (c && !c.members.has(mt.name)) bad.push(mt.name + ' missing');
      else if (c && !hasAnn(c.ann.methods[mt.name] || [], r.annotation(mt.type))) bad.push(mt.name + ' lost ' + mt.type);
    });
    check('phone: plugin ' + p.pluginName + ' (' + p.cls + ', ' + p.methods.length + ' annotated methods) retained', bad.length === 0, bad);
  });
  /* Capacitor's own plugins, as listed inside the AAB (kept by Capacitor's consumer rules) */
  const listed = JSON.parse(zipRead(aab, 'base/assets/capacitor.plugins.json').toString('utf8'));
  check('phone: capacitor.plugins.json in the AAB lists plugins', listed.length > 0);
  listed.forEach((e) => {
    const c = r.dex.get(descriptor(e.classpath));
    const hasMethod = !!c && Object.values(c.ann.methods).some((l) => hasAnn(l, r.annotation(PLUGIN_METHOD)));
    check('phone: ' + e.pkg + ' (' + e.classpath + ') retained', !!c && hasAnn(c.ann.cls, r.annotation(PLUGIN_ANNOTATION)) && hasMethod);
  });
}

(async () => {
  let server;
  try {
    if (!process.env.GQ_SKIP_BUILD) {
      run('bash', ['tools/android/build-www.sh'], { cwd: REPO });
      run('npx', ['cap', 'sync', 'android'], { cwd: REPO });
      run('sh', ['./gradlew', ':app:bundleRelease', ':wear:bundleRelease', '--console=plain', '-q'], { cwd: path.join(REPO, 'android'), env: Object.assign({}, process.env, { JAVA_HOME }) });
    }
    /* splash a farba ikony oznámení sledujú logo Gym-Lift (nezávisí od zostaveného AAB) */
    const cfg = JSON.parse(fs.readFileSync(path.join(REPO, 'capacitor.config.json'), 'utf8'));
    const logoBg = (/<color name="ic_launcher_background">(#[0-9A-Fa-f]{6})<\/color>/.exec(fs.readFileSync(path.join(REPO, 'android/app/src/main/res/values/ic_launcher_background.xml'), 'utf8')) || [])[1] || '';
    const plug = cfg.plugins || {};
    check('splash backgroundColor = launcher background (' + logoBg + ')', !!logoBg && String((plug.SplashScreen || {}).backgroundColor).toLowerCase() === logoBg.toLowerCase(), (plug.SplashScreen || {}).backgroundColor);
    check('notification iconColor = logo ink #121212', String((plug.LocalNotifications || {}).iconColor).toLowerCase() === '#121212', (plug.LocalNotifications || {}).iconColor);
    const cache = (/CACHE_VERSION\s*=\s*'(v\d+)'/.exec(fs.readFileSync(path.join(REPO, 'sw.js'), 'utf8')) || [])[1];
    const versionCode = Number(fs.readFileSync(path.join(REPO, 'tools/android/version.txt'), 'utf8').trim());
    check('release AAB built (phone)', fs.existsSync(AAB));
    check('release AAB built (watch)', fs.existsSync(WEAR_AAB));
    const mb = fs.statSync(AAB).size / 1048576;
    check('phone AAB ≤ 40 MB (' + mb.toFixed(1) + ' MB)', mb <= 40);

    const phone = verifyReleaseAab('phone', AAB, { modDir: 'android/app', versionCode, cache, watch: false });
    const wear = verifyReleaseAab('watch', WEAR_AAB, { modDir: 'android/wear', versionCode: 1000000 + versionCode, cache, watch: true });
    check('phone and watch share versionName', phone.vn === wear.vn, [phone.vn, wear.vn]);
    verifyPhonePlugins(AAB, phone);
    check('phone: dynamically selected reminder icon survives resource shrinking',
      zipRead(AAB, 'base/resources.pb').includes(Buffer.from('ic_stat_gq')));
    const capCfg = JSON.parse(zipRead(AAB, 'base/assets/capacitor.config.json').toString('utf8'));
    check('WebView debugging not forced on', !(capCfg.android && capCfg.android.webContentsDebuggingEnabled === true));

    const tracked = run('git', ['ls-files'], { cwd: REPO }).split('\n');
    const bad = tracked.filter((f) => /\.jks$|\.keystore$|google-services\.json$|^www\/|local\.properties$|gradle\.properties$/.test(f) && !/^android\/gradle\.properties$/.test(f));
    check('no keystore / google-services.json / www / local.properties in git', bad.length === 0, bad);

    /* privacy.html */
    check('privacy.html exists', fs.existsSync(path.join(REPO, 'privacy.html')));
    server = await startServerOnce(os.tmpdir());
    const b = new Browser('privacy-' + Date.now().toString(36), 9945, path.join(os.tmpdir(), 'gq-android', 'profiles'));
    const p = await b.launch();
    const errs = [];
    p.c.on('Runtime.exceptionThrown', (e) => errs.push(String(e.exceptionDetails.text)));
    await p.c.send('Log.enable');
    p.c.on('Log.entryAdded', (e) => { if (e.entry.level === 'error' && !/favicon/.test(e.entry.url || '')) errs.push(e.entry.text); });
    await p.navigate(BASE + 'privacy.html', { noReady: true });
    const en = await p.eval(`document.body.innerText`);
    check('privacy: Health Connect section (heart rate, never shared)', /Health Connect/.test(en) && /heart rate/i.test(en) && /never/i.test(en));
    check('privacy: notifications / Firebase', /Firebase/i.test(en) && /notification/i.test(en));
    check('privacy: account deletion steps (real button label)', /Delete my community account/.test(en) && /surotvsk\.github\.io\/Gymquest/.test(en));
    check('privacy: contact section', /Contact/.test(en));
    check('privacy: mentions Android\'s own backup to Google Drive', /Android backup|Android.s backup/i.test(en) && /Google Drive/.test(en));
    await p.eval(`(document.querySelector('[data-lang="sk"]') && document.querySelector('[data-lang="sk"]').click(), true)`);
    const sk = await p.eval(`document.body.innerText`);
    check('privacy: Slovak version', /Zásady ochrany súkromia/.test(sk) && /Health Connect/.test(sk));
    check('privacy: no console errors', errs.length === 0, errs);
    b.killHard(true);
  } catch (e) {
    check('no exception', false, String(e && (e.stderr || e.stack) || e).slice(0, 1500));
  } finally {
    closeAll();
    if (server) server.close();
    console.log(`\n${t.pass} passed, ${t.fail} failed`);
    process.exit(t.fail ? 1 : 0);
  }
})();

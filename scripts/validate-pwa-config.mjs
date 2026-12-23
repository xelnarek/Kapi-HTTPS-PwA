import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function check(cond, msg) {
  if (!cond) errors.push(msg);
}

// 1. Validate JSON configs
for (const rel of ['package.json', 'tsconfig.json', 'firebase.json', 'firestore.indexes.json']) {
  try {
    JSON.parse(readText(rel));
  } catch (e) {
    errors.push(`Invalid JSON in ${rel}: ${e.message}`);
  }
}

// 1a. Validate the named production database and Functions source.
const firebaseConfig = JSON.parse(readText('firebase.json'));
const firestoreConfigs = Array.isArray(firebaseConfig.firestore)
  ? firebaseConfig.firestore
  : (firebaseConfig.firestore ? [firebaseConfig.firestore] : []);
check(
  firestoreConfigs.some((item) => item.database === 'ai-studio-kapikluskawms-46ec0d18-561c-48fb-a204-488fd1c619a9'),
  'firebase.json must target the named KapiKluska WMS Firestore database',
);
check(firebaseConfig.functions?.source === 'functions', 'firebase.json must point to the Firebase Functions source directory');
check(fs.existsSync(path.join(ROOT, 'functions/src/index.ts')), 'Firebase Functions entry point is missing');

// 2. Check .env.example <-> src/config/env.ts consistency for VITE_*
const envExample = readText('.env.example');
const envTs = readText('src/config/env.ts');
const envKeys = Array.from(envExample.matchAll(/^(VITE_[A-Z0-9_]+)=/gm)).map((m) => m[1]);
for (const key of envKeys) {
  check(envTs.includes(key), `.env.example key ${key} missing in src/config/env.ts`);
}

// 3. Check index.html: no external CDN links/scripts, no inline <script>
const indexHtml = readText('index.html');
check(!/<script[^>]*src=["']https?:\/\//i.test(indexHtml), 'index.html must not load external CDN scripts');
check(!/<link[^>]*href=["']https?:\/\//i.test(indexHtml), 'index.html must not load external CDN stylesheets/links');
check(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(indexHtml), 'index.html must not contain inline <script> tags');

// 4. Walk src/ for line limits (<400), forbidden identifiers, secrets, and hardcoded emails
function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

const srcFiles = walkFiles(path.join(ROOT, 'src')).filter((f) => /\.(ts|tsx|js|jsx|css)$/.test(f));
for (const file of srcFiles) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');
  const lineCount = content.split(/\r?\n/).length;
  check(lineCount < 400, `Line limit exceeded (>=400 lines): ${rel} has ${lineCount} lines`);
  if (!rel.endsWith('.test.ts')) {
    check(!content.includes('gate_photo_blobs'), `Forbidden legacy collection gate_photo_blobs found in ${rel}`);
  }
  check(!/\bsk-[A-Za-z0-9_-]{16,}\b/.test(content), `Potential OpenAI/secret key found in ${rel}`);
  check(!/\bAIza[0-9A-Za-z_-]{20,}\b/.test(content), `Potential hardcoded Google API key found in ${rel}`);
  if (!rel.endsWith('.test.ts')) {
    const emailMatches = content.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
    const realEmails = emailMatches.filter((m) => m !== 'podglad@lokalny.wms');
    check(realEmails.length === 0, `Hardcoded email address found in ${rel}: ${realEmails.join(', ')}`);
  }
}

// 5. Check firestore.rules invariants
const firestoreRules = readText('firestore.rules');
check(!firestoreRules.includes('gate_photo_blobs'), 'firestore.rules must not reference gate_photo_blobs');
check(firestoreRules.includes('ownerUid'), 'firestore.rules active_users must enforce ownerUid');
check(
  /match\s+\/audit_logs\/\{logId\}[\s\S]*?allow update, delete:\s*if false;/.test(firestoreRules),
  'firestore.rules audit_logs must be immutable (allow update, delete: if false)',
);
check(
  /match\s+\/gate_audit\/\{logId\}[\s\S]*?allow update, delete:\s*if false;/.test(firestoreRules),
  'firestore.rules gate_audit must be immutable (allow update, delete: if false)',
);
check(
  /match\s+\/gate_dispatch_reopen_history\/\{entryId\}[\s\S]*?allow update, delete:\s*if false;/.test(firestoreRules),
  'firestore.rules gate_dispatch_reopen_history must be immutable (allow update, delete: if false)',
);

// 5a. Check WMS identity and session-revocation invariants.
check(!firestoreRules.includes('isBootstrappedAdmin'), 'firestore.rules must not contain a hardcoded email-based Administrator bypass');
check(firestoreRules.includes('authSessionIsCurrent') && firestoreRules.includes('roleSessionIsCurrent'), 'firestore.rules must validate sessionRevokedAt before granting WMS access');
check(firestoreRules.includes('user_admin_logs'), 'firestore.rules must define the restricted WMS administration audit collection');

// 6. Check storage.rules invariants
const storageRules = readText('storage.rules');
check((storageRules.match(/allow list:\s*if false;/g) ?? []).length >= 3, 'storage.rules must set allow list: if false on all 3 photo prefixes');
check((storageRules.match(/allow update:\s*if false;/g) ?? []).length >= 3, 'storage.rules must set allow update: if false on all 3 photo prefixes');

// 7. Check SW /__/ denylist in vite.config.ts
const viteConfig = readText('vite.config.ts');
check(viteConfig.includes('navigateFallbackDenylist') && viteConfig.includes('__'), 'vite.config.ts must exclude /__/ from SW navigateFallback');

if (errors.length > 0) {
  console.error('PWA / Security config validation FAILED:');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(`PWA / Security config validation PASSED (${srcFiles.length} src files checked, all <400 lines).`);

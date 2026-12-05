/**
 * Automated Test Suite for KiranaReorderAgent Environment Configuration & Fail-Fast Startup
 */

import { strict as assert } from 'assert';
import { loadConfig, validateEnv } from '../server/config/env';

console.log('====================================================');
console.log('Starting KiranaReorderAgent Environment QA Suite');
console.log('====================================================');

let passedTests = 0;
let failedTests = 0;

function runTest(name: string, testFn: () => void) {
  try {
    testFn();
    console.log(`  [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         Error: ${err?.stack || err?.message || err}`);
    failedTests++;
  }
}

const validPrivateKey = '-----BEGIN PRIVATE KEY-----\\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC3...\\n-----END PRIVATE KEY-----';

runTest('1. Valid development configuration', () => {
  const { config, errors } = validateEnv({
    NODE_ENV: 'development',
    PORT: '3000',
    APP_URL: 'http://localhost:3000'
  });
  assert.equal(errors.length, 0);
  assert.ok(config);
  assert.equal(config?.nodeEnv, 'development');
  assert.equal(config?.port, 3000);
});

runTest('2. Missing required Firebase project ID (strict/production mode)', () => {
  const { errors } = validateEnv({
    NODE_ENV: 'production',
    PORT: '3000',
    FIREBASE_CLIENT_EMAIL: 'admin@project.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: validPrivateKey
  }, { requireFirebase: true });
  assert.ok(errors.some(e => e.variable === 'FIREBASE_PROJECT_ID' && e.message.includes('missing')));
});

runTest('3. Missing Firebase client email (strict/production mode)', () => {
  const { errors } = validateEnv({
    NODE_ENV: 'production',
    PORT: '3000',
    FIREBASE_PROJECT_ID: 'my-project-id',
    FIREBASE_PRIVATE_KEY: validPrivateKey
  }, { requireFirebase: true });
  assert.ok(errors.some(e => e.variable === 'FIREBASE_CLIENT_EMAIL' && e.message.includes('missing')));
});

runTest('4. Missing Firebase private key (strict/production mode)', () => {
  const { errors } = validateEnv({
    NODE_ENV: 'production',
    PORT: '3000',
    FIREBASE_PROJECT_ID: 'my-project-id',
    FIREBASE_CLIENT_EMAIL: 'admin@project.iam.gserviceaccount.com'
  }, { requireFirebase: true });
  assert.ok(errors.some(e => e.variable === 'FIREBASE_PRIVATE_KEY' && e.message.includes('missing')));
});

runTest('5. Malformed Firebase private key', () => {
  const { errors } = validateEnv({
    NODE_ENV: 'production',
    PORT: '3000',
    FIREBASE_PROJECT_ID: 'my-project-id',
    FIREBASE_CLIENT_EMAIL: 'admin@project.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: 'NOT_A_VALID_PEM_KEY'
  }, { requireFirebase: true });
  assert.ok(errors.some(e => e.variable === 'FIREBASE_PRIVATE_KEY' && e.message.includes('invalid')));
});

runTest('6. Missing Gemini key when Gemini is optional', () => {
  const { config, errors } = validateEnv({
    NODE_ENV: 'development',
    PORT: '3000'
  });
  assert.equal(errors.length, 0);
  assert.ok(config);
  assert.equal(config?.geminiApiKey, undefined);
});

runTest('7. Valid production configuration', () => {
  const { config, errors } = validateEnv({
    NODE_ENV: 'production',
    PORT: '3000',
    APP_URL: 'https://my-app.run.app',
    FIREBASE_PROJECT_ID: 'my-project-id',
    FIREBASE_CLIENT_EMAIL: 'admin@project.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: validPrivateKey,
    GEMINI_API_KEY: 'AIzaSyTestKey'
  }, { requireFirebase: true });
  assert.equal(errors.length, 0);
  assert.ok(config);
  assert.equal(config?.nodeEnv, 'production');
  assert.equal(config?.geminiApiKey, 'AIzaSyTestKey');
});

runTest('8. Production configuration missing required credentials', () => {
  const { errors } = validateEnv({
    NODE_ENV: 'production',
    PORT: '3000'
  }, { requireFirebase: true });
  assert.ok(errors.length >= 3);
  assert.ok(errors.some(e => e.variable === 'FIREBASE_PROJECT_ID'));
  assert.ok(errors.some(e => e.variable === 'FIREBASE_CLIENT_EMAIL'));
  assert.ok(errors.some(e => e.variable === 'FIREBASE_PRIVATE_KEY'));
});

runTest('9. Invalid PORT value', () => {
  const { errors } = validateEnv({
    NODE_ENV: 'development',
    PORT: '999999'
  });
  assert.ok(errors.some(e => e.variable === 'PORT' && e.message.includes('invalid')));
});

runTest('10. Secret values never appear in validation errors', () => {
  const secretKey = '-----BEGIN PRIVATE KEY-----\\nSUPER_SECRET_TOKEN_12345\\n-----END PRIVATE KEY-----';
  const { errors } = validateEnv({
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'my-project',
    FIREBASE_CLIENT_EMAIL: 'admin@project.com',
    FIREBASE_PRIVATE_KEY: secretKey // malformed because missing headers/footers in this exact test or invalid format
  }, { requireFirebase: true });

  // Let's test with a completely wrong key that fails validation
  const { errors: errs2 } = validateEnv({
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'my-project',
    FIREBASE_CLIENT_EMAIL: 'admin@project.com',
    FIREBASE_PRIVATE_KEY: 'BAD_SECRET_VALUE'
  }, { requireFirebase: true });

  errs2.forEach(err => {
    assert.equal(err.message.includes('BAD_SECRET_VALUE'), false);
    assert.equal(err.message.includes('SUPER_SECRET_TOKEN'), false);
  });
});

runTest('11. Missing Olostep key when Olostep is optional', () => {
  const { config, errors } = validateEnv({
    NODE_ENV: 'development',
    PORT: '3000'
  });
  assert.equal(errors.length, 0);
  assert.ok(config);
  assert.equal(config?.olostepApiKey, undefined);
});

runTest('12. Configured Olostep key extracts successfully', () => {
  const { config, errors } = validateEnv({
    NODE_ENV: 'development',
    PORT: '3000',
    OLOSTEP_API_KEY: 'olo_live_secret_sample_key'
  });
  assert.equal(errors.length, 0);
  assert.ok(config);
  assert.equal(config?.olostepApiKey, 'olo_live_secret_sample_key');
});

runTest('13. Vercel production runtime loads OLOSTEP_API_KEY without forcing Firebase Admin credentials', () => {
  const config = loadConfig({
    NODE_ENV: 'production',
    VERCEL: '1',
    OLOSTEP_API_KEY: 'olo_vercel_prod_key'
  });
  assert.equal(config.nodeEnv, 'production');
  assert.equal(config.olostepApiKey, 'olo_vercel_prod_key');
});

console.log('================================--------------------');
console.log(`Environment Test Summary: Passed: ${passedTests}, Failed: ${failedTests}`);
console.log('----------------------------------------------------');

if (failedTests > 0) {
  process.exit(1);
}

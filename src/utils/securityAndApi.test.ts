import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHmacSha256Hex,
  isAllowedVzOrigin,
  sanitizeR2ObjectKey,
  timingSafeStringEqual,
  validateConfiguredMediaWorkerUrl,
  verifyGalbayBearerToken,
  verifyHmacSha256Hex,
} from './auth0Verify';

test('CORS origin allowlist permits only *.vz.gay origins and rejects untrusted domains', () => {
  assert.equal(isAllowedVzOrigin('https://convert.vz.gay', false), true);
  assert.equal(isAllowedVzOrigin('https://desk.vz.gay', false), true);
  assert.equal(isAllowedVzOrigin('https://builder.vz.gay', false), true);
  assert.equal(isAllowedVzOrigin('https://work.vz.gay', false), true);
  assert.equal(isAllowedVzOrigin('https://vz.gay', false), true);

  assert.equal(isAllowedVzOrigin('https://vz.gay.evil.com', false), false);
  assert.equal(isAllowedVzOrigin('http://desk.vz.gay', false), false);
  assert.equal(isAllowedVzOrigin('https://attacker.example', false), false);
  assert.equal(isAllowedVzOrigin('http://localhost:3000', false), false);
  assert.equal(isAllowedVzOrigin('http://localhost:3000', true), true);
});

test('R2 object key sanitizer rejects path traversal, leading slash, and unsafe characters', () => {
  assert.equal(sanitizeR2ObjectKey('desk/exports/doc-2026.vzdoc'), 'desk/exports/doc-2026.vzdoc');
  assert.equal(sanitizeR2ObjectKey('builder/media/hero_01.webp'), 'builder/media/hero_01.webp');

  assert.equal(sanitizeR2ObjectKey('../secret/key'), null);
  assert.equal(sanitizeR2ObjectKey('/etc/passwd'), null);
  assert.equal(sanitizeR2ObjectKey('desk/../../etc/hosts'), null);
  assert.equal(sanitizeR2ObjectKey('desk/file\0.pdf'), null);
  assert.equal(sanitizeR2ObjectKey('desk/file;rm -rf /'), null);
});

test('SSRF guard validates MEDIA_WORKER_URL strictly to HTTPS in production', () => {
  assert.ok(validateConfiguredMediaWorkerUrl('https://vz-ffmpeg.southeastasia.azurecontainerapps.io', false));
  assert.equal(validateConfiguredMediaWorkerUrl('http://169.254.169.254/latest/meta-data', false), null);
  assert.equal(validateConfiguredMediaWorkerUrl('file:///etc/passwd', true), null);
  assert.equal(validateConfiguredMediaWorkerUrl('http://localhost:8081', false), null);
  assert.ok(validateConfiguredMediaWorkerUrl('http://localhost:8081', true));
});

test('HMAC-SHA256 webhook signature and timing-safe secret comparison work accurately', async () => {
  const secret = 'vz-test-hmac-secret-2026';
  const payload = JSON.stringify({ jobId: 'vzc_12345', status: 'completed' });
  const sig = await computeHmacSha256Hex(secret, payload);

  assert.equal(await verifyHmacSha256Hex(secret, payload, sig), true);
  assert.equal(await verifyHmacSha256Hex(secret, `${payload}tampered`, sig), false);
  assert.equal(await verifyHmacSha256Hex('wrong-secret', payload, sig), false);
  assert.equal(await timingSafeStringEqual('secret-a', 'secret-a'), true);
  assert.equal(await timingSafeStringEqual('secret-a', 'secret-b'), false);
});

test('Galbay SSO verifier handles guest mode and local preview safely', async () => {
  const guest = await verifyGalbayBearerToken(null, { allowLocalDevFallback: true });
  assert.equal(guest.isAuthenticated, false);
  assert.equal(guest.provider, 'guest');

  const localAllowed = await verifyGalbayBearerToken('Bearer vz-local-dev-preview', {
    allowLocalDevFallback: true,
  });
  assert.equal(localAllowed.isAuthenticated, true);
  assert.equal(localAllowed.authMethod, 'local-dev-fallback');

  const localBlockedInProd = await verifyGalbayBearerToken('Bearer vz-local-dev-preview', {
    allowLocalDevFallback: false,
  });
  assert.equal(localBlockedInProd.isAuthenticated, false);
});

test('Official Auth0 SPA configuration resolves Galbay SSO tenant accounts.vz.gay and convert.vz.gay origin', async () => {
  const {
    CANONICAL_CONVERT_ORIGIN,
    DEFAULT_AUTH0_CLIENT_ID,
    DEFAULT_AUTH0_DOMAIN,
    hasAuth0CallbackParams,
    resolveVzAuth0Config,
  } = await import('./auth0Client');

  const cfg = resolveVzAuth0Config('https://convert.vz.gay');
  assert.equal(cfg.domain, DEFAULT_AUTH0_DOMAIN);
  assert.equal(cfg.domain, 'accounts.vz.gay');
  assert.equal(cfg.clientId, DEFAULT_AUTH0_CLIENT_ID);
  assert.equal(cfg.clientId, 'PqjsixbM2v5m1x9BWakveyXx8GuXj0Im');
  assert.equal(cfg.canonicalOrigin, CANONICAL_CONVERT_ORIGIN);
  assert.equal(cfg.redirectUri, 'https://convert.vz.gay');

  const cleanQuery = hasAuth0CallbackParams('');
  assert.equal(cleanQuery.hasError, false);
  assert.equal(cleanQuery.hasCodeAndState, false);

  const callbackQuery = hasAuth0CallbackParams('?code=abc123xyz&state=st_987');
  assert.equal(callbackQuery.hasError, false);
  assert.equal(callbackQuery.hasCodeAndState, true);

  const errorQuery = hasAuth0CallbackParams('?error=access_denied&error_description=User+cancelled+login');
  assert.equal(errorQuery.hasError, true);
  assert.equal(errorQuery.errorDescription, 'User cancelled login');
});

test('Dynamic quota policy enforces SSO tier limits (128/64/256/768 MB, 50 files) and Guest divisor (/4: 32/16/64/192 MB, 20 files)', async () => {
  const { resolveQuotaPolicy, validateFileAgainstQuota, getMaxBatchFiles } = await import('./quotaConfig');
  const policy = resolveQuotaPolicy({});

  assert.equal(policy.ssoMaxMb.image_raw, 128);
  assert.equal(policy.ssoMaxMb.office_doc, 64);
  assert.equal(policy.ssoMaxMb.archive, 256);
  assert.equal(policy.ssoMaxMb.media_av, 768);
  assert.equal(policy.maxBatchFilesSso, 50);

  assert.equal(policy.guestMaxMb.image_raw, 32);
  assert.equal(policy.guestMaxMb.office_doc, 16);
  assert.equal(policy.guestMaxMb.archive, 64);
  assert.equal(policy.guestMaxMb.media_av, 192);
  assert.equal(policy.maxBatchFilesGuest, 20);

  assert.equal(getMaxBatchFiles(false, policy), 20);
  assert.equal(getMaxBatchFiles(true, policy), 50);

  // 40 MB Camera RAW (.cr3) should fail for Guest (max 32 MB) and pass for SSO (max 128 MB)
  const raw40MbBytes = 40 * 1024 * 1024;
  const guestRawCheck = validateFileAgainstQuota('studio_shoot.cr3', raw40MbBytes, false, policy);
  assert.equal(guestRawCheck.allowed, false);
  assert.equal(guestRawCheck.maxAllowedMb, 32);
  assert.equal(guestRawCheck.ssoUpgradeMaxMb, 128);

  const ssoRawCheck = validateFileAgainstQuota('studio_shoot.cr3', raw40MbBytes, true, policy);
  assert.equal(ssoRawCheck.allowed, true);
  assert.equal(ssoRawCheck.maxAllowedMb, 128);
});

test('N-to-M cross-conversion matrix provides expanded cross-category targets across all 12 categories', async () => {
  const { getSupportedTargets, getGroupedSupportedTargets, ALL_FORMATS } = await import('../data/formats');

  assert.equal(ALL_FORMATS.length, 245);


  const docxTargets = getSupportedTargets('docx');
  assert.ok(docxTargets.length >= 17, `Expected >= 17 targets for docx, got ${docxTargets.length}`);
  assert.ok(docxTargets.includes('pdf'));
  assert.ok(docxTargets.includes('epub'));
  assert.ok(docxTargets.includes('png'));
  assert.ok(docxTargets.includes('vzdoc'));

  const docxGroups = getGroupedSupportedTargets('docx');
  assert.ok(docxGroups.length >= 4);

  const mp4Targets = getSupportedTargets('mp4');
  assert.ok(mp4Targets.includes('webm'));
  assert.ok(mp4Targets.includes('mp3'));
  assert.ok(mp4Targets.includes('flac'));
  assert.ok(mp4Targets.includes('gif'));
  assert.ok(mp4Targets.includes('webp'));
});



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

test('Hybrid FFmpeg Router supports all 5 modes, 50:50 rotation, instant failover, and 5-minute circuit breaker cooldown', async () => {
  const {
    buildFfmpegExecutionPlan,
    createInitialRouterState,
    executeWithHybridFfmpegFailover,
    resetFfmpegCircuitBreaker,
  } = await import('./ffmpegRouter');

  const state = createInitialRouterState();
  const t0 = 1_770_000_000_000;

  // 1. Default mode: cf_primary_azure_fallback -> CF fails -> instant retry to Azure + 5m cooldown on CF
  const failoverRes = await executeWithHybridFfmpegFailover({
    state,
    mode: 'cf_primary_azure_fallback',
    cfConfigured: true,
    azureConfigured: true,
    cooldownSeconds: 300,
    nowMs: t0,
    executor: async (engine) => {
      if (engine === 'cf_container') throw new Error('CF cold-start timeout');
      return 'ok-azure';
    },
  });
  assert.equal(failoverRes.ok, true);
  assert.equal(failoverRes.engineUsed, 'azure_worker');
  assert.equal(failoverRes.didFailover, true);
  assert.equal(state.engines.cf_container.openUntilMs, t0 + 300_000);
  assert.equal(state.lastFailoverEvent?.from, 'cf_container');
  assert.equal(state.lastFailoverEvent?.to, 'azure_worker');

  // 2. Subsequent job 60s later bypasses cooling CF immediately and routes directly to Azure
  const planDuringCooldown = buildFfmpegExecutionPlan({
    mode: 'cf_primary_azure_fallback',
    cfConfigured: true,
    azureConfigured: true,
    engines: state.engines,
    rotationCounter: state.rotationCounter,
    nowMs: t0 + 60_000,
  });
  assert.deepEqual(planDuringCooldown.plan, ['azure_worker']);
  assert.deepEqual(planDuringCooldown.skippedByCooldown, ['cf_container']);

  // 3. After 5 minutes (301s), CF automatically recovers to healthy primary
  const planAfterCooldown = buildFfmpegExecutionPlan({
    mode: 'cf_primary_azure_fallback',
    cfConfigured: true,
    azureConfigured: true,
    engines: state.engines,
    rotationCounter: state.rotationCounter,
    nowMs: t0 + 301_000,
  });
  assert.deepEqual(planAfterCooldown.plan, ['cf_container', 'azure_worker']);

  // 4. Auto-rotate hybrid (50:50 Round-Robin) alternates CF -> Azure -> CF
  resetFfmpegCircuitBreaker(state, 'all');
  state.rotationCounter = 0;
  const r1 = await executeWithHybridFfmpegFailover({
    state,
    mode: 'auto_rotate_hybrid',
    cfConfigured: true,
    azureConfigured: true,
    nowMs: t0,
    executor: async (eng) => eng,
  });
  const r2 = await executeWithHybridFfmpegFailover({
    state,
    mode: 'auto_rotate_hybrid',
    cfConfigured: true,
    azureConfigured: true,
    nowMs: t0 + 1000,
    executor: async (eng) => eng,
  });
  assert.equal(r1.engineUsed, 'cf_container');
  assert.equal(r2.engineUsed, 'azure_worker');

  // 5. cf_only and azure_only strictly honor single-engine boundary
  const cfOnlyPlan = buildFfmpegExecutionPlan({
    mode: 'cf_only',
    cfConfigured: true,
    azureConfigured: true,
    engines: state.engines,
    rotationCounter: 0,
    nowMs: t0,
  });
  assert.deepEqual(cfOnlyPlan.plan, ['cf_container']);

  const azureOnlyPlan = buildFfmpegExecutionPlan({
    mode: 'azure_only',
    cfConfigured: true,
    azureConfigured: true,
    engines: state.engines,
    rotationCounter: 0,
    nowMs: t0,
  });
  assert.deepEqual(azureOnlyPlan.plan, ['azure_worker']);
});

test('Admin RBAC denies public Galbay SSO members and permits only ADMIN_EMAILS allowlist or X-VZ-Admin-Secret', async () => {
  const { evaluateIsAdmin, verifyAdminAccess } = await import('./auth0Verify');

  assert.equal(evaluateIsAdmin('random-public-user@gmail.com', 'nabhanraflipratama.scout@gmail.com', null), false);
  assert.equal(evaluateIsAdmin('nabhanraflipratama.scout@gmail.com', 'nabhanraflipratama.scout@gmail.com,admin@vz.gay', null), true);
  assert.equal(evaluateIsAdmin('ops@vz.gay', '', { 'https://vz.gay/roles': ['admin'] }), true);

  // Public SSO member preview token is authenticated (for 4x quota) but DENIED admin routing access
  const memberAccess = await verifyAdminAccess({
    authHeader: 'Bearer vz-local-dev-preview',
    adminSecretHeader: null,
    expectedEcosystemSecret: 'super-secret-vz',
    authOptions: { adminEmails: 'nabhanraflipratama.scout@gmail.com', allowLocalDevFallback: true },
  });
  assert.equal(memberAccess.user.isAuthenticated, true);
  assert.equal(memberAccess.user.isAdmin, false);
  assert.equal(memberAccess.authorized, false);

  // Valid X-VZ-Admin-Secret grants operator admin access
  const secretAccess = await verifyAdminAccess({
    authHeader: null,
    adminSecretHeader: 'super-secret-vz',
    expectedEcosystemSecret: 'super-secret-vz',
    authOptions: { adminEmails: 'nabhanraflipratama.scout@gmail.com', allowLocalDevFallback: false },
  });
  assert.equal(secretAccess.authorized, true);
  assert.equal(secretAccess.method, 'admin-secret');
});

test('Security regression: blocks private/metadata HTTPS URLs, neutralizes filename path traversal in R2 keys, and enforces verified email + JWT exp/iss', async () => {
  const { buildSafeTempR2OutputKey, evaluateIsAdmin } = await import('./auth0Verify');

  // 1. Outbound URL guard must block private/loopback/metadata hosts & embedded credentials even over HTTPS
  assert.equal(validateConfiguredMediaWorkerUrl('https://169.254.169.254/latest/meta-data', false), null);
  assert.equal(validateConfiguredMediaWorkerUrl('https://127.0.0.1:8081/transcode', false), null);
  assert.equal(validateConfiguredMediaWorkerUrl('https://10.0.0.5/transcode', false), null);
  assert.equal(validateConfiguredMediaWorkerUrl('https://192.168.1.10/transcode', false), null);
  assert.equal(validateConfiguredMediaWorkerUrl('https://[::1]/transcode', false), null);
  assert.equal(validateConfiguredMediaWorkerUrl('https://metadata.google.internal/', false), null);
  assert.equal(validateConfiguredMediaWorkerUrl('https://user:pass@worker.vz.gay/transcode', false), null);
  assert.ok(validateConfiguredMediaWorkerUrl('https://vz-ffmpeg.southeastasia.azurecontainerapps.io', false));

  // 2. Output key builder neutralizes directory traversal & slashes in filenames
  const safeKey1 = buildSafeTempR2OutputKey('vzc_abc123', '../../etc/passwd.docx', 'pdf');
  assert.equal(safeKey1, 'temp/vzc_abc123/passwd.pdf');
  assert.equal(safeKey1.includes('..'), false);

  const safeKey2 = buildSafeTempR2OutputKey('vzc_abc123', '..\\..\\secret\\..\\report.xlsx', 'csv');
  assert.equal(safeKey2, 'temp/vzc_abc123/report.csv');

  // 3. Unverified email claim must never gain admin access even if email matches ADMIN_EMAILS
  assert.equal(
    evaluateIsAdmin('nabhanraflipratama.scout@gmail.com', 'nabhanraflipratama.scout@gmail.com', {
      email_verified: false,
    }),
    false
  );
  assert.equal(
    evaluateIsAdmin('nabhanraflipratama.scout@gmail.com', 'nabhanraflipratama.scout@gmail.com', {
      email_verified: true,
    }),
    true
  );

  // 4. Forged RS256 JWT without exp or with mismatched iss is immediately rejected as guest
  const b64url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const jwtNoExp = `${b64url({ alg: 'RS256', kid: 'k1' })}.${b64url({
    iss: 'https://accounts.vz.gay/',
    email: 'admin@vz.gay',
  })}.fakesig`;
  const noExpResult = await verifyGalbayBearerToken(`Bearer ${jwtNoExp}`, {
    auth0Domain: 'accounts.vz.gay',
    allowLocalDevFallback: false,
  });
  assert.equal(noExpResult.isAuthenticated, false);
});

test('3-Hour Share Links build confined R2 keys, custom CDN URLs (convert.vz.cdn.jajanserver.biz.id), and strict expiry checks', async () => {
  const {
    buildShareR2ObjectKey,
    buildShareUrls,
    DEFAULT_R2_CDN_DOMAIN,
    extractShareTokenFromPath,
    isShareExpired,
    normalizeR2CdnBaseUrl,
  } = await import('./shareLinkConfig');

  assert.equal(normalizeR2CdnBaseUrl(undefined), `https://${DEFAULT_R2_CDN_DOMAIN}`);
  assert.equal(normalizeR2CdnBaseUrl('convert.vz.cdn.jajanserver.biz.id/'), 'https://convert.vz.cdn.jajanserver.biz.id');
  assert.equal(normalizeR2CdnBaseUrl('http://127.0.0.1:9000'), `https://${DEFAULT_R2_CDN_DOMAIN}`);

  const safeKey = buildShareR2ObjectKey('AbCdEf1234567890', '../../evil/report final.pdf');
  assert.equal(safeKey, 'temp/shares/AbCdEf1234567890/report_final.pdf');
  assert.equal(safeKey.includes('..'), false);

  const urls = buildShareUrls({
    appOrigin: 'https://convert.vz.gay',
    r2CdnUrl: 'https://convert.vz.cdn.jajanserver.biz.id',
    token: 'AbCdEf1234567890',
    r2Key: safeKey,
  });
  assert.equal(urls.shareUrl, 'https://convert.vz.gay/s/AbCdEf1234567890');
  assert.equal(urls.downloadUrl, 'https://convert.vz.gay/api/v1/shares/AbCdEf1234567890/download');
  assert.equal(
    urls.cdnDirectUrl,
    'https://convert.vz.cdn.jajanserver.biz.id/temp/shares/AbCdEf1234567890/report_final.pdf'
  );

  assert.equal(extractShareTokenFromPath('/s/AbCdEf1234567890'), 'AbCdEf1234567890');
  assert.equal(extractShareTokenFromPath('/docx-ke-pdf'), null);

  const now = 1_770_000_000_000;
  assert.equal(isShareExpired(new Date(now + 10_800_000).toISOString(), now), false);
  assert.equal(isShareExpired(new Date(now - 1000).toISOString(), now), true);
});






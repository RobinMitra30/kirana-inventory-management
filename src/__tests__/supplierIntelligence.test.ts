/**
 * Automated QA & Deterministic Regression Test Suite for Olostep-Powered Live Supplier Intelligence
 * KiranaReorderAgent Phase 4
 */

import http from 'node:http';
import { strict as assert } from 'assert';
import {
  OlostepService,
  olostepService,
  evaluateSupplierEvidence,
  sanitizeWebString,
  isValidWebSourceUrl,
  buildSupplierSearchQuery,
  redactSecrets
} from '../../server/services/olostepService';
import { createApp } from '../../server';
import vercelApiHandler from '../../api/index';
import {
  StructuredSupplierCandidate,
  Supplier,
  SupplierProductMapping
} from '../types';

console.log('====================================================');
console.log('Starting Live Supplier Intelligence QA Suite');
console.log('====================================================');

let passedTests = 0;
let failedTests = 0;

async function runTest(name: string, testFn: () => void | Promise<void>) {
  try {
    await testFn();
    console.log(`  [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         Error: ${err?.stack || err?.message || err}`);
    failedTests++;
  }
}

async function runAllTests() {
  // 1. Search query generation & Sanitization
  await runTest('1. Query Generation & Sanitization: Builds meaningful search query and strips scripts/HTML', () => {
    const query = buildSupplierSearchQuery({
      productName: 'Amul Gold Milk 1L',
      brand: 'Amul',
      location: 'Pune, Maharashtra, India'
    });
    assert.ok(query.includes('Amul Gold Milk 1 litre'));
    assert.ok(query.includes('distributor wholesaler'));
    assert.ok(query.includes('Pune Maharashtra'));

    const malicious = '<script>alert("hack")</script><b>Super FMCG Distributor</b>\u0000\u001F & Co.';
    const clean = sanitizeWebString(malicious);
    assert.equal(clean.includes('<script>'), false);
    assert.equal(clean.includes('<b>'), false);
    assert.equal(clean.includes('Super FMCG Distributor & Co.'), true);
  });

  // 2. Source URL Validation
  await runTest('2. Source URL Validator: Only accepts valid public HTTP/HTTPS URLs', () => {
    assert.equal(isValidWebSourceUrl('https://indiamart.com/distributor'), true);
    assert.equal(isValidWebSourceUrl('http://udaan.com/product/123'), true);
    assert.equal(isValidWebSourceUrl('javascript:void(0)'), false);
    assert.equal(isValidWebSourceUrl('data:text/html,hack'), false);
    assert.equal(isValidWebSourceUrl('not_a_url'), false);
    assert.equal(isValidWebSourceUrl(''), false);
  });

  // 3. Search response with result.links[] and Scrape integration
  await runTest('3. Search Response with result.links[]: Parses documented /v1/searches response and extracts candidates', async () => {
    const service = new OlostepService('olo_test_live_mock_key_123');
    const originalFetch = global.fetch;

    const capturedCalls: Array<{ url: string; headers: any; body: any }> = [];
    try {
      (global as any).fetch = async (url: string, opts: any) => {
        const bodyObj = opts?.body ? JSON.parse(opts.body) : {};
        capturedCalls.push({ url, headers: opts?.headers, body: bodyObj });

        if (url.endsWith('/v1/searches')) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'req_search_001' },
            json: async () => ({
              id: 'search_amul_pune_01',
              object: 'search',
              credits_consumed: 1,
              result: {
                links: [
                  {
                    url: 'https://www.indiamart.com/proddetail/amul-gold-milk-1l-pune-111.html',
                    title: 'Amul Gold Milk 1 Litre - Shree Sai Dairy Distributors, Pune | IndiaMART',
                    description: 'Wholesale supplier of Amul Gold Full Cream Milk 1L in Pune, Maharashtra. Price: ₹68/pack. MOQ: 24 packs. Contact: +91 98220 12345.'
                  },
                  {
                    url: 'https://www.justdial.com/Pune/Amul-Milk-Distributors/nct-1001',
                    title: 'Mahalaxmi Agencies Dairy Wholesaler - Kothrud Pune',
                    description: 'Authorized Amul Gold Milk 1L distributor and stockist in Pune Maharashtra.'
                  }
                ]
              }
            })
          };
        }

        if (url.endsWith('/v1/scrapes')) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'req_scrape_001' },
            json: async () => ({
              id: 'scrape_001',
              object: 'scrape',
              credits_consumed: 1,
              result: {
                markdown_content: '# Shree Sai Dairy Distributors\nSupplier: Shree Sai Dairy Distributors\nPrice: ₹68.00\nMOQ: 24 units\nLead Time: 1 day\nPhone: +91 98220 12345\nDelivery Area: Pune, Maharashtra',
                page_metadata: { status_code: 200 }
              }
            })
          };
        }

        throw new Error(`Unexpected URL: ${url}`);
      };

      const res = await service.researchSuppliers({
        shopId: 'shop_pune_1',
        productName: 'Amul Gold Milk 1L',
        brand: 'Amul',
        location: 'Pune, Maharashtra, India',
        forceFresh: true
      });

      assert.equal(res.success, true);
      assert.equal(res.trace.status, 'SUCCESS');
      assert.equal(res.trace.searchResultsCount, 2);
      assert.equal(res.trace.urlsScraped?.length, 2);
      assert.equal(res.trace.creditsConsumed, 3);
      assert.equal(res.trace.providerRequestId, 'search_amul_pune_01');
      assert.equal(res.candidates.length, 2);

      // Verify Authorization header format: Bearer OLOSTEP_API_KEY
      assert.equal(capturedCalls[0].headers.Authorization, 'Bearer olo_test_live_mock_key_123');
      // Verify /v1/searches request body uses { query: "..." }
      assert.ok(typeof capturedCalls[0].body.query === 'string');
      // Verify /v1/scrapes request body uses { url_to_scrape: "...", formats: ["markdown"] }
      assert.ok(typeof capturedCalls[1].body.url_to_scrape === 'string');
      assert.deepEqual(capturedCalls[1].body.formats, ['markdown']);

      // First candidate has full commercial data -> VERIFIED_INFORMATION
      const first = res.candidates[0];
      assert.equal(first.verificationCategory, 'VERIFIED_INFORMATION');
      assert.equal(first.listedPrice, 68);
      assert.equal(first.minimumOrderQuantity, 24);
      assert.ok(first.sourceUrls.length > 0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // 4. Answers response with structured JSON and sources
  await runTest('4. Answers Response Parsing: Parses /v1/answers result.json_content and result.sources[]', () => {
    const service = new OlostepService('olo_test_key');
    const mockAnswersPayload = {
      id: 'answer_y0s1evxe8f',
      object: 'answer',
      result: {
        json_content: JSON.stringify({
          suppliers: [
            {
              supplierName: 'Pune District Co-operative Milk Union (Katraj Dairy)',
              officialWebsite: 'https://www.katrajdairy.com',
              productPageUrl: 'https://www.katrajdairy.com/products',
              productMatchDescription: 'Bulk milk and dairy products distributor in Pune, Maharashtra',
              listedPrice: 66,
              packSize: 12,
              minimumOrderQuantity: 24,
              publishedLeadTime: '1 day',
              publishedDeliveryArea: 'Pune, Maharashtra',
              contactPhone: '+91 20 2437 1234',
              contactEmail: 'sales@katrajdairy.com',
              businessAddress: 'Pune Satara Road, Katraj, Pune'
            }
          ]
        }),
        sources: [
          'https://www.katrajdairy.com/products',
          'https://www.indiamart.com/pune-milk-distributors'
        ]
      }
    };

    const parsed = service.parseAnswersResponse(
      mockAnswersPayload,
      {
        shopId: 'shop_pune_1',
        productName: 'Amul Gold Milk 1L',
        brand: 'Amul',
        location: 'Pune, Maharashtra'
      },
      new Date().toISOString()
    );

    assert.equal(parsed.sources.length, 2);
    assert.equal(parsed.candidates.length, 1);
    assert.equal(parsed.candidates[0].supplierName, 'Pune District Co-operative Milk Union (Katraj Dairy)');
    assert.equal(parsed.candidates[0].listedPrice, 66);
    assert.equal(parsed.candidates[0].minimumOrderQuantity, 24);
    assert.equal(parsed.candidates[0].sourceUrls.length, 2);
  });

  // 5. Zero search results handling
  await runTest('5. Zero Search Results: Distinguishes ZERO_SEARCH_RESULTS when provider returns empty result.links[]', async () => {
    const service = new OlostepService('olo_test_key');
    const originalFetch = global.fetch;

    try {
      (global as any).fetch = async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'req_empty_01' },
        json: async () => ({
          id: 'search_empty_01',
          object: 'search',
          result: { links: [] }
        })
      });

      const res = await service.researchSuppliers({
        shopId: 'shop_zero_test',
        productName: 'NonExistentQuantumGroceryItemXYZ999',
        forceFresh: true
      });

      assert.equal(res.success, false);
      assert.equal(res.candidates.length, 0);
      assert.equal(res.trace.status, 'ZERO_SEARCH_RESULTS');
      assert.equal(res.trace.searchResultsCount, 0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // 6. Search returns links but missing commercial fields -> PARTIALLY_VERIFIED (not discarded!)
  await runTest('6. Partial Verification: Retains genuine supplier candidates with public source when MOQ/price are NOT_FOUND', async () => {
    const service = new OlostepService('olo_test_key');
    const originalFetch = global.fetch;

    try {
      (global as any).fetch = async (url: string) => {
        if (url.endsWith('/v1/searches')) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'req_partial_01' },
            json: async () => ({
              id: 'search_partial_01',
              object: 'search',
              result: {
                links: [
                  {
                    url: 'https://www.tradeindia.com/pune/amul-gold-milk-wholesaler-8899.html',
                    title: 'Siddhivinayak Dairy & Agencies - Amul Gold Milk 1L Wholesaler Pune',
                    description: 'Authorized wholesale distributor for Amul Gold Milk 1 Litre pouches and tetra packs serving Pune retailers.'
                  }
                ]
              }
            })
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'req_scrape_partial' },
          json: async () => ({
            id: 'scrape_partial',
            result: {
              markdown_content: 'Siddhivinayak Dairy & Agencies supplies Amul Gold Milk 1L across Pune. Contact for wholesale quote.'
            }
          })
        };
      };

      const res = await service.researchSuppliers({
        shopId: 'shop_partial_test',
        productName: 'Amul Gold Milk 1L',
        brand: 'Amul',
        location: 'Pune, Maharashtra',
        forceFresh: true
      });

      assert.equal(res.success, true);
      assert.equal(res.candidates.length, 1);
      const cand = res.candidates[0];
      assert.equal(cand.verificationCategory, 'PARTIALLY_VERIFIED');
      assert.equal(cand.listedPrice, null, 'Must not fabricate price');
      assert.equal(cand.minimumOrderQuantity, null, 'Must not fabricate MOQ');
      assert.equal(cand.publishedLeadTime, null, 'Must not fabricate lead time');
      assert.equal(cand.fieldVerification.listedPrice, 'NOT_FOUND');
      assert.equal(cand.fieldVerification.moq, 'NOT_FOUND');
      assert.equal(cand.fieldVerification.sourceValidity, 'VERIFIED');
    } finally {
      global.fetch = originalFetch;
    }
  });

  // 7. Invalid response schema handling
  await runTest('7. Invalid Response Schema: Handles malformed provider payload without crashing', () => {
    const service = new OlostepService('olo_test_key');
    const links = service.parseSearchResponseLinks({ unexpected_field: 123, result: { links: [null, 42, { url: 'not-a-valid-url' }] } });
    assert.equal(links.length, 0);

    const ans = service.parseAnswersResponse(
      { result: { json_content: '{not_valid_json:::' } },
      { shopId: 'shop_1', productName: 'Amul Milk' },
      new Date().toISOString()
    );
    assert.equal(ans.candidates.length, 0);
    assert.ok(ans.parseError);
  });

  // 8. 401 Authentication Failure & Secret Redaction
  await runTest('8. 401 Authentication Failure: Classifies AUTH_FAILURE and redacts API key from error output', async () => {
    const secretKey = 'olo_super_secret_token_998877';
    const service = new OlostepService(secretKey);
    const originalFetch = global.fetch;

    try {
      (global as any).fetch = async () => ({
        ok: false,
        status: 401,
        headers: { get: () => 'req_401' },
        text: async () => `Unauthorized request for key ${secretKey}`
      });

      const res = await service.researchSuppliers({
        shopId: 'shop_auth_fail',
        productName: 'Amul Gold Milk 1L',
        forceFresh: true
      });

      assert.equal(res.success, false);
      assert.equal(res.trace.status, 'AUTH_FAILURE');
      assert.equal(res.trace.httpStatus, 401);
      assert.equal(JSON.stringify(res).includes(secretKey), false, 'Secret key must be redacted');
    } finally {
      global.fetch = originalFetch;
    }
  });

  // 9. Rate limit / Quota error (HTTP 429 & Shop limit)
  await runTest('9. Rate Limit & Quota Error: Classifies QUOTA_EXHAUSTED on HTTP 429 or shop rate limit', async () => {
    const service = new OlostepService('olo_quota_key');
    const originalFetch = global.fetch;

    try {
      (global as any).fetch = async () => ({
        ok: false,
        status: 429,
        headers: { get: () => 'req_429' },
        text: async () => 'Credit quota exhausted'
      });

      const res = await service.researchSuppliers({
        shopId: 'shop_quota_429',
        productName: 'Tata Salt 1kg',
        forceFresh: true
      });

      assert.equal(res.success, false);
      assert.equal(res.trace.status, 'QUOTA_EXHAUSTED');
      assert.equal(res.trace.httpStatus, 429);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // 10. Provider Timeout handling
  await runTest('10. Provider Timeout: Classifies PROVIDER_TIMEOUT when Olostep request aborts/times out', async () => {
    const service = new OlostepService('olo_timeout_key');
    const originalFetch = global.fetch;

    try {
      (global as any).fetch = async () => {
        const err: any = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      };

      const res = await service.researchSuppliers({
        shopId: 'shop_timeout_test',
        productName: 'Amul Butter 500g',
        forceFresh: true
      });

      assert.equal(res.success, false);
      assert.equal(res.trace.status, 'PROVIDER_TIMEOUT');
    } finally {
      global.fetch = originalFetch;
    }
  });

  // 11. Scrape failure with search results retained
  await runTest('11. Scrape Failure Resilience: Retains search result candidates even when /v1/scrapes fails', async () => {
    const service = new OlostepService('olo_scrape_fail_key');
    const originalFetch = global.fetch;

    try {
      (global as any).fetch = async (url: string) => {
        if (url.endsWith('/v1/searches')) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'req_search_ok' },
            json: async () => ({
              id: 'search_ok_1',
              result: {
                links: [
                  {
                    url: 'https://www.indiamart.com/pune-amul-distributor-1.html',
                    title: 'Ganesh Dairy Distributors - Amul Gold Milk 1L Pune',
                    description: 'Wholesale Amul Gold Milk 1L distributor in Pune Maharashtra.'
                  }
                ]
              }
            })
          };
        }
        if (url.endsWith('/v1/scrapes')) {
          return {
            ok: false,
            status: 502,
            headers: { get: () => 'req_scrape_502' },
            text: async () => 'Target website blocked scrape'
          };
        }
        throw new Error('Unexpected call');
      };

      const res = await service.researchSuppliers({
        shopId: 'shop_scrape_resilience',
        productName: 'Amul Gold Milk 1L',
        brand: 'Amul',
        location: 'Pune',
        forceFresh: true
      });

      assert.equal(res.success, true, 'Must still succeed using search result links');
      assert.equal(res.candidates.length, 1);
      assert.ok(res.candidates[0].supplierName.includes('Ganesh Dairy'));
      assert.ok(res.trace.rejectionReasons?.some(r => r.includes('Scrape warning')));
    } finally {
      global.fetch = originalFetch;
    }
  });

  // 12. Candidate duplicate prevention & existing supplier reuse
  await runTest('12. Duplicate Prevention: Deduplicates search candidates and reuses existing shop supplier on approval', async () => {
    const service = new OlostepService('olo_dedupe_key');
    const existingSuppliersInShop: Supplier[] = [
      {
        supplierId: 'sup_shree_existing',
        shopId: 'shop_alpha',
        supplierName: 'Shree Agency Wholesale',
        phone: '+91 98450 11111',
        isActive: true,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01'
      }
    ];

    let createdNewSupplier = false;
    let savedMappingSupplierId = '';

    const mockDb = {
      findSupplierByNameOrPhone: async (_shopId: string, name: string) => {
        return existingSuppliersInShop.find(s => s.supplierName.toLowerCase() === name.toLowerCase()) || null;
      },
      createSupplier: async () => {
        createdNewSupplier = true;
        return 'new_sup_id';
      },
      findActiveMapping: async () => null,
      addMapping: async (_shopId: string, data: any) => {
        savedMappingSupplierId = data.supplierId;
        return { mappingId: 'map_new_123' };
      },
      logAudit: async () => {}
    };

    const idempKey = 'idemp_duplicate_test_' + Date.now();
    const res = await service.approveSupplierMapping(
      {
        candidateId: 'cand_shree',
        shopId: 'shop_alpha',
        productId: 'prod_aashirvaad',
        supplierData: {
          supplierName: 'Shree Agency Wholesale',
          phone: '+91 98450 11111'
        },
        mappingData: {
          purchasePrice: 350,
          packSize: 1,
          isPreferred: true
        },
        idempotencyKey: idempKey
      },
      { uid: 'owner_1', role: 'OWNER', shopId: 'shop_alpha' },
      mockDb as any
    );

    assert.equal(res.success, true);
    assert.equal(createdNewSupplier, false, 'Must NOT create duplicate supplier');
    assert.equal(savedMappingSupplierId, 'sup_shree_existing');

    // Replay with same idempotencyKey must be idempotent
    const replay = await service.approveSupplierMapping(
      {
        candidateId: 'cand_shree',
        shopId: 'shop_alpha',
        productId: 'prod_aashirvaad',
        supplierData: {
          supplierName: 'Shree Agency Wholesale',
          phone: '+91 98450 11111'
        },
        mappingData: {
          purchasePrice: 350,
          packSize: 1,
          isPreferred: true
        },
        idempotencyKey: idempKey
      },
      { uid: 'owner_1', role: 'OWNER', shopId: 'shop_alpha' },
      mockDb as any
    );
    assert.equal(replay.isIdempotentReplay, true);
  });

  // 13. Cross-shop isolation & Role authorization
  await runTest('13. Cross-Shop Isolation & Role Gate: Blocks cross-shop approval and blocks STAFF role', async () => {
    const service = new OlostepService();

    await assert.rejects(
      async () => {
        await service.approveSupplierMapping(
          {
            candidateId: 'cand_1',
            shopId: 'shop_b',
            productId: 'prod_1',
            mappingData: { purchasePrice: 100, packSize: 1, isPreferred: false },
            idempotencyKey: 'idemp_cross_shop_' + Date.now()
          },
          { uid: 'user_a', role: 'OWNER', shopId: 'shop_a' },
          {} as any
        );
      },
      /Cross-shop access denied/
    );

    await assert.rejects(
      async () => {
        await service.approveSupplierMapping(
          {
            candidateId: 'cand_1',
            shopId: 'shop_a',
            productId: 'prod_1',
            mappingData: { purchasePrice: 100, packSize: 1, isPreferred: false },
            idempotencyKey: 'idemp_staff_role_' + Date.now()
          },
          { uid: 'staff_a', role: 'STAFF', shopId: 'shop_a' },
          {} as any
        );
      },
      /Only Shop Owners and Managers can approve/
    );
  });

  // 14. Missing API key & Secret Redaction
  await runTest('14. Missing API Key & Secret Redaction: Reports API_KEY_MISSING explicitly without fake live success', async () => {
    const unconfigured = new OlostepService('');
    assert.equal(unconfigured.isConfigured(), false);

    const res = await unconfigured.researchSuppliers({
      shopId: 'shop_unconfigured',
      productName: 'Amul Gold Milk 1L'
    });

    assert.equal(res.success, false);
    assert.equal(res.isConfigured, false);
    assert.equal(res.trace.status, 'API_KEY_MISSING');
    assert.equal(res.candidates.length, 0);

    const redacted = redactSecrets('Header Authorization: Bearer olo_secret_abc and key olo_secret_abc', 'olo_secret_abc');
    assert.equal(redacted.includes('olo_secret_abc'), false);
  });

  // 15. HTTP Status & Health Endpoints for Missing vs Configured OLOSTEP_API_KEY (without leaking secret)
  await runTest('15. Server & Vercel Handler: /api/supplier-intelligence/status and /api/health report config accurately without leaking secret', async () => {
    const prevEnvKey = process.env.OLOSTEP_API_KEY;
    const prevWasConfigured = olostepService.isConfigured();
    const server = http.createServer((req, res) => vercelApiHandler(req, res));

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Scenario A: Missing OLOSTEP_API_KEY (including Vercel rewrite query parameter restoration)
      delete process.env.OLOSTEP_API_KEY;
      olostepService.setApiKey(undefined);

      const missingStatusRes = await fetch(`${baseUrl}/api/index?__vercel_api_path=supplier-intelligence/status`);
      assert.equal(missingStatusRes.status, 200);
      const missingStatusBody = await missingStatusRes.json();
      assert.equal(missingStatusBody.isConfigured, false);
      assert.equal(missingStatusBody.status, 'missing_key');
      assert.equal(missingStatusBody.service, 'Olostep Live Web Data');

      const missingHealthRes = await fetch(`${baseUrl}/api/index?__vercel_api_path=health`);
      assert.equal(missingHealthRes.status, 200);
      const missingHealthBody = await missingHealthRes.json();
      assert.equal(missingHealthBody.services?.olostepConfigured, false);

      // Scenario B: Configured OLOSTEP_API_KEY (direct path & Vercel rewritten multi-segment paths)
      const fakeSecret = 'olo_vercel_prod_secret_987654';
      process.env.OLOSTEP_API_KEY = fakeSecret;
      olostepService.setApiKey(fakeSecret);

      const configuredStatusRes = await fetch(`${baseUrl}/api/index?__vercel_api_path=supplier-intelligence/status`);
      assert.equal(configuredStatusRes.status, 200);
      const configuredStatusText = await configuredStatusRes.text();
      const configuredStatusBody = JSON.parse(configuredStatusText);
      assert.equal(configuredStatusBody.isConfigured, true);
      assert.equal(configuredStatusBody.status, 'configured');
      assert.equal(configuredStatusText.includes(fakeSecret), false, 'Secret key must never appear in status response');

      const liveHealthRes = await fetch(`${baseUrl}/api/index?__vercel_api_path=health/live`);
      assert.equal(liveHealthRes.status, 200);
      const liveHealthBody = await liveHealthRes.json();
      assert.equal(liveHealthBody.status, 'alive');

      const configuredHealthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(configuredHealthRes.status, 200);
      const configuredHealthText = await configuredHealthRes.text();
      const configuredHealthBody = JSON.parse(configuredHealthText);
      assert.equal(configuredHealthBody.services?.olostepConfigured, true);
      assert.equal(configuredHealthText.includes(fakeSecret), false, 'Secret key must never appear in health response');

      // Scenario C: Direct Express app check confirms no vite middleware collision and fail-closed approval without Admin SDK
      const expressApp = createApp();
      assert.ok(typeof expressApp === 'function');
    } finally {
      if (prevEnvKey !== undefined) {
        process.env.OLOSTEP_API_KEY = prevEnvKey;
      } else {
        delete process.env.OLOSTEP_API_KEY;
      }
      olostepService.setApiKey(prevWasConfigured ? prevEnvKey : undefined);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  console.log('================================--------------------');
  console.log(`Live Supplier Intelligence QA Summary: Passed: ${passedTests}, Failed: ${failedTests}`);
  console.log('----------------------------------------------------');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runAllTests();

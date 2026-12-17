/**
 * Autonomous OCI Ampere A1 Hunter (GitHub Actions / Zero-Dependency Node ESM)
 * Checks if `astrework-prod` already exists in ap-mumbai-1; if not, tries
 * 2 OCPU / 12 GB first, then 1 OCPU / 6 GB across a bounded burst per run.
 */
import crypto from 'node:crypto';

const USER_OCID = (process.env.OCI_USER_OCID || '').trim();
const FINGERPRINT = (process.env.OCI_FINGERPRINT || '').trim();
const TENANCY_OCID = (process.env.OCI_TENANCY_OCID || '').trim();
const REGION = (process.env.OCI_REGION || 'ap-mumbai-1').trim();
const PRIVATE_KEY = (process.env.OCI_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
const SSH_PUBLIC_KEY = (process.env.OCI_SSH_PUBLIC_KEY || '').trim();

if (!USER_OCID || !FINGERPRINT || !TENANCY_OCID || !PRIVATE_KEY || !SSH_PUBLIC_KEY) {
  console.log('[OCI Hunter] Missing one or more OCI_* secrets — skipping run cleanly.');
  process.exit(0);
}

const KEY_ID = `${TENANCY_OCID}/${USER_OCID}/${FINGERPRINT}`;

async function ociRequest(method, host, reqPath, bodyObj = null) {
  const dateStr = new Date().toUTCString();
  const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
  const headers = { date: dateStr, host };

  const signedHeadersList = ['date', '(request-target)', 'host'];
  if (method === 'POST' || method === 'PUT') {
    const sha256 = crypto.createHash('sha256').update(bodyStr, 'utf8').digest('base64');
    headers['content-type'] = 'application/json';
    headers['content-length'] = String(Buffer.byteLength(bodyStr, 'utf8'));
    headers['x-content-sha256'] = sha256;
    signedHeadersList.push('content-length', 'content-type', 'x-content-sha256');
  }

  const signingString = signedHeadersList
    .map((h) => (h === '(request-target)' ? `(request-target): ${method.toLowerCase()} ${reqPath}` : `${h}: ${headers[h]}`))
    .join('\n');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingString);
  const signature = signer.sign(PRIVATE_KEY, 'base64');

  headers.authorization =
    `Signature version="1",keyId="${KEY_ID}",algorithm="rsa-sha256",headers="${signedHeadersList.join(' ')}",signature="${signature}"`;

  const res = await fetch(`https://${host}${reqPath}`, {
    method,
    headers,
    body: bodyStr || undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  const iamHost = `identity.${REGION}.oraclecloud.com`;
  const iaasHost = `iaas.${REGION}.oraclecloud.com`;

  // 1. Stop immediately if an active VM already exists so cron never duplicates it
  const existingRes = await ociRequest('GET', iaasHost, `/20160918/instances?compartmentId=${encodeURIComponent(TENANCY_OCID)}`);
  if (existingRes.ok && Array.isArray(existingRes.data)) {
    const live = existingRes.data.find((i) => ['RUNNING', 'PROVISIONING', 'STARTING', 'STOPPED'].includes(i.lifecycleState));
    if (live) {
      console.log(`[OCI Hunter] Instance already exists: ${live.displayName} (${live.lifecycleState}) — ${live.id}`);
      process.exit(0);
    }
  }

  const adsRes = await ociRequest('GET', iamHost, `/20160918/availabilityDomains?compartmentId=${encodeURIComponent(TENANCY_OCID)}`);
  if (!adsRes.ok || !Array.isArray(adsRes.data) || adsRes.data.length === 0) {
    console.error('[OCI Hunter] Failed to list ADs:', adsRes.status, adsRes.data);
    process.exit(1);
  }
  const adName = adsRes.data[0].name;

  const subRes = await ociRequest('GET', iaasHost, `/20160918/subnets?compartmentId=${encodeURIComponent(TENANCY_OCID)}`);
  if (!subRes.ok || !Array.isArray(subRes.data) || subRes.data.length === 0) {
    console.error('[OCI Hunter] Failed to list subnets:', subRes.status, subRes.data);
    process.exit(1);
  }
  const pubSubnet = subRes.data.find((s) => !s.prohibitPublicIpOnVnic) || subRes.data[0];

  const imgRes = await ociRequest(
    'GET',
    iaasHost,
    `/20160918/images?compartmentId=${encodeURIComponent(TENANCY_OCID)}&operatingSystem=${encodeURIComponent('Canonical Ubuntu')}&shape=${encodeURIComponent('VM.Standard.A1.Flex')}&sortBy=TIMECREATED&sortOrder=DESC`
  );
  if (!imgRes.ok || !Array.isArray(imgRes.data) || imgRes.data.length === 0) {
    console.error('[OCI Hunter] Failed to list Ubuntu A1 images:', imgRes.status, imgRes.data);
    process.exit(1);
  }
  const targetImg =
    imgRes.data.find((i) => /24\.04.*minimal.*aarch64/i.test(i.displayName)) ||
    imgRes.data.find((i) => /24\.04/i.test(i.displayName)) ||
    imgRes.data[0];

  const shapesToTry = [
    { ocpus: 2, memoryInGBs: 12 },
    { ocpus: 1, memoryInGBs: 6 },
  ];

  // Bounded 4-minute burst per cron run (8 attempts, 30s pause)
  for (let round = 1; round <= 4; round++) {
    for (const shapeConfig of shapesToTry) {
      const launchBody = {
        availabilityDomain: adName,
        compartmentId: TENANCY_OCID,
        displayName: 'astrework-prod',
        shape: 'VM.Standard.A1.Flex',
        shapeConfig,
        sourceDetails: { sourceType: 'image', imageId: targetImg.id },
        createVnicDetails: { subnetId: pubSubnet.id, assignPublicIp: true },
        metadata: { ssh_authorized_keys: SSH_PUBLIC_KEY },
      };

      const res = await ociRequest('POST', iaasHost, '/20160918/instances', launchBody);
      if (res.ok && res.data && res.data.id) {
        console.log(`[OCI SUCCESS] Claimed ${shapeConfig.ocpus} OCPU / ${shapeConfig.memoryInGBs} GB! ID: ${res.data.id}`);
        process.exit(0);
      }
      const msg = (res.data && res.data.message) || JSON.stringify(res.data);
      console.log(`[Round ${round} | ${shapeConfig.ocpus}c/${shapeConfig.memoryInGBs}g] HTTP ${res.status}: ${msg}`);
      if (res.status === 401 || res.status === 404) {
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 30000));
    }
  }

  console.log('[OCI Hunter] No free A1 slot in this 4-minute window; next cron run will retry automatically.');
}

main().catch((err) => {
  console.error('[OCI Hunter] Fatal error:', err);
  process.exit(1);
});

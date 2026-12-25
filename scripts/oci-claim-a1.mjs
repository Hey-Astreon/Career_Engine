/**
 * Autonomous OCI Ampere A1 Hunter (GitHub Actions / Zero-Dependency Node ESM)
 * Checks if `astrework-prod` already exists in ap-mumbai-1; if not, tries
 * 2 OCPU / 12 GB first, then 1 OCPU / 6 GB across a bounded burst per run.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const USER_OCID = (process.env.OCI_USER_OCID || '').trim();
const FINGERPRINT = (process.env.OCI_FINGERPRINT || '').trim();
const TENANCY_OCID = (process.env.OCI_TENANCY_OCID || '').trim();
const REGION = (process.env.OCI_REGION || 'ap-mumbai-1').trim();
const PRIVATE_KEY = (process.env.OCI_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
const SSH_PUBLIC_KEY = (process.env.OCI_SSH_PUBLIC_KEY || '').trim();
const DISCORD_WEBHOOK_URL = (process.env.DISCORD_WEBHOOK_URL || '').trim();
const GITHUB_TOKEN = (process.env.GITHUB_TOKEN || '').trim();
const GITHUB_REPOSITORY = (process.env.GITHUB_REPOSITORY || '').trim();
const GITHUB_RUN_URL = (process.env.GITHUB_RUN_URL || '').trim();
const STEP_SUMMARY_PATH = (process.env.GITHUB_STEP_SUMMARY || '').trim();
const ALERT_MENTION = '@Hey-Astreon';

function writeSummary(markdown) {
  if (!STEP_SUMMARY_PATH) return;
  try {
    fs.appendFileSync(STEP_SUMMARY_PATH, `${markdown}\n`, 'utf8');
  } catch (err) {
    console.error('[OCI Hunter] Could not write step summary:', err.message);
  }
}

async function sendDiscordAlert(content) {
  if (!DISCORD_WEBHOOK_URL) {
    console.log('[Notify/Discord] DISCORD_WEBHOOK_URL not configured — skipped.');
    return false;
  }
  if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//i.test(DISCORD_WEBHOOK_URL)) {
    console.error('[Notify/Discord] Invalid webhook URL format — skipped.');
    return false;
  }
  try {
    const res = await fetch(DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: content.slice(0, 1950),
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      console.error(`[Notify/Discord] Failed with HTTP ${res.status}`);
      return false;
    }
    console.log('[Notify/Discord] Sent alert successfully.');
    return true;
  } catch (err) {
    console.error('[Notify/Discord] Request failed:', err.message);
    return false;
  }
}

async function openGithubIssue({ title, body, dedupePrefix }) {
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) {
    console.log('[Notify/GitHub] GITHUB_TOKEN or GITHUB_REPOSITORY missing — skipped.');
    return false;
  }
  const baseUrl = `https://api.github.com/repos/${GITHUB_REPOSITORY}/issues`;
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${GITHUB_TOKEN}`,
    'x-github-api-version': '2022-11-28',
    'user-agent': 'stride-oci-hunter',
    'content-type': 'application/json',
  };
  try {
    if (dedupePrefix) {
      const listRes = await fetch(`${baseUrl}?state=open&per_page=50`, {
        headers,
        signal: AbortSignal.timeout(10000),
      });
      if (listRes.ok) {
        const openIssues = await listRes.json();
        if (Array.isArray(openIssues) && openIssues.some((i) => typeof i.title === 'string' && i.title.startsWith(dedupePrefix))) {
          console.log(`[Notify/GitHub] Open issue already exists for "${dedupePrefix}" — skipping duplicate.`);
          return true;
        }
      }
    }
    const createRes = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title, body }),
      signal: AbortSignal.timeout(10000),
    });
    if (!createRes.ok) {
      const errText = await createRes.text().catch(() => '');
      console.error(`[Notify/GitHub] Failed to open issue: HTTP ${createRes.status} ${errText.slice(0, 200)}`);
      return false;
    }
    const issue = await createRes.json();
    console.log(`[Notify/GitHub] Opened issue #${issue.number}: ${issue.html_url}`);
    return true;
  } catch (err) {
    console.error('[Notify/GitHub] Request failed:', err.message);
    return false;
  }
}

async function notifyAll({ title, markdownBody, discordText, dedupePrefix }) {
  await Promise.allSettled([
    openGithubIssue({ title, body: markdownBody, dedupePrefix }),
    sendDiscordAlert(discordText),
  ]);
}

const missingSecrets = [
  ['OCI_USER_OCID', USER_OCID],
  ['OCI_FINGERPRINT', FINGERPRINT],
  ['OCI_TENANCY_OCID', TENANCY_OCID],
  ['OCI_PRIVATE_KEY', PRIVATE_KEY],
  ['OCI_SSH_PUBLIC_KEY', SSH_PUBLIC_KEY],
]
  .filter(([, val]) => !val)
  .map(([name]) => name);

if (missingSecrets.length > 0) {
  const msg = `Missing OCI secrets: ${missingSecrets.join(', ')} — hunter skipped (not checking Oracle yet).`;
  console.log(`::warning::${msg}`);
  writeSummary(`### ⏭️ OCI A1 Hunter — Skipped\n\n${msg}\n\nAdd the missing secrets in **Settings → Secrets and variables → Actions** to start hunting.`);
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
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

async function tryGetPublicIp(iaasHost, instanceId) {
  try {
    await new Promise((r) => setTimeout(r, 5000));
    const vaRes = await ociRequest(
      'GET',
      iaasHost,
      `/20160918/vnicAttachments?compartmentId=${encodeURIComponent(TENANCY_OCID)}&instanceId=${encodeURIComponent(instanceId)}`
    );
    if (!vaRes.ok || !Array.isArray(vaRes.data) || vaRes.data.length === 0) return null;
    const vnicId = vaRes.data[0].vnicId;
    if (!vnicId) return null;
    const vnicRes = await ociRequest('GET', iaasHost, `/20160918/vnics/${encodeURIComponent(vnicId)}`);
    if (vnicRes.ok && vnicRes.data && vnicRes.data.publicIp) return vnicRes.data.publicIp;
  } catch {
    // Public IP may still be assigning right after creation
  }
  return null;
}

async function main() {
  const iamHost = `identity.${REGION}.oraclecloud.com`;
  const iaasHost = `iaas.${REGION}.oraclecloud.com`;
  const runLink = GITHUB_RUN_URL ? `\n- **Workflow Run:** ${GITHUB_RUN_URL}` : '';

  // 1. Stop immediately if an active VM already exists so cron never duplicates it
  const existingRes = await ociRequest('GET', iaasHost, `/20160918/instances?compartmentId=${encodeURIComponent(TENANCY_OCID)}`);
  if (existingRes.ok && Array.isArray(existingRes.data)) {
    const live = existingRes.data.find((i) => ['RUNNING', 'PROVISIONING', 'STARTING', 'STOPPED'].includes(i.lifecycleState));
    if (live) {
      console.log(`[OCI Hunter] Instance already exists: ${live.displayName} (${live.lifecycleState}) — ${live.id}`);
      writeSummary(`### ✅ OCI A1 Hunter — Server Already Exists\n\n- **Name:** \`${live.displayName}\`\n- **State:** \`${live.lifecycleState}\`\n- **Region:** \`${REGION}\`\n- **ID:** \`${live.id}\`\n\nNo duplicate launched and no repeat notification sent.`);
      process.exit(0);
    }
  } else if ([401, 403, 404].includes(existingRes.status)) {
    const msg = (existingRes.data && existingRes.data.message) || JSON.stringify(existingRes.data);
    console.error(`[OCI Hunter] Auth/config error listing instances: HTTP ${existingRes.status}: ${msg}`);
    writeSummary(`### ❌ OCI A1 Hunter — Auth/Config Error (HTTP ${existingRes.status})\n\n${msg}`);
    await notifyAll({
      title: 'OCI Hunter: Auth/Config Error — Check OCI Secrets',
      dedupePrefix: 'OCI Hunter: Auth/Config Error',
      markdownBody: `cc ${ALERT_MENTION}\n\nThe OCI A1 hunter hit **HTTP ${existingRes.status}** while checking Oracle Cloud (\`${REGION}\`).\n\n- **Details:** ${msg}${runLink}\n\nVerify your \`OCI_*\` GitHub Secrets. *(Only 1 open issue will be created for this error to avoid spam.)*`,
      discordText: `⚠️ **OCI A1 Hunter Error (HTTP ${existingRes.status})** in \`${REGION}\`\nCheck your \`OCI_*\` GitHub Secrets.${GITHUB_RUN_URL ? `\nRun: ${GITHUB_RUN_URL}` : ''}`,
    });
    process.exit(1);
  }

  const adsRes = await ociRequest('GET', iamHost, `/20160918/availabilityDomains?compartmentId=${encodeURIComponent(TENANCY_OCID)}`);
  if (!adsRes.ok || !Array.isArray(adsRes.data) || adsRes.data.length === 0) {
    console.error('[OCI Hunter] Failed to list ADs:', adsRes.status, adsRes.data);
    writeSummary(`### ❌ OCI A1 Hunter — Failed to List Availability Domains (HTTP ${adsRes.status})`);
    process.exit(1);
  }
  const adName = adsRes.data[0].name;

  const subRes = await ociRequest('GET', iaasHost, `/20160918/subnets?compartmentId=${encodeURIComponent(TENANCY_OCID)}`);
  if (!subRes.ok || !Array.isArray(subRes.data) || subRes.data.length === 0) {
    console.error('[OCI Hunter] Failed to list subnets:', subRes.status, subRes.data);
    writeSummary(`### ❌ OCI A1 Hunter — Failed to List Subnets (HTTP ${subRes.status})`);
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
    writeSummary(`### ❌ OCI A1 Hunter — Failed to List Ubuntu A1 Images (HTTP ${imgRes.status})`);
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

  let lastMsg = 'Out of capacity';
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
        const instanceId = res.data.id;
        const publicIp = await tryGetPublicIp(iaasHost, instanceId);
        const ipDisplay = publicIp || 'Pending (check Oracle Console → Compute → Instances)';
        console.log(`[OCI SUCCESS] Claimed ${shapeConfig.ocpus} OCPU / ${shapeConfig.memoryInGBs} GB! ID: ${instanceId} | IP: ${ipDisplay}`);
        writeSummary(`### 🎉 OCI A1 Server Claimed!\n\n- **Name:** \`astrework-prod\`\n- **Shape:** \`VM.Standard.A1.Flex\` (${shapeConfig.ocpus} OCPU / ${shapeConfig.memoryInGBs} GB)\n- **Region:** \`${REGION}\` (${adName})\n- **Public IP:** \`${ipDisplay}\`\n- **ID:** \`${instanceId}\``);
        await notifyAll({
          title: `OCI A1 Server Claimed: astrework-prod (${shapeConfig.ocpus} OCPU / ${shapeConfig.memoryInGBs} GB)`,
          dedupePrefix: `OCI A1 Server Claimed: astrework-prod`,
          markdownBody: `cc ${ALERT_MENTION}\n\n🎉 **Your free Oracle Cloud ARM64 server is claimed!**\n\n- **Instance Name:** \`astrework-prod\`\n- **Specs:** ${shapeConfig.ocpus} OCPU / ${shapeConfig.memoryInGBs} GB RAM (\`VM.Standard.A1.Flex\`)\n- **Region:** \`${REGION}\` (${adName})\n- **Image:** ${targetImg.displayName}\n- **Public IP:** \`${ipDisplay}\`\n- **Instance ID:** \`${instanceId}\`${runLink}\n\n**Next step:** Open Oracle Cloud Console → *Compute → Instances* to confirm it is \`RUNNING\`, then deploy Stride with \`docker-compose.prod.yml\`.`,
          discordText: `🎉 **FREE OCI SERVER CLAIMED!**\n**Name:** \`astrework-prod\`\n**Specs:** ${shapeConfig.ocpus} OCPU / ${shapeConfig.memoryInGBs} GB RAM (\`${REGION}\`)\n**Public IP:** \`${ipDisplay}\`\n**ID:** \`${instanceId}\`${GITHUB_RUN_URL ? `\n**Run:** ${GITHUB_RUN_URL}` : ''}`,
        });
        process.exit(0);
      }
      const msg = (res.data && res.data.message) || JSON.stringify(res.data);
      lastMsg = `HTTP ${res.status}: ${msg}`;
      console.log(`[Round ${round} | ${shapeConfig.ocpus}c/${shapeConfig.memoryInGBs}g] ${lastMsg}`);
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        writeSummary(`### ❌ OCI A1 Hunter — Auth/Config Error (HTTP ${res.status})\n\n${msg}`);
        await notifyAll({
          title: 'OCI Hunter: Auth/Config Error — Check OCI Secrets',
          dedupePrefix: 'OCI Hunter: Auth/Config Error',
          markdownBody: `cc ${ALERT_MENTION}\n\nThe OCI A1 hunter hit **HTTP ${res.status}** while trying to launch \`astrework-prod\` in \`${REGION}\`.\n\n- **Details:** ${msg}${runLink}\n\nVerify your \`OCI_*\` GitHub Secrets. *(Only 1 open issue will be created for this error to avoid spam.)*`,
          discordText: `⚠️ **OCI A1 Hunter Error (HTTP ${res.status})** in \`${REGION}\`\nCheck your \`OCI_*\` GitHub Secrets.${GITHUB_RUN_URL ? `\nRun: ${GITHUB_RUN_URL}` : ''}`,
        });
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 30000));
    }
  }

  console.log('[OCI Hunter] No free A1 slot in this 4-minute window; next cron run will retry automatically.');
  writeSummary(`### ⏳ OCI A1 Hunter — No Free Slot This Run\n\n- **Region:** \`${REGION}\` (${adName})\n- **Last Response:** ${lastMsg}\n\nNo alert sent — the next scheduled run will retry automatically.`);
}

main().catch((err) => {
  console.error('[OCI Hunter] Fatal error:', err);
  writeSummary(`### ❌ OCI A1 Hunter — Fatal Error\n\n\`${err.message || err}\``);
  process.exit(1);
});

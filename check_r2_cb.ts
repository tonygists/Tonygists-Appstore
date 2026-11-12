import { S3Client, ListObjectsV2Command, GetObjectCommand } from "@aws-sdk/client-s3";
import dotenv from "dotenv";
dotenv.config();

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || "tonygists-apps";

async function main() {
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    console.log("R2 credentials not provided in env");
    return;
  }
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
    },
  });

  const prefixes = [
    "apps/tonygists-call-blocker/",
    "appstore/apps/tonygists-call-blocker/",
    "apps_catalog.json",
    "appstore/catalog.json"
  ];

  for (const prefix of prefixes) {
    console.log(`\n--- LISTING PREFIX: ${prefix} ---`);
    const res = await client.send(new ListObjectsV2Command({
      Bucket: R2_BUCKET_NAME,
      Prefix: prefix
    }));
    for (const obj of res.Contents || []) {
      console.log(`Key: ${obj.Key}, Size: ${obj.Size}, LastModified: ${obj.LastModified}`);
      if (obj.Key?.endsWith(".json")) {
        const getRes = await client.send(new GetObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: obj.Key
        }));
        const body = await getRes.Body?.transformToString();
        try {
          const parsed = JSON.parse(body || "{}");
          console.log(`Content of ${obj.Key}:`, JSON.stringify({
            id: parsed.id,
            version: parsed.version,
            versionCode: parsed.versionCode,
            lastUpdated: parsed.lastUpdated,
            updatedAt: parsed.updatedAt,
            apkObjectKey: parsed.apkObjectKey,
            apkStoragePath: parsed.apkStoragePath,
            releaseItemsCount: parsed.releaseItems?.length,
            latestRelease: parsed.releaseItems?.[0]
          }, null, 2));
        } catch {
          console.log(`Raw:`, body?.slice(0, 200));
        }
      }
    }
  }
}

main().catch(console.error);

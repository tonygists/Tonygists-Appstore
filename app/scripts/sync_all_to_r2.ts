import fs from "fs";
import { DEFAULT_APPS } from "../src/data/initialApps";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import dotenv from "dotenv";

dotenv.config();

const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || ""
  }
});

const bucketName = process.env.R2_BUCKET_NAME || "tonygists-appstore";

async function run() {
  const dbApps: { [id: string]: any } = {};
  
  for (const app of DEFAULT_APPS) {
    dbApps[app.id] = {
      ...app,
      savedPermanentlyToR2At: new Date().toISOString()
    };
    
    // Upload metadata.json to R2
    const metaKey = `appstore/apps/${app.id}/metadata.json`;
    try {
      await s3.send(new PutObjectCommand({
        Bucket: bucketName,
        Key: metaKey,
        Body: Buffer.from(JSON.stringify(dbApps[app.id], null, 2), "utf8"),
        ContentType: "application/json"
      }));
      console.log(`Synced R2 metadata for: ${app.id}`);
    } catch (e: any) {
      console.warn(`Failed to sync R2 metadata for ${app.id}:`, e.message);
    }
  }

  fs.writeFileSync("data/db_apps.json", JSON.stringify(dbApps, null, 2), "utf8");
  console.log("Successfully updated db_apps.json and synced all R2 metadata.");
}

run().catch(console.error);

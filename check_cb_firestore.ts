import { initializeApp, getApps } from "firebase/app";
import { getFirestore, doc, getDoc } from "firebase/firestore";
import fs from "fs";

async function main() {
  const config = JSON.parse(fs.readFileSync("firebase-applet-config.json", "utf-8"));
  const app = getApps().length > 0 ? getApps()[0] : initializeApp(config);
  const db = getFirestore(app, config.firestoreDatabaseId);

  const snap = await getDoc(doc(db, "apps", "tonygists-call-blocker"));
  if (snap.exists()) {
    const d = snap.data();
    console.log("FIRESTORE DOC:", JSON.stringify({
      id: d.id,
      name: d.name,
      version: d.version,
      versionCode: d.versionCode,
      lastUpdated: d.lastUpdated,
      updatedAt: d.updatedAt,
      apkObjectKey: d.apkObjectKey,
      releaseItems: d.releaseItems
    }, null, 2));
  } else {
    console.log("FIRESTORE: NOT FOUND");
  }
}

main().catch(e => console.error("Error:", e));

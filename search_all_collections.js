import { db } from "./src/firebase.js";
import { collection, getDocs } from "firebase/firestore";

async function run() {
  console.log("SEARCHING FOR OLUKOYA IN ALL COLLECTIONS...");
  const collections = ["apps", "deleted_apps", "uploaded_files", "reviews", "sales", "downloads"];
  for (const col of collections) {
    const snap = await getDocs(collection(db, col));
    snap.forEach(doc => {
      const data = JSON.stringify(doc.data());
      if (doc.id.toLowerCase().includes("olukoya") || data.toLowerCase().includes("olukoya")) {
        console.log(`FOUND in col [${col}]: ${doc.id}`);
      }
    });
  }
  console.log("SEARCH COMPLETE");
  process.exit(0);
}

run().catch(console.error);

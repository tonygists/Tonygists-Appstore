import { db } from "./src/firebase.js";
import { collection, getDocs } from "firebase/firestore";

async function run() {
  console.log("SEARCHING UPLOADED FILES FROM FIRESTORE...");
  const snapshot = await getDocs(collection(db, "uploaded_files"));
  snapshot.forEach(doc => {
    const id = doc.id;
    if (id.toLowerCase().includes("olukoya") || id.toLowerCase().includes("vpn") || id.toLowerCase().includes("afrobeats")) {
      console.log(`FOUND FILE: ${id}`);
    }
  });
  console.log("SEARCH COMPLETE");
  process.exit(0);
}

run().catch(console.error);

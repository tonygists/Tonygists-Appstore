import { db } from "./src/firebase.js";
import { collection, getDocs } from "firebase/firestore";

async function run() {
  const q = collection(db, "uploaded_files");
  const snapshot = await getDocs(q);
  snapshot.forEach(doc => {
    const data = doc.data();
    if (JSON.stringify(data).includes("ls3h90sza") || doc.id.includes("ls3h90sza")) {
      console.log(`FOUND: ${doc.id}`);
    }
  });
  process.exit(0);
}
run().catch(console.error);

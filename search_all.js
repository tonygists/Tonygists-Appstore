import { db } from "./src/firebase.js";
import { collection, getDocs } from "firebase/firestore";

async function run() {
  const collections = ["apps", "uploaded_files", "reviews"];
  for (const col of collections) {
    const snap = await getDocs(collection(db, col));
    snap.forEach(doc => {
      const data = JSON.stringify(doc.data());
      if (doc.id.toLowerCase().includes("honest") || data.toLowerCase().includes("honest")) {
        console.log(`FOUND in col [${col}]: ${doc.id}`);
        if (col !== 'apps') {
            console.log(data);
        }
      }
    });
  }
  process.exit(0);
}
run().catch(console.error);

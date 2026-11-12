import { db } from "./src/firebase.js";
import { doc, updateDoc } from "firebase/firestore";

async function run() {
  const ref = doc(db, "apps", "honest-creatives");
  await updateDoc(ref, {
    screenshots: [
      "/uploads/1784970788527-xlt7wqb59.webp", // use the banner as screenshot 1
      "/uploads/1784971759271-u5wft47ym.png"  // use icon as screenshot 2
    ]
  });
  console.log("Fixed honest-creatives screenshots!");
  process.exit(0);
}
run().catch(console.error);

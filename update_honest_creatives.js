import { db } from "./src/firebase.js";
import { doc, getDoc } from "firebase/firestore";

async function run() {
  const ref = doc(db, "apps", "honest-creatives");
  const d = await getDoc(ref);
  console.log("Screenshots are now:");
  console.log(d.data().screenshots);
  process.exit(0);
}
run().catch(console.error);

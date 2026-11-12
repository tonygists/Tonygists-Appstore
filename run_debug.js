import http from "http";

http.get("http://localhost:3000/api/debug-honest", (res) => {
  let data = "";
  res.on("data", (chunk) => { data += chunk; });
  res.on("end", () => {
    try {
      const parsed = JSON.parse(data);
      console.log(JSON.stringify(parsed, null, 2));
    } catch (e) {
      console.error("Failed to parse JSON:", e);
      console.log("Raw data:", data);
    }
  });
}).on("error", (err) => {
  console.error("Request failed:", err);
});

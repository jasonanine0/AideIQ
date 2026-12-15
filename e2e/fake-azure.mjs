// Stands in for Azure Speech and Azure OpenAI during browser tests only.
// It answers in the documented response shapes so the real API client is exercised.
import { createServer } from "node:http";

const TRANSCRIPT =
  "At about two thirty this afternoon A.B. tripped on the hallway rug and landed on her left knee. " +
  "I helped her sit up, checked the knee and put ice on it. There's a small red mark, no swelling. " +
  "Nobody needed a doctor. I called her guardian at ten past three.";

const EXTRACTION = {
  incident_date: null, // filled from the request so the test works on any day
  incident_time: "14:30",
  location: "Hallway",
  incident_type: "Fall",
  description: "The individual tripped on the hallway rug and landed on her left knee.",
  antecedent: null,
  actions_taken: "Helped her sit up, checked the knee and applied ice.",
  injury_occurred: true,
  injury_level: "minor",
  injury_description: "Small red mark on the left knee, no swelling.",
  medical_attention: false,
  called_911: false,
  law_enforcement_notified: null,
  guardian_notified_time: "15:10",
  guardian_notified_by: "phone",
  witnesses: null,
  suggested_level: "B",
  evidence: {
    incident_date: "this afternoon",
    incident_time: "At about two thirty this afternoon",
    location: "tripped on the hallway rug",
    incident_type: "tripped on the hallway rug and landed on her left knee",
    description: "tripped on the hallway rug and landed on her left knee",
    antecedent: null,
    actions_taken: "I helped her sit up, checked the knee and put ice on it",
    injury_occurred: "There's a small red mark",
    injury_level: "small red mark, no swelling",
    injury_description: "There's a small red mark, no swelling",
    medical_attention: "Nobody needed a doctor",
    called_911: "Nobody needed a doctor",
    law_enforcement_notified: null,
    guardian_notified_time: "I called her guardian at ten past three",
    guardian_notified_by: "I called her guardian",
    witnesses: null,
  },
};

const port = Number(process.argv[2] ?? 4100);
const SPEECH_DELAY_MS = Number(process.argv[3] ?? 4000);
createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (req.url?.startsWith("/speechtotext/transcriptions:transcribe")) {
      const type = /Content-Type: (audio\/[\w-]+)/i.exec(body.toString("latin1"))?.[1];
      console.log(`speech: ${body.length} bytes, audio part ${type ?? "missing"}`);
      // Real transcription takes a while, long enough for the app to show it is waiting.
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ combinedPhrases: [{ text: TRANSCRIPT }], phrases: [] }));
      }, SPEECH_DELAY_MS);
      return;
    }
    if (req.url === "/openai/v1/chat/completions") {
      const sent = JSON.parse(body.toString());
      const today = /(\d{4}-\d{2}-\d{2})/.exec(sent.messages[0].content)[1];
      console.log(`openai: strict=${sent.response_format.json_schema.strict} today=${today}`);
      const content = JSON.stringify({ ...EXTRACTION, incident_date: today });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content } }] }));
      return;
    }
    res.writeHead(404).end();
  });
}).listen(port, "127.0.0.1", () => console.log(`fake azure on ${port}`));

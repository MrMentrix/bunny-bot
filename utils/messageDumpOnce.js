// One-off log of the messages (text and embeds) of some channels, read only. data/message-dump.json: { "id", "channel": "regex on the channel name" }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const specPath = path.join(dataDir, "message-dump.json");
const donePath = path.join(dataDir, "message-dump.done.json");

export async function dumpMessagesOnce(guild) {
  if (!fs.existsSync(specPath)) return;
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const done = fs.existsSync(donePath) ? JSON.parse(fs.readFileSync(donePath, "utf8")) : [];
  if (done.includes(spec.id)) return;
  fs.writeFileSync(donePath, JSON.stringify([...done, spec.id]));
  const channels = [...(await guild.channels.fetch()).values()].filter((c) => c?.isTextBased() && !c.isThread() && new RegExp(spec.channel, "i").test(c.name));
  for (const channel of channels) {
    console.log(`DUMP ===== ${channel.name} (${channel.id})`);
    const messages = [...(await channel.messages.fetch({ limit: 50 })).values()].reverse();
    for (const m of messages) {
      console.log(`DUMP -- message ${m.id} by ${m.author?.username} (${m.webhookId ? "webhook" : "user"})`);
      if (m.content) console.log(`DUMP text: ${m.content}`);
      for (const e of m.embeds) {
        console.log(`DUMP embed: ${e.title ?? ""} | ${e.description ?? ""}`);
        for (const f of e.fields) console.log(`DUMP   field ${f.name}: ${f.value}`);
      }
    }
  }
}

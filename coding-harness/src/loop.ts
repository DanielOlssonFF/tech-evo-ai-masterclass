import { exec } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

interface ToolCall {
  name: string;
  argumentsText: string;
}

async function sendMessages(conversation: Message[]) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env["OPENROUTER_API_KEY"]!}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "deepseek/deepseek-v4-flash",
      max_tokens: 4000,
      messages: conversation,
    }),
  });
  const data = await response.json()
  return data.choices[0].message.content;
}

const tools: Record<string, (input: any) => Promise<string>> = {
  read: ({ path }) => readFile(path, "utf8"),
  write: async ({ path, content }) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, "utf8");
    return `write: wrote ${content.length} bytes to ${path}`;
  },
  edit: async ({ path, oldText, newText }) => {
    const content = await readFile(path, "utf8");
    await writeFile(path, content.replace(oldText, newText), "utf8");
    return `edit: updated ${path}`;
  },
  bash: ({ command }) => new Promise((resolve) => {
    exec(command, (_error, stdout, stderr) => {
      resolve(`${stdout}${stderr}`.trim() || "(no output)");
    });
  }),
};

function extractToolCall(text: string): ToolCall | null {
  for (const line of text.split("\n")) {
    const match = line.trim().match(/^tool:\s*(\w+)\((.*)\)$/);
    if (match) return { name: match[1]!, argumentsText: match[2]! };
  }
  return null;
}

// Failures become text for the model instead of crashing, so it can try something else.
async function runToolCall({ name, argumentsText }: ToolCall): Promise<string> {
  const tool = tools[name];
  if (!tool) return `error: unknown tool "${name}". Available tools: ${Object.keys(tools).join(", ")}`;

  let input: unknown;
  try {
    input = JSON.parse(argumentsText);
  } catch (error) {
    return `error: arguments for ${name} are not valid JSON: ${(error as Error).message}`;
  }

  try {
    return await tool(input);
  } catch (error) {
    return `error: ${name} failed: ${(error as Error).message}`;
  }
}

function printToolResult(output: string): void {
  const maxTerminalLength = 300;
  const shortened = output.length > maxTerminalLength
    ? `${output.slice(0, maxTerminalLength)}… (${output.length} chars, full text in log)`
    : output;
  console.log(`tool_result: ${shortened}`);
}

const systemPrompt = `You are a coding assistant operating inside a coding agent harness. Help users inspect files, run commands, and modify code.
<tools>
- read: Read a file's contents. Arguments: { "path": string }.
- write: Create or overwrite a file. Arguments: { "path": string, "content": string }.
- edit: Replace exact text in a file. oldText must appear exactly once. Arguments: { "path": string, "oldText": string, "newText": string }.
- bash: Run a shell command. Arguments: { "command": string, "timeout"?: number (ms) }.

When you want to use a tool, reply with exactly one line in the format:
tool: NAME({"arg": "value"})
Use compact single-line JSON with double quotes. After you receive a tool_result(...) message, continue the task. If no tool is needed, just respond normally with your answer.
</tools>

<cwd>
${process.cwd().replace(/\\/g, "/")}
</cwd>
`;

function readResumePath(args: string[]): string | null {
  const flagIndex = args.indexOf("--resume");
  if (flagIndex === -1) return null;
  const path = args[flagIndex + 1];
  if (!path) {
    console.error("Usage: node coding-harness/src/loop.ts --resume <session-log.jsonl>");
    process.exit(1);
  }
  return path;
}

async function loadSessionLog(path: string): Promise<Message[]> {
  const lines = (await readFile(path, "utf8")).split("\n").filter((line) => line.trim());
  const messages: Message[] = [];
  for (const [index, line] of lines.entries()) {
    try {
      const { role, content } = JSON.parse(line);
      messages.push({ role, content });
    } catch {
      // A crash can cut off the last line while it is being written.
      console.error(`Skipping line ${index + 1} of ${path}: not valid JSON`);
    }
  }
  return messages;
}

const conversation: Message[] = [];
const resumePath = readResumePath(process.argv.slice(2));
// A resumed session keeps writing to its own log, so one session is always one file.
const sessionLogPath = resumePath ?? join(".sessions", `${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`);
await mkdir(dirname(sessionLogPath), { recursive: true });

// Every message goes through here, so the log and the conversation never disagree.
async function recordMessage(message: Message): Promise<void> {
  conversation.push(message);
  const logLine = { timestamp: new Date().toISOString(), ...message };
  await appendFile(sessionLogPath, JSON.stringify(logLine) + "\n", "utf8");
}

async function runLoop(prompt: string): Promise<void> {
  await recordMessage({ role: "user", content: prompt });
  while (true) {
    // The model can return null instead of text, which used to crash extractToolCall.
    const reply: string = (await sendMessages(conversation)) ?? "";
    await recordMessage({ role: "assistant", content: reply });
    console.log(reply || "(empty reply)");

    const toolCall = extractToolCall(reply);
    if (toolCall === null) break;

    const output = await runToolCall(toolCall);
    printToolResult(output);
    await recordMessage({ role: "user", content: `tool_result(${JSON.stringify(output)})` });
  }
}

if (resumePath) {
  try {
    // Loaded lines are already in the log, so they go straight into the conversation.
    conversation.push(...await loadSessionLog(resumePath));
  } catch (error) {
    console.error(`Cannot resume from ${resumePath}: ${(error as Error).message}`);
    process.exit(1);
  }
  await recordMessage({
    role: "user",
    content: `[harness] Session resumed at ${new Date().toISOString()}. Files on disk may have changed ` +
      `since the earlier messages. Read a file again before you rely on its content or edit it.`,
  });
  console.log(`Resumed ${conversation.length} messages from ${resumePath}`);
} else {
  await recordMessage({ role: "system", content: systemPrompt });
}
console.log(`Session log: ${sessionLogPath}`);

process.stdin.setEncoding("utf8");
process.stdout.write("> ");
for await (const chunk of process.stdin as AsyncIterable<string>) {
  const prompt = chunk.trim();
  if (prompt) await runLoop(prompt);
  process.stdout.write("> ");
}
console.error(JSON.stringify(conversation));

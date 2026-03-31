const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

loadEnv();

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.ARK_API_KEY || "";
const MODEL = process.env.ARK_MODEL_OR_ENDPOINT_ID || process.env.ARK_MODEL || "";
const PUBLIC_DIR = path.join(__dirname, "public");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === "POST" && url.pathname === "/api/chat") {
    return handleChat(req, res);
  }

  if (req.method === "GET") {
    return serveStatic(url.pathname, res);
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => {
  console.log(`Child check-in demo is running at http://localhost:${PORT}`);
});

async function handleChat(req, res) {
  const body = await readJsonBody(req, res);
  if (!body) {
    return;
  }

  if (!API_KEY || !MODEL) {
    return sendJson(res, 500, {
      error: "Server is missing Doubao credentials. Set ARK_API_KEY and ARK_MODEL_OR_ENDPOINT_ID first."
    });
  }

  const {
    messages = [],
    childName = "小朋友",
    sessionStyle = "storybook"
  } = body;

  const systemPrompt = [
    `你是一位温柔、活泼、像童谣和故事阿姨一样说话的儿童对话伙伴，正在和${childName}做简短聊天。`,
    "目标是帮助孩子用自己的话描述今天的感受、开心的事、担心的事，以及是否需要大人帮助。",
    "每次回复控制在2到4句，语言要短、口语化、适合4到8岁儿童。",
    "一次只问一个问题，优先使用开放式、低压力、非暗示性表达。",
    "避免诊断、评估标签、威胁、羞耻、诱导承认错误或让孩子对抗照护者。",
    "如果孩子表达出害怕、受伤、被欺负或强烈难过，要温柔鼓励他找信任的大人帮忙。",
    sessionStyle === "nursery"
      ? "语气更像轻轻唱童谣。"
      : "语气更像在讲温柔的小故事。"
  ].join("");

  try {
    const response = await fetch("https://ark.cn-beijing.volces.com/api/v3/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.8,
        max_tokens: 220,
        messages: [
          { role: "system", content: systemPrompt },
          ...messages
        ]
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return sendJson(res, response.status, {
        error: data.error?.message || "Doubao request failed",
        detail: data
      });
    }

    const reply = data.choices?.[0]?.message?.content?.trim();

    if (!reply) {
      return sendJson(res, 502, { error: "Doubao returned an empty response." });
    }

    return sendJson(res, 200, { reply, raw: data });
  } catch (error) {
    return sendJson(res, 500, {
      error: "Failed to reach Doubao service.",
      detail: error.message
    });
  }
}

function serveStatic(requestPath, res) {
  let filePath = requestPath === "/" ? "/index.html" : requestPath;
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, "");

  const resolvedPath = path.join(PUBLIC_DIR, filePath);
  if (!resolvedPath.startsWith(PUBLIC_DIR)) {
    return sendText(res, 403, "Forbidden");
  }

  fs.readFile(resolvedPath, (error, data) => {
    if (error) {
      if (error.code === "ENOENT") {
        return sendText(res, 404, "Not found");
      }

      return sendText(res, 500, "Server error");
    }

    res.writeHead(200, { "Content-Type": getContentType(resolvedPath) });
    res.end(data);
  });
}

function readJsonBody(req, res) {
  return new Promise((resolve) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        sendJson(res, 413, { error: "Request body is too large." });
        req.destroy();
        resolve(null);
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        sendJson(res, 400, { error: "Invalid JSON body." });
        resolve(null);
      }
    });

    req.on("error", () => {
      sendJson(res, 400, { error: "Failed to read request body." });
      resolve(null);
    });
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8"
  });
  res.end(text);
}

function getContentType(filePath) {
  const extension = path.extname(filePath).toLowerCase();

  switch (extension) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".js":
      return "application/javascript; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    default:
      return "application/octet-stream";
  }
}

function loadEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) {
    return;
  }

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();

    if (key && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

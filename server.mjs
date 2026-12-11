import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCredentials } from "./credentials.mjs";
import { getVisionProviderSettings } from "./vision-provider.mjs";
import { getStepImageInputs } from "./workflow.mjs";
import { retryGemini503 } from "./gemini-retry.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 12 * 1024 * 1024;
const MAX_ACTIVE_GENERATIONS = 2;
const SESSION_TTL_MS = 30 * 60 * 1000;
const sessions = new Map();
let activeGenerations = 0;
const fluxModel = process.env.BFL_MODEL || "flux-2-pro";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function readCookie(request, name) {
  const cookies = request.headers.cookie || "";
  for (const item of cookies.split(";")) {
    const separator = item.indexOf("=");
    if (separator > 0 && item.slice(0, separator).trim() === name) {
      return item.slice(separator + 1).trim();
    }
  }
  return "";
}

function getSession(request) {
  const id = readCookie(request, "drawing_session");
  const session = sessions.get(id);
  if (!session) return null;
  if (Date.now() - session.lastSeen > SESSION_TTL_MS) {
    sessions.delete(id);
    return null;
  }
  session.lastSeen = Date.now();
  return session;
}

function assertSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return;
  try {
    if (new URL(origin).host !== request.headers.host) {
      throw new HttpError(403, "Origem da solicitação não autorizada.");
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(403, "Origem da solicitação inválida.");
  }
}

async function readJson(request) {
  const declaredSize = Number(request.headers["content-length"] || 0);
  if (declaredSize > MAX_JSON_BYTES) throw new HttpError(413, "A solicitação excede o limite permitido.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_JSON_BYTES) throw new HttpError(413, "A solicitação excede o limite permitido.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "A solicitação precisa conter JSON válido.");
  }
}

function parseImageDataUrl(value) {
  if (typeof value !== "string") throw new HttpError(400, "Envie uma imagem válida.");
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new HttpError(400, "Formato de imagem inválido. Use PNG, JPG ou WEBP.");
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new HttpError(413, "A imagem precisa ter no máximo 10 MB.");
  }
  const type = match[1];
  const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const isWebp = bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if ((type === "png" && !isPng) || (type === "jpeg" && !isJpeg) || (type === "webp" && !isWebp)) {
    throw new HttpError(400, "O conteúdo do arquivo não corresponde ao formato informado.");
  }
  return { bytes, base64: match[2], mime: `image/${type}` };
}

async function requestJson(url, options, provider) {
  let response;
  try {
    const sendRequest = () => fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
    response = provider === "Google Gemini"
      ? await retryGemini503(sendRequest)
      : await sendRequest();
  } catch {
    throw new Error(`Não foi possível alcançar o serviço ${provider}. Confira a conexão e tente novamente.`);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(provider === "Flux"
        ? "A chave Flux foi recusada. Verifique a chave e tente novamente."
        : `A chave de ${provider} foi recusada. Confira se a chave corresponde ao provedor selecionado.`);
    }
    if (response.status === 402 || response.status === 429) {
      throw new Error(`${provider} informou limite ou créditos insuficientes. Verifique sua conta e tente novamente.`);
    }
    if (response.status === 404) {
      throw new Error(`O endpoint ou modelo configurado para ${provider} não está disponível.`);
    }
    if (response.status === 503) {
      throw new Error(`${provider} está temporariamente indisponível ou sobrecarregado (HTTP 503). O app tentou novamente; aguarde um pouco e tente outra vez.`);
    }
    throw new Error(`${provider} recusou a solicitação (HTTP ${response.status}). Revise os parâmetros e o modelo configurado.`);
  }
  return result;
}

async function analyzeImage(imageBase64, stepCount, key, visionProvider) {
  const systemPrompt = [
    "Você é um professor de desenho observacional.",
    "Analise a imagem e crie exatamente N etapas progressivas, nesta ordem: eixos e formas geométricas básicas; contornos principais; detalhes internos; texturas e sombreamento.",
    "Retorne somente JSON válido no formato {\"etapas\":[{\"passo\":1,\"titulo\":\"...\",\"instrucao\":\"...\",\"tracos_novos\":\"...\"}]}.",
    "Cada instrucao deve ser uma frase curta e prática em português. tracos_novos descreve apenas as linhas adicionadas naquela etapa, com posição e forma específicas, para permitir desenhá-las isoladamente.",
    "Não inclua texto que não esteja visível, não invente detalhes, distribua as categorias de modo gradual e cubra a imagem inteira ao final.",
  ].join(" ");
  const result = await requestJson(`${visionProvider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: visionProvider.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: [
            { type: "text", text: `Crie o guia em exatamente ${stepCount} etapas. O campo passo deve ir de 1 a ${stepCount}.` },
            { type: "image_url", image_url: { url: `data:image/png;base64,${imageBase64}`, detail: "high" } },
          ],
        },
      ],
    }),
  }, visionProvider.label);
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error("O modelo de visão não retornou um guia legível.");
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("O modelo de visão não retornou JSON válido. Tente novamente.");
  }
  const steps = Array.isArray(parsed) ? parsed : parsed.etapas ?? parsed.steps;
  if (!Array.isArray(steps) || steps.length !== stepCount) {
    throw new Error(`O modelo de visão retornou um número incorreto de etapas; eram esperadas ${stepCount}.`);
  }
  return steps.map((step, index) => {
    const title = String(step.titulo || step.title || "").trim();
    const instruction = String(step.instrucao || step.instruction || "").trim();
    const newStrokes = String(step.tracos_novos || step.new_strokes || "").trim();
    if (!title || !instruction || !newStrokes || title.length > 100 || instruction.length > 300 || newStrokes.length > 1200) {
      throw new Error(`O modelo de visão retornou dados incompletos na etapa ${index + 1}.`);
    }
    return { passo: index + 1, titulo: title, instrucao: instruction, tracos_novos: newStrokes };
  });
}

function trustedPollingUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("O Flux retornou um endereço de acompanhamento inválido.");
  }
  const allowedHosts = new Set(["api.bfl.ai", "api.eu.bfl.ai", "api.us.bfl.ai"]);
  if (url.protocol !== "https:" || !allowedHosts.has(url.hostname)) {
    throw new Error("O Flux retornou um domínio de acompanhamento não autorizado.");
  }
  return url;
}

async function downloadGeneratedImage(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("O Flux retornou um endereço de imagem inválido.");
  }
  if (url.protocol !== "https:" || !url.hostname.startsWith("delivery.") || !url.hostname.endsWith(".bfl.ai")) {
    throw new Error("O Flux retornou um domínio de imagem não autorizado.");
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!response?.ok) throw new Error("Não foi possível baixar a imagem gerada pelo Flux.");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > MAX_OUTPUT_BYTES) throw new Error("A imagem gerada excede o limite de tamanho.");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_OUTPUT_BYTES) throw new Error("A imagem gerada excede o limite de tamanho.");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  let mime;
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) mime = "image/png";
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = "image/jpeg";
  else if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") mime = "image/webp";
  else throw new Error("O Flux retornou uma imagem em um formato não suportado.");
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

async function createFluxImage(prompt, images, apiKey, sendEvent) {
  const body = {
    prompt,
    width: 1024,
    height: 1024,
    output_format: "png",
    disable_pup: true,
  };
  if (images[0]) body.input_image = images[0];
  if (images[1]) body.input_image_2 = images[1];

  const task = await requestJson(`https://api.bfl.ai/v1/${fluxModel}`, {
    method: "POST",
    headers: { "x-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  }, "Flux");
  const pollUrl = trustedPollingUrl(task.polling_url);
  const deadline = Date.now() + 5 * 60 * 1000;
  let lastProgressUpdate = 0;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const result = await requestJson(pollUrl, {
      method: "GET",
      headers: { "x-key": apiKey, Accept: "application/json" },
    }, "Flux");
    if (result.status === "Ready") {
      if (typeof result.result?.sample !== "string") throw new Error("O Flux terminou sem retornar a imagem.");
      return downloadGeneratedImage(result.result.sample);
    }
    if (["Error", "Failed", "Request Moderated", "Content Moderated", "No Card Generated"].includes(result.status)) {
      throw new Error(`O Flux não conseguiu gerar a imagem (${result.status}). Ajuste a referência ou o texto do passo.`);
    }
    if (Date.now() - lastProgressUpdate > 8000) {
      sendEvent({ type: "progress", stage: "Gerando imagem", message: `O Flux está criando a imagem (${result.status || "em andamento"}).` });
      lastProgressUpdate = Date.now();
    }
  }
  throw new Error("A geração excedeu cinco minutos de espera. Tente novamente.");
}

function sendEvent(response, event) {
  response.write(`${JSON.stringify(event)}\n`);
}

async function runGeneration(response, session, payload) {
  const image = parseImageDataUrl(payload.image);
  const stepCount = Number(payload.steps);
  const visionProvider = getVisionProviderSettings(session?.visionProvider || "openai");
  if (!visionProvider) throw new HttpError(400, "Selecione OpenAI ou Gemini como provedor de visão.");
  if (!Number.isInteger(stepCount) || stepCount < 3 || stepCount > 10) {
    throw new HttpError(400, "Escolha entre 3 e 10 etapas.");
  }
  const { fluxKey: apiKey, visionKey } = resolveCredentials(session);
  if (!apiKey || !visionKey) {
    throw new HttpError(401, "Conecte as chaves Flux e do provedor de visão antes de gerar o guia.");
  }

  response.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Content-Type-Options": "nosniff",
    "Connection": "keep-alive",
  });
  sendEvent(response, { type: "progress", stage: "Analisando referência", message: "Analisando a imagem e planejando a ordem dos traços…" });

  const steps = await analyzeImage(image.base64, stepCount, visionKey, visionProvider);
  sendEvent(response, { type: "plan", steps });

  sendEvent(response, { type: "progress", stage: "Construindo a referência", message: "Criando o desenho âncora em preto e branco…" });
  const anchor = await createFluxImage(
    "Converta a imagem de referência em um desenho limpo de contornos pretos sobre fundo branco puro no estilo esboço a lápis técnico, mantendo exatamente a mesma posição, ângulo e proporções, removendo o fundo desnecessário, sem cores e sem texto.",
    [image.base64],
    apiKey,
    (event) => sendEvent(response, event),
  );
  sendEvent(response, { type: "baseline", image: anchor });

  let previousImage = anchor;
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    sendEvent(response, {
      type: "progress",
      stage: `Etapa ${index + 1} de ${steps.length}`,
      message: `Desenhando: ${step.titulo}.`,
    });
    const inputs = getStepImageInputs(index, previousImage, anchor);
    const currentImage = await createFluxImage(
      `Mantenha todos os traços existentes da imagem do passo anterior exatamente na mesma posição em cor preta sobre fundo branco puro e adicione apenas estes elementos: ${step.tracos_novos}. Mantenha o mesmo enquadramento, sem cores e sem texto.`,
      inputs,
      apiKey,
      (event) => sendEvent(response, event),
    );
    previousImage = currentImage;
    sendEvent(response, {
      type: "frame",
      index: index + 1,
      title: step.titulo,
      instruction: step.instrucao,
      image: currentImage,
    });
  }
  sendEvent(response, { type: "done" });
  response.end();
}

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".js": "text/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

async function serveStatic(request, response, pathname) {
  const relativePath = pathname === "/" ? "index.html" : decodeURIComponent(pathname).slice(1);
  const target = path.resolve(PUBLIC_DIR, relativePath);
  if (!target.startsWith(`${PUBLIC_DIR}${path.sep}`)) throw new HttpError(404, "Arquivo não encontrado.");
  const data = await readFile(target).catch(() => null);
  if (!data) throw new HttpError(404, "Arquivo não encontrado.");
  response.writeHead(200, {
    "Content-Type": contentTypes[path.extname(target)] || "application/octet-stream",
    "Cache-Control": "no-cache",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  response.end(data);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (request.method === "GET" && url.pathname === "/api/health") {
      return sendJson(response, 200, { status: "ok" });
    }

    if (request.method === "GET" && url.pathname === "/api/config") {
      const session = getSession(request);
      const visionProvider = session?.visionProvider || "openai";
      const credentials = resolveCredentials(session, process.env, visionProvider);
      return sendJson(response, 200, {
        fluxConfigured: Boolean(credentials.fluxKey),
        visionConfigured: Boolean(credentials.visionKey),
        visionProvider,
      });
    }

    if (request.method === "POST" && url.pathname === "/api/session") {
      assertSameOrigin(request);
      const payload = await readJson(request);
      const providedKey = typeof payload.apiKey === "string" ? payload.apiKey.trim() : "";
      const providedVisionKey = typeof payload.visionKey === "string" ? payload.visionKey.trim() : "";
      const visionProvider = typeof payload.visionProvider === "string" ? payload.visionProvider : "openai";
      if (!getVisionProviderSettings(visionProvider)) {
        throw new HttpError(400, "Selecione OpenAI ou Gemini como provedor de visão.");
      }
      if (
        [providedKey, providedVisionKey].some(
          (key) => key.length > 512 || /[\r\n]/.test(key),
        )
      ) {
        throw new HttpError(400, "Uma das chaves informadas tem um formato inválido.");
      }
      const existingId = readCookie(request, "drawing_session");
      const id = existingId && sessions.has(existingId) ? existingId : randomBytes(32).toString("base64url");
      const session = sessions.get(id) || { lastSeen: Date.now(), fluxKey: "", visionKey: "" };
      if (providedKey) session.fluxKey = providedKey;
      if (providedVisionKey) session.visionKey = providedVisionKey;
      session.visionProvider = visionProvider;
      const credentials = resolveCredentials(session, process.env, visionProvider);
      if (!credentials.fluxKey || !credentials.visionKey) {
        throw new HttpError(400, "Informe as chaves Flux e do provedor de visão. Ambas são necessárias para gerar o guia.");
      }
      session.lastSeen = Date.now();
      sessions.set(id, session);
      const forwardedProtocol = request.headers["x-forwarded-proto"]?.split(",")[0].trim();
      const secure = request.socket.encrypted || forwardedProtocol === "https" ? "; Secure" : "";
      return sendJson(response, 200, {
        connected: true,
        fluxConfigured: Boolean(credentials.fluxKey),
        visionConfigured: Boolean(credentials.visionKey),
        visionProvider: session.visionProvider,
      }, {
        "Set-Cookie": `drawing_session=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800${secure}`,
      });
    }

    if (request.method === "DELETE" && url.pathname === "/api/session") {
      assertSameOrigin(request);
      const id = readCookie(request, "drawing_session");
      sessions.delete(id);
      return sendJson(response, 200, { connected: false }, {
        "Set-Cookie": "drawing_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
      });
    }

    if (request.method === "POST" && url.pathname === "/api/generate") {
      assertSameOrigin(request);
      const session = getSession(request);
      const visionProvider = session?.visionProvider || "openai";
      const credentials = resolveCredentials(session, process.env, visionProvider);
      if (!credentials.fluxKey || !credentials.visionKey) {
        throw new HttpError(401, "Conecte as chaves Flux e do provedor de visão para começar.");
      }
      if (session?.generating) {
        throw new HttpError(429, "Já existe uma geração em andamento nesta sessão.");
      }
      if (activeGenerations >= MAX_ACTIVE_GENERATIONS) {
        throw new HttpError(503, "O serviço está ocupado. Aguarde uma geração terminar e tente novamente.");
      }
      const payload = await readJson(request);
      const activeSession = session || { fluxKey: "", visionKey: "", lastSeen: Date.now() };
      activeSession.generating = true;
      activeGenerations += 1;
      try {
        await runGeneration(response, activeSession, payload);
      } catch (error) {
        if (response.headersSent) {
          sendEvent(response, { type: "error", message: error.message || "A geração falhou." });
          response.end();
        } else {
          throw error;
        }
      } finally {
        activeSession.generating = false;
        activeGenerations -= 1;
      }
      return;
    }

    if (request.method === "GET" && !url.pathname.startsWith("/api/")) {
      return await serveStatic(request, response, url.pathname);
    }
    sendJson(response, 404, { error: "Rota não encontrada." });
  } catch (error) {
    if (response.headersSent) {
      response.end();
    } else {
      const status = error instanceof HttpError ? error.status : 500;
      sendJson(response, status, { error: error.message || "Erro interno do servidor." });
    }
  }
});

setInterval(() => {
  const cutoff = Date.now() - SESSION_TTL_MS;
  for (const [id, session] of sessions) {
    if (session.lastSeen < cutoff) sessions.delete(id);
  }
}, 5 * 60 * 1000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Traço a Traço ouvindo em ${HOST}:${PORT}`);
  console.log(`Modelo de imagem Flux: ${fluxModel}`);
});

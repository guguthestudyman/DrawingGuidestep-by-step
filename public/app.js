import { makeDifferenceImage } from "./diff.js";

const byId = (id) => document.getElementById(id);
const form = byId("setup-form");
const imageInput = byId("image-input");
const dropZone = byId("drop-zone");
const preview = byId("image-preview");
const previewWrap = byId("preview-wrap");
const generateButton = byId("generate-button");
const installButton = byId("install-app");
const topbarNote = document.querySelector(".topbar-note");
const keyInput = byId("flux-key");
const visionKeyInput = byId("vision-key");
const visionProviderInput = byId("vision-provider");
const visionProviderHelp = byId("vision-provider-help");
const statusMessage = byId("connection-status");
const providerNotice = byId("provider-notice");
const progressSection = byId("progress-section");
const progressMessage = byId("progress-message");
const progressTitle = byId("progress-title");
const progressCount = byId("progress-count");
const progressBar = byId("progress-bar");
const planContainer = byId("guide-plan");
const framesContainer = byId("frames-grid");
const errorMessage = byId("error-message");

let sourceFile = null;
let isConnected = false;
let isGenerating = false;
let guideSteps = [];
let pendingInstallPrompt = null;
let savedVisionProvider = "openai";

function updateVisionProviderHelp() {
  if (visionProviderInput.value === "gemini") {
    visionKeyInput.placeholder = "Chave Gemini API do AI Studio";
    visionProviderHelp.textContent =
      "Use uma chave Gemini API do Google AI Studio. Chaves da API Cloud Vision (OCR) não funcionam neste fluxo.";
    return;
  }
  visionKeyInput.placeholder = "Chave OpenAI";
  visionProviderHelp.textContent =
    "Use uma chave OpenAI ou de um provedor compatível com a API de Chat Completions.";
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  pendingInstallPrompt = event;
  installButton.hidden = false;
  topbarNote.hidden = true;
});

installButton.addEventListener("click", async () => {
  if (!pendingInstallPrompt) return;
  await pendingInstallPrompt.prompt();
  const choice = await pendingInstallPrompt.userChoice;
  if (choice.outcome === "accepted") {
    updateConnectionStatus("Traço a Traço foi instalado no dispositivo.");
  }
  pendingInstallPrompt = null;
  installButton.hidden = true;
  topbarNote.hidden = false;
});

window.addEventListener("appinstalled", () => {
  pendingInstallPrompt = null;
  installButton.hidden = true;
  topbarNote.hidden = false;
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch((error) => {
      console.error("Não foi possível registrar o service worker:", error);
    });
  });
}

async function loadConfiguration() {
  try {
    const response = await fetch("/api/config");
    const config = await response.json();
    isConnected = config.fluxConfigured;
    savedVisionProvider = config.visionProvider === "gemini" ? "gemini" : "openai";
    visionProviderInput.value = savedVisionProvider;
    updateVisionProviderHelp();
    updateConnectionStatus(
      isConnected ? "Chave Flux configurada para esta sessão." : "Informe suas chaves Flux e de visão.",
    );
    if (!config.visionConfigured) {
      providerNotice.hidden = false;
      providerNotice.textContent =
        "A análise da imagem exige uma chave de modelo multimodal separada. A API Flux gera e edita imagens, mas não retorna o guia JSON. Cada visitante usa sua própria chave de visão.";
    }
  } catch {
    updateConnectionStatus("Não foi possível conectar ao servidor local.", true);
  }
  updateGenerateButton();
}

function updateConnectionStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.dataset.state = isError ? "error" : "ready";
}

function updateGenerateButton() {
  const visionReady = providerNotice.hidden;
  const providerSaved = visionProviderInput.value === savedVisionProvider;
  generateButton.disabled = !sourceFile || !isConnected || !visionReady || !providerSaved || isGenerating;
}

function setFile(file) {
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    updateConnectionStatus("Escolha uma imagem JPG, PNG ou WEBP.", true);
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    updateConnectionStatus("A imagem precisa ter no máximo 10 MB.", true);
    return;
  }
  sourceFile = file;
  preview.src = URL.createObjectURL(file);
  preview.alt = `Prévia da imagem ${file.name}`;
  byId("file-label").textContent = file.name;
  previewWrap.hidden = false;
  dropZone.hidden = true;
  updateConnectionStatus(isConnected ? "Chave Flux configurada para esta sessão." : "Conecte sua chave Flux para começar.");
  updateGenerateButton();
}

function removeFile() {
  if (preview.src.startsWith("blob:")) URL.revokeObjectURL(preview.src);
  preview.removeAttribute("src");
  sourceFile = null;
  imageInput.value = "";
  previewWrap.hidden = true;
  dropZone.hidden = false;
  byId("file-label").textContent = "Arraste sua imagem até aqui";
  updateGenerateButton();
}

function normalizeImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      if (image.naturalWidth * image.naturalHeight > 40_000_000) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("A imagem ultrapassa o limite de 40 megapixels."));
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 1024;
      const context = canvas.getContext("2d");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, 1024, 1024);
      const scale = Math.min(1024 / image.width, 1024 / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      context.drawImage(image, (1024 - width) / 2, (1024 - height) / 2, width, height);
      URL.revokeObjectURL(objectUrl);
      resolve(canvas.toDataURL("image/png"));
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Não foi possível abrir esse arquivo de imagem."));
    };
    image.src = objectUrl;
  });
}

function setProgress(message, stage = "", step = 0) {
  progressMessage.textContent = message;
  progressTitle.textContent = stage || "Preparando seu guia…";
  if (step > 0) {
    progressCount.textContent = `ETAPA ${step} DE ${guideSteps.length}`;
    progressBar.style.width = `${Math.round((step / guideSteps.length) * 100)}%`;
  } else {
    progressCount.textContent = "";
    progressBar.style.width = "4%";
  }
}

function renderPlan(steps) {
  guideSteps = steps;
  planContainer.replaceChildren(
    ...steps.map((step) => {
      const chip = document.createElement("span");
      chip.className = "plan-chip";
      chip.textContent = `${step.passo}. ${step.titulo}`;
      chip.dataset.step = String(step.passo);
      return chip;
    }),
  );
}

function renderFrame(event, imageSource) {
  const card = document.createElement("article");
  card.className = "frame-card";
  const imageWrap = document.createElement("div");
  imageWrap.className = "frame-image-wrap";
  const image = document.createElement("img");
  image.src = imageSource;
  image.alt = `Desenho da etapa ${event.index}: ${event.title}`;
  image.loading = "lazy";
  imageWrap.append(image);
  const copy = document.createElement("div");
  copy.className = "frame-copy";
  const number = document.createElement("span");
  number.className = "frame-number";
  number.textContent = `ETAPA ${String(event.index).padStart(2, "0")}`;
  const title = document.createElement("h3");
  title.textContent = event.title;
  const instruction = document.createElement("p");
  instruction.textContent = event.instruction;
  copy.append(number, title, instruction);
  card.append(imageWrap, copy);
  framesContainer.append(card);
  const currentChip = planContainer.querySelector(`[data-step="${event.index}"]`);
  currentChip?.classList.add("is-current");
}

async function processEvents(response) {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "A geração não pôde ser iniciada.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let previousFrame = null;

  async function handleEvent(event) {
    if (event.type === "progress") {
      setProgress(event.message, event.stage);
    } else if (event.type === "baseline") {
      previousFrame = event.image;
    } else if (event.type === "plan") {
      renderPlan(event.steps);
      setProgress("Etapas definidas. Preparando o desenho base…", "Construindo a referência");
    } else if (event.type === "frame") {
      setProgress(`Colorindo apenas os traços novos da etapa ${event.index}.`, "Comparando os traços", event.index);
      const output = previousFrame
        ? await makeDifferenceImage(previousFrame, event.image)
        : event.image;
      renderFrame(event, output);
      previousFrame = output;
    } else if (event.type === "error") {
      throw new Error(event.message);
    } else if (event.type === "done") {
      progressTitle.textContent = "Seu guia está pronto.";
      progressCount.textContent = `${guideSteps.length} ETAPAS`;
      progressBar.style.width = "100%";
      progressMessage.textContent = "Desenhe cada quadro na ordem; os traços vermelhos são os que entram agora.";
    }
  }

  while (true) {
    const { value, done } = await reader.read();
    pending += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = pending.split("\n");
    pending = lines.pop() || "";
    for (const line of lines) {
      if (line.trim()) await handleEvent(JSON.parse(line));
    }
    if (done) break;
  }
  if (pending.trim()) await handleEvent(JSON.parse(pending));
}

async function connectCredentials() {
  const key = keyInput.value.trim();
  const visionKey = visionKeyInput.value.trim();
  if (!key && !visionKey && !isConnected) {
    updateConnectionStatus("Informe suas chaves Flux e de visão para continuar.", true);
    return;
  }
  byId("save-key").disabled = true;
  updateConnectionStatus("Guardando as chaves na sessão…");
  try {
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: key, visionKey, visionProvider: visionProviderInput.value }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Não foi possível guardar as chaves.");
    isConnected = result.fluxConfigured;
    savedVisionProvider = result.visionProvider === "gemini" ? "gemini" : "openai";
    keyInput.value = "";
    visionKeyInput.value = "";
    providerNotice.hidden = result.visionConfigured;
    updateConnectionStatus("Chaves e provedor guardados apenas na memória desta sessão; serão validados na geração.");
  } catch (error) {
    updateConnectionStatus(error.message, true);
  } finally {
    byId("save-key").disabled = false;
    updateGenerateButton();
  }
}

async function forgetCredentials() {
  const response = await fetch("/api/session", { method: "DELETE" });
  if (!response.ok) {
    updateConnectionStatus("Não foi possível apagar as chaves desta sessão.", true);
    return;
  }
  const configResponse = await fetch("/api/config");
  if (!configResponse.ok) {
    updateConnectionStatus("As chaves da sessão foram removidas, mas não foi possível ler a configuração do servidor.", true);
    return;
  }
  const config = await configResponse.json();
  isConnected = config.fluxConfigured;
  savedVisionProvider = config.visionProvider === "gemini" ? "gemini" : "openai";
  visionProviderInput.value = savedVisionProvider;
  updateVisionProviderHelp();
  keyInput.value = "";
  visionKeyInput.value = "";
  providerNotice.hidden = config.visionConfigured;
  if (!config.visionConfigured) {
    providerNotice.textContent =
      "A análise exige uma chave de visão separada; o Flux não retorna o guia JSON multimodal.";
  }
  updateConnectionStatus(
    isConnected ? "Chaves da sessão removidas; o servidor mantém credenciais padrão." : "Chaves removidas da sessão.",
  );
  updateGenerateButton();
}

async function generateGuide(event) {
  event.preventDefault();
  if (!sourceFile || isGenerating) return;
  isGenerating = true;
  updateGenerateButton();
  progressSection.hidden = false;
  errorMessage.hidden = true;
  framesContainer.replaceChildren();
  planContainer.replaceChildren();
  guideSteps = [];
  progressSection.scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const image = await normalizeImage(sourceFile);
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image,
        steps: Number(byId("steps-input").value),
      }),
    });
    await processEvents(response);
  } catch (error) {
    errorMessage.textContent = error.message || "Ocorreu um erro ao gerar o guia.";
    errorMessage.hidden = false;
    progressTitle.textContent = "Não foi possível terminar o guia.";
  } finally {
    isGenerating = false;
    updateGenerateButton();
  }
}

imageInput.addEventListener("change", (event) => setFile(event.target.files[0]));
byId("remove-image").addEventListener("click", removeFile);
byId("save-key").addEventListener("click", connectCredentials);
byId("clear-keys").addEventListener("click", forgetCredentials);
visionProviderInput.addEventListener("change", () => {
  updateVisionProviderHelp();
  if (isConnected && visionProviderInput.value !== savedVisionProvider) {
    updateConnectionStatus("Guarde novamente para aplicar a troca de provedor nesta sessão.");
  }
  updateGenerateButton();
});
form.addEventListener("submit", generateGuide);

for (const [buttonId, delta] of [["steps-down", -1], ["steps-up", 1]]) {
  byId(buttonId).addEventListener("click", () => {
    const input = byId("steps-input");
    input.value = Math.max(3, Math.min(10, Number(input.value || 6) + delta));
  });
}
byId("steps-input").addEventListener("change", (event) => {
  event.target.value = Math.max(3, Math.min(10, Number(event.target.value || 6)));
});

for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("is-dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("is-dragging");
  });
}
dropZone.addEventListener("drop", (event) => setFile(event.dataTransfer.files[0]));

updateVisionProviderHelp();
loadConfiguration();

export function getVisionProviderSettings(providerName, environment = process.env) {
  if (providerName === "openai") {
    return {
      label: "OpenAI",
      baseUrl: (environment.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
      model: environment.OPENAI_VISION_MODEL || "gpt-4.1-mini",
    };
  }
  if (providerName === "gemini") {
    return {
      label: "Google Gemini",
      baseUrl: (environment.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/+$/, ""),
      model: environment.GEMINI_VISION_MODEL || "gemini-4-hydrogen",
    };
  }
  return null;
}

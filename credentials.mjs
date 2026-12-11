export function resolveCredentials(session, environment = process.env, visionProvider = "openai") {
  const defaultVisionKey = visionProvider === "gemini"
    ? environment.GEMINI_API_KEY
    : environment.OPENAI_API_KEY;
  return {
    fluxKey: session?.fluxKey || environment.BFL_API_KEY || "",
    visionKey: session?.visionKey || defaultVisionKey || "",
  };
}

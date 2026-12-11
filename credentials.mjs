export function resolveCredentials(session, environment = process.env) {
  return {
    fluxKey: session?.fluxKey || environment.BFL_API_KEY || "",
    visionKey: session?.visionKey || environment.OPENAI_API_KEY || "",
  };
}

const MAX_503_RETRIES = 2;

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function retryGemini503(operation, options = {}) {
  const delay = options.wait || wait;
  const random = options.random || Math.random;
  let retries = 0;

  while (true) {
    const response = await operation();
    if (response.status !== 503 || retries >= MAX_503_RETRIES) return response;

    const backoff = 500 * (2 ** retries);
    await delay(backoff + Math.floor(random() * 250));
    retries += 1;
  }
}

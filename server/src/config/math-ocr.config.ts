import { registerAs } from "@nestjs/config";

export default registerAs("mathOcr", () => ({
  azureApiKey: process.env.AZURE_OPENAI_API_KEY ?? "",
  azureEndpoint:
    process.env.AZURE_OPENAI_ENDPOINT ??
    (process.env.AZURE_OPENAI_INSTANCE
      ? `https://${process.env.AZURE_OPENAI_INSTANCE}.openai.azure.com/`
      : ""),
  azureDeployment:
    process.env.MATH_OCR_DEPLOYMENT ??
    process.env.AZURE_OPENAI_VISION_DEPLOYMENT ??
    process.env.AZURE_OPENAI_DEPLOYMENT ??
    process.env.MATH_OCR_MODEL ??
    "gpt-5.4-mini",
  azureApiVersion: process.env.MATH_OCR_AZURE_API_VERSION ?? "preview",
  model: process.env.MATH_OCR_MODEL ?? "gpt-5.4-mini",
  timeoutMs: parseInt(process.env.MATH_OCR_TIMEOUT_MS ?? "600000", 10),
}));

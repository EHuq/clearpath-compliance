/** The only code that knows about Gemini. Owned by A2. Needs GEMINI_API_KEY. */
import { ApiError, GoogleGenAI, type Part } from "@google/genai";
import { ModelUnavailable, type AskModel } from "./model";

export const askGemini: AskModel = async ({ model, system, ad, image, schema, timeoutMs }) => {
  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const signal = AbortSignal.timeout(timeoutMs);
  const parts: Part[] = [{ text: ad }];
  if (image) parts.push({ inlineData: { mimeType: image.type, data: image.data.toString("base64") } });
  try {
    const response = await client.models.generateContent({
      model,
      contents: [{ role: "user", parts }],
      config: {
        systemInstruction: system, responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0,
        abortSignal: signal, httpOptions: { retryOptions: { attempts: 1 } },
      },
    });
    if (!response.text) throw new Error(`Empty reply: ${response.candidates?.[0]?.finishReason ?? response.promptFeedback?.blockReason ?? "no reason given"}`);
    return response.text;
  } catch (error) {
    if (signal.aborted) throw new ModelUnavailable(`${model} timed out`);
    // 404 means the model name was retired, so the fallback is worth trying too.
    if (error instanceof ApiError && (error.status === 429 || error.status === 404 || error.status >= 500)) throw new ModelUnavailable(`${model} answered ${error.status}`, { cause: error });
    throw error;
  }
};

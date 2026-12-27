import type { LlmConfig } from "../domain/settings";

export interface ILlmProvider {
  readonly id: string;
  testConnection(
    config: LlmConfig
  ): Promise<{ ok: boolean; latencyMs?: number; error?: string }>;
  completeJson<T>(params: {
    config: LlmConfig;
    systemPrompt: string;
    userPrompt: string;
    signal?: AbortSignal;
  }): Promise<T>;
}

export class OpenAiCompatLlmProvider implements ILlmProvider {
  readonly id = "openai-compat";

  async testConnection(
    config: LlmConfig
  ): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
    if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
      return { ok: false, error: "请先完整填写 Base URL、API Key 和 Model 名称。" };
    }
    const start = performance.now();
    try {
      await this.completeJson<{ ok: boolean }>({
        config: { ...config, timeoutMs: Math.min(config.timeoutMs || 15000, 15000) },
        systemPrompt: "Return ONLY valid JSON: {\"ok\": true}",
        userPrompt: "ping"
      });
      return { ok: true, latencyMs: Math.round(performance.now() - start) };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "连接测试失败"
      };
    }
  }

  async completeJson<T>(params: {
    config: LlmConfig;
    systemPrompt: string;
    userPrompt: string;
    signal?: AbortSignal;
  }): Promise<T> {
    const { config, systemPrompt, userPrompt, signal } = params;
    const baseUrl = config.baseUrl.replace(/\/+$/, "");
    const endpoint = baseUrl.endsWith("/chat/completions")
      ? baseUrl
      : `${baseUrl}/chat/completions`;

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(new Error("请求超时，请检查网络或代理设置")),
      config.timeoutMs || 45000
    );

    const onExternalAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", onExternalAbort, { once: true });

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey.trim()}`
        },
        body: JSON.stringify({
          model: config.model.trim(),
          temperature: config.temperature ?? 0.7,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt }
          ]
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status}: ${errBody.slice(0, 180) || response.statusText}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = data.choices?.[0]?.message?.content;
      if (!rawContent) {
        throw new Error("模型返回内容为空。");
      }

      return extractJsonPayload<T>(rawContent);
    } catch (err) {
      if (err instanceof TypeError && /fetch/i.test(err.message)) {
        throw new Error(
          "浏览器跨域（CORS）或网络被拦截：如直连受限，请在设置中填写支持 CORS 的中转代理 Base URL。"
        );
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onExternalAbort);
    }
  }
}

export function extractJsonPayload<T>(raw: string): T {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  const slice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;

  return JSON.parse(slice) as T;
}

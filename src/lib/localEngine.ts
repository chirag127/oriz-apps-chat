import type { MLCEngineInterface } from '@mlc-ai/web-llm';
import type { ApiMessage } from './providers';

// Small instruct models from the WebLLM prebuilt list (ids verified in @mlc-ai/web-llm 0.2.89).
// The f16 build is smaller and faster; the f32 build is for GPUs without shader-f16.
export const LOCAL_MODEL_F16 = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';
export const LOCAL_MODEL_F32 = 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC';

type ProgressListener = (progress: number, text: string) => void;

interface GpuAdapterLike {
  features: { has(name: string): boolean };
}
interface NavigatorGpu {
  gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> };
}

let enginePromise: Promise<MLCEngineInterface> | null = null;
let listener: ProgressListener | null = null;

/** The page shows model download and load progress through this listener. */
export function setLocalProgressListener(fn: ProgressListener | null): void {
  listener = fn;
}

export function localSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

async function pickModel(): Promise<string> {
  const gpu = (navigator as unknown as NavigatorGpu).gpu;
  const adapter = gpu ? await gpu.requestAdapter() : null;
  if (!adapter) throw new Error('No WebGPU adapter is available.');
  return adapter.features.has('shader-f16') ? LOCAL_MODEL_F16 : LOCAL_MODEL_F32;
}

function getEngine(): Promise<MLCEngineInterface> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const modelId = await pickModel();
      const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
      const worker = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' });
      return CreateWebWorkerMLCEngine(worker, modelId, {
        initProgressCallback: r => listener?.(r.progress, r.text),
      });
    })().catch(e => {
      enginePromise = null;
      throw e;
    });
  }
  return enginePromise;
}

export async function* streamLocal(messages: ApiMessage[], signal: AbortSignal): AsyncGenerator<string> {
  const engine = await getEngine();
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const onAbort = () => {
    void engine.interruptGenerate();
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const chunks = await engine.chat.completions.create({ messages, stream: true });
    for await (const chunk of chunks) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) yield text;
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

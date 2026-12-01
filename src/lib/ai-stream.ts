import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AiStreamChunkEvent,
  AiStreamDoneEvent,
  AiStreamErrorEvent,
} from "../types/ai";

interface AiStreamHandlers {
  onChunk?: (delta: string) => void;
  onDone?: (fullText: string) => void;
  onError?: (error: string) => void;
}

/**
 * Subscribe to the Rust streaming events for one `request_id`.
 *
 * The backend emits on a global channel, so events for other requests
 * (a second sidebar, canvas cards) are filtered out here. The returned
 * function removes every listener; it is called automatically once the
 * stream reports `done` or `error`.
 */
export async function listenAiStream(
  requestId: string,
  handlers: AiStreamHandlers,
): Promise<UnlistenFn> {
  let released = false;
  let release: UnlistenFn = () => {};

  const finish = (run?: () => void) => {
    if (released) return;
    released = true;
    release();
    run?.();
  };

  const unlisteners = await Promise.all([
    listen<AiStreamChunkEvent>("ai-stream-chunk", (event) => {
      if (released || event.payload.request_id !== requestId) return;
      handlers.onChunk?.(event.payload.delta);
    }),
    listen<AiStreamDoneEvent>("ai-stream-done", (event) => {
      if (event.payload.request_id !== requestId) return;
      finish(() => handlers.onDone?.(event.payload.full_text));
    }),
    listen<AiStreamErrorEvent>("ai-stream-error", (event) => {
      if (event.payload.request_id !== requestId) return;
      finish(() => handlers.onError?.(event.payload.error));
    }),
  ]);

  release = () => {
    for (const unlisten of unlisteners) unlisten();
  };
  if (released) release();

  return release;
}

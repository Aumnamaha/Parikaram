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
  const unlisteners: UnlistenFn[] = [];
  const release: UnlistenFn = () => {
    if (released) return;
    released = true;
    for (const unlisten of unlisteners.splice(0)) unlisten();
  };

  const finish = (run?: () => void) => {
    if (released) return;
    release();
    run?.();
  };

  // Record each successful registration independently. If a later one fails,
  // clean up the earlier ones rather than leaking a global event listener.
  const register = async (registration: Promise<UnlistenFn>) => {
    const unlisten = await registration;
    if (released) unlisten();
    else unlisteners.push(unlisten);
  };
  const results = await Promise.allSettled([
    register(listen<AiStreamChunkEvent>("ai-stream-chunk", (event) => {
      if (released || event.payload.request_id !== requestId) return;
      handlers.onChunk?.(event.payload.delta);
    })),
    register(listen<AiStreamDoneEvent>("ai-stream-done", (event) => {
      if (event.payload.request_id !== requestId) return;
      finish(() => handlers.onDone?.(event.payload.full_text));
    })),
    register(listen<AiStreamErrorEvent>("ai-stream-error", (event) => {
      if (event.payload.request_id !== requestId) return;
      finish(() => handlers.onError?.(event.payload.error));
    })),
  ]);
  const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failure) {
    release();
    throw failure.reason;
  }
  return release;
}
